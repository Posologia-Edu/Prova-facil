-- Provas online, lote 1 (segurança e integridade). Decisões D2, D3, D4 e D11 (parte de vigilância).
--
-- ANTES de rodar, confira se existem duplicatas (o índice único só é criado se NÃO houver):
--   SELECT publication_id, student_email, count(*) FROM public.exam_sessions
--     WHERE student_email IS NOT NULL GROUP BY 1,2 HAVING count(*) > 1;
--   SELECT session_id, question_id, count(*) FROM public.student_answers GROUP BY 1,2 HAVING count(*) > 1;
-- Se alguma das consultas devolver linhas, a migração segue sem criar o índice daquela tabela (a função já tolera duplicata);
-- me mande o resultado para limpar antes.

-- 1) Liberação de resultados por publicação (D2) e relógio/embaralhamento por sessão (D3, D4).
--    Publicações que já existem mantêm o comportamento antigo (aluno vê tudo); as novas nascem com gabarito e comentários fechados.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'exam_publications' AND column_name = 'release_key'
  ) THEN
    ALTER TABLE public.exam_publications
      ADD COLUMN release_grade boolean NOT NULL DEFAULT true,
      ADD COLUMN release_key boolean NOT NULL DEFAULT false,
      ADD COLUMN release_comments boolean NOT NULL DEFAULT false;
    UPDATE public.exam_publications SET release_key = true, release_comments = true;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'exam_sessions' AND column_name = 'clock_started_at'
  ) THEN
    ALTER TABLE public.exam_sessions
      ADD COLUMN clock_started_at timestamptz,
      ADD COLUMN paused_seconds integer NOT NULL DEFAULT 0,
      ADD COLUMN blocked_at timestamptz,
      ADD COLUMN shuffle_map jsonb;
    -- sessões que já existem: o relógio sempre correu desde started_at
    UPDATE public.exam_sessions SET clock_started_at = started_at;
  END IF;
END $$;

-- 2) Unicidade: uma sessão por aluno e publicação; uma resposta por questão e sessão (só se não houver duplicata).
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.exam_sessions WHERE student_email IS NOT NULL
    GROUP BY publication_id, student_email HAVING count(*) > 1
  ) THEN
    RAISE NOTICE 'exam_sessions tem duplicatas: indice unico NAO criado.';
  ELSE
    CREATE UNIQUE INDEX IF NOT EXISTS uq_exam_sessions_publication_email
      ON public.exam_sessions (publication_id, student_email) WHERE student_email IS NOT NULL;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.student_answers GROUP BY session_id, question_id HAVING count(*) > 1
  ) THEN
    RAISE NOTICE 'student_answers tem duplicatas: indice unico NAO criado.';
  ELSE
    CREATE UNIQUE INDEX IF NOT EXISTS uq_student_answers_session_question
      ON public.student_answers (session_id, question_id);
  END IF;
END $$;

-- 3) Contagem de violações atômica (a função da vigilância soma no servidor; sem corrida entre eventos).
CREATE OR REPLACE FUNCTION public.bump_exam_violation(_session uuid)
RETURNS integer
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.exam_sessions
  SET violation_count = coalesce(violation_count, 0) + 1
  WHERE id = _session AND status = 'in_progress'
  RETURNING violation_count;
$$;
REVOKE ALL ON FUNCTION public.bump_exam_violation(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bump_exam_violation(uuid) TO service_role;

-- 4) RLS: o professor dono da publicação pode atualizar as sessões dela (o recálculo de nota feito na tela dele
--    não gravava: só existia política de SELECT para o professor).
DROP POLICY IF EXISTS "Teachers can update sessions for their exams" ON public.exam_sessions;
CREATE POLICY "Teachers can update sessions for their exams"
ON public.exam_sessions FOR UPDATE TO authenticated
USING (EXISTS (
  SELECT 1 FROM public.exam_publications ep
  WHERE ep.id = exam_sessions.publication_id AND ep.user_id = auth.uid()
))
WITH CHECK (EXISTS (
  SELECT 1 FROM public.exam_publications ep
  WHERE ep.id = exam_sessions.publication_id AND ep.user_id = auth.uid()
));

-- 5) RLS: fecha o que expunha PIN, logs e armazenamento.
--    a) Qualquer conta com papel "aluno" lia o PIN de todas as publicações ativas. O aluno entra pela função (PIN + e-mail), não por esta política.
DROP POLICY IF EXISTS "Students can view active publications" ON public.exam_publications;
--    b) Logs de auditoria e fotos só entram pela função exam-proctoring (chave de serviço); o anônimo não precisa inserir.
DROP POLICY IF EXISTS "Service role can insert audit logs" ON public.exam_audit_logs;
DROP POLICY IF EXISTS "Anyone can upload proctoring photos" ON storage.objects;

-- 6) Marketplace: a leitura aberta de exams, exam_questions e question_bank expunha o gabarito (content_json) a qualquer pessoa,
--    inclusive de provas que o professor também aplica. Passa a valer só para professor ou administrador logado
--    e só enquanto a prova NÃO tem publicação ativa (ela volta a ficar importável quando a aplicação é encerrada).
DROP POLICY IF EXISTS "Anyone can view marketplace shared exams" ON public.exams;
CREATE POLICY "Anyone can view marketplace shared exams"
ON public.exams FOR SELECT TO authenticated
USING (
  (public.has_role(auth.uid(), 'teacher') OR public.has_role(auth.uid(), 'admin'))
  AND EXISTS (
    SELECT 1 FROM public.marketplace_exams me
    WHERE me.exam_id = exams.id AND me.is_active = true
  )
  AND NOT EXISTS (
    SELECT 1 FROM public.exam_publications ep
    WHERE ep.exam_id = exams.id AND ep.is_active = true
  )
);

DROP POLICY IF EXISTS "Anyone can view exam_questions from marketplace exams" ON public.exam_questions;
CREATE POLICY "Anyone can view exam_questions from marketplace exams"
ON public.exam_questions FOR SELECT TO authenticated
USING (
  (public.has_role(auth.uid(), 'teacher') OR public.has_role(auth.uid(), 'admin'))
  AND EXISTS (
    SELECT 1 FROM public.marketplace_exams me
    WHERE me.exam_id = exam_questions.exam_id AND me.is_active = true
  )
  AND NOT EXISTS (
    SELECT 1 FROM public.exam_publications ep
    WHERE ep.exam_id = exam_questions.exam_id AND ep.is_active = true
  )
);

DROP POLICY IF EXISTS "Anyone can view questions from marketplace exams" ON public.question_bank;
CREATE POLICY "Anyone can view questions from marketplace exams"
ON public.question_bank FOR SELECT TO authenticated
USING (
  (public.has_role(auth.uid(), 'teacher') OR public.has_role(auth.uid(), 'admin'))
  AND EXISTS (
    SELECT 1 FROM public.exam_questions eq
    JOIN public.marketplace_exams me ON me.exam_id = eq.exam_id
    WHERE eq.question_id = question_bank.id AND me.is_active = true
      AND NOT EXISTS (
        SELECT 1 FROM public.exam_publications ep
        WHERE ep.exam_id = eq.exam_id AND ep.is_active = true
      )
  )
);

NOTIFY pgrst, 'reload schema';
