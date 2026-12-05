-- Provas, lote 2 (notas e dados). Decisões D5, D6, D7, D9.

-- 1) Total-alvo da prova (D7): null = sem alvo. A publicação confere a soma dos pontos contra este valor.
ALTER TABLE public.exams ADD COLUMN IF NOT EXISTS total_points numeric;

-- 2) Versão de questão (D5): ao editar uma questão já usada em prova aplicada, o sistema cria uma nova e marca a antiga.
ALTER TABLE public.question_bank
  ADD COLUMN IF NOT EXISTS superseded_by uuid REFERENCES public.question_bank(id) ON DELETE SET NULL;

-- 3) Ajustes de gabarito por publicação (D6): anular a questão ou trocar/aceitar mais de uma resposta correta.
--    correct_letters: letras ORIGINAIS aceitas (minúsculas) para múltipla escolha; "true"/"false" para V/F. Anulada: nulo.
CREATE TABLE IF NOT EXISTS public.exam_question_overrides (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  publication_id uuid NOT NULL REFERENCES public.exam_publications(id) ON DELETE CASCADE,
  question_id uuid NOT NULL REFERENCES public.question_bank(id) ON DELETE CASCADE,
  mode text NOT NULL CHECK (mode IN ('annul', 'set_correct')),
  correct_letters text[],
  note text,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (publication_id, question_id)
);

ALTER TABLE public.exam_question_overrides ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Teachers manage overrides of own publications" ON public.exam_question_overrides;
CREATE POLICY "Teachers manage overrides of own publications"
ON public.exam_question_overrides FOR ALL TO authenticated
USING (EXISTS (
  SELECT 1 FROM public.exam_publications ep
  WHERE ep.id = exam_question_overrides.publication_id AND ep.user_id = auth.uid()
))
WITH CHECK (EXISTS (
  SELECT 1 FROM public.exam_publications ep
  WHERE ep.id = exam_question_overrides.publication_id AND ep.user_id = auth.uid()
));

DROP POLICY IF EXISTS "Admins manage all overrides" ON public.exam_question_overrides;
CREATE POLICY "Admins manage all overrides"
ON public.exam_question_overrides FOR ALL TO authenticated
USING (public.has_role(auth.uid(), 'admin'))
WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- 4) Trava (D6): depois que um aluno abriu a prova, não se troca a questão, não se mexe nos pontos e não se remove nada.
--    Mudar posição ou seção continua livre. Apagar a prova inteira (a linha de exams some antes) também continua livre.
CREATE OR REPLACE FUNCTION public.guard_exam_questions_locked()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _exam uuid;
BEGIN
  _exam := COALESCE(NEW.exam_id, OLD.exam_id);

  IF TG_OP = 'DELETE' AND NOT EXISTS (SELECT 1 FROM public.exams WHERE id = _exam) THEN
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE'
     AND NEW.exam_id = OLD.exam_id
     AND NEW.question_id = OLD.question_id
     AND NEW.points IS NOT DISTINCT FROM OLD.points THEN
    RETURN NEW;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.exam_sessions es
    JOIN public.exam_publications ep ON ep.id = es.publication_id
    WHERE ep.exam_id = _exam
  ) THEN
    RAISE EXCEPTION 'exam_locked: esta prova ja foi iniciada por alunos; questoes e pontos estao travados'
      USING ERRCODE = 'P0001';
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_exam_questions_locked ON public.exam_questions;
CREATE TRIGGER trg_guard_exam_questions_locked
BEFORE INSERT OR UPDATE OR DELETE ON public.exam_questions
FOR EACH ROW EXECUTE FUNCTION public.guard_exam_questions_locked();

NOTIFY pgrst, 'reload schema';
