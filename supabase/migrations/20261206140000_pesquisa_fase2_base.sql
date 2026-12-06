-- Pesquisa, Fase 2, lote 2.1: log de eventos, covariáveis e mais proveniência da IA.
-- Tabelas fechadas ao navegador (RLS ligado, sem política para anon/authenticated): só as edge functions gravam.

-- Eventos pedagógicos (nunca texto digitado, nunca tecla por tecla): só o tipo do passo, a hora, o tamanho e o intervalo.
-- Gravados só para aluno elegível (projeto coletando, turma e módulo no projeto, termo aceito).
CREATE TABLE IF NOT EXISTS public.research_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  at timestamptz NOT NULL DEFAULT now(),
  project_id uuid NOT NULL REFERENCES public.research_projects(id) ON DELETE CASCADE,
  module text NOT NULL,
  student_email text NOT NULL,        -- minúsculo; trocado por pseudônimo na exportação
  ref_type text,                      -- sessão, sala, resposta...
  ref_id text,
  event text NOT NULL,                -- entrar, mensagem, avancar, ficha_salvar, enviar...
  size int,                           -- tamanho (caracteres) quando faz sentido; nunca o conteúdo
  gap_ms bigint,                      -- tempo desde o evento anterior do mesmo aluno no mesmo módulo
  meta jsonb
);
CREATE INDEX IF NOT EXISTS research_events_proj_idx ON public.research_events (project_id, student_email, at);

-- Covariáveis opcionais, preenchidas pelo próprio aluno junto do aceite.
CREATE TABLE IF NOT EXISTS public.research_covariates (
  project_id uuid NOT NULL REFERENCES public.research_projects(id) ON DELETE CASCADE,
  student_email text NOT NULL,
  course text,
  experience text CHECK (experience IN ('nenhuma', 'estagio', 'atua') OR experience IS NULL),
  ai_use text CHECK (ai_use IN ('nunca', 'raramente', 'as_vezes', 'frequente') OR ai_use IS NULL),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, student_email)
);

-- Proveniência: critérios exatos da rubrica usada e tempo de resposta.
ALTER TABLE public.ai_outputs ADD COLUMN IF NOT EXISTS rubric jsonb;
ALTER TABLE public.ai_outputs ADD COLUMN IF NOT EXISTS latency_ms int;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['research_events','research_covariates']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS "Admins can read %1$s" ON public.%1$I', t);
    EXECUTE format('CREATE POLICY "Admins can read %1$s" ON public.%1$I FOR SELECT TO authenticated USING (public.has_role(auth.uid(), ''admin''))', t);
  END LOOP;
END $$;
