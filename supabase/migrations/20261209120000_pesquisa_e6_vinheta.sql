-- Estudo E6 (Júri), lote 2: vinheta ética antes e depois, com pontuação cega por IA e pelo docente.
-- A vinheta é respondida numa página própria do aluno (código da turma + e-mail), igual para a turma do Júri e para a turma de comparação.
-- Nada aqui altera tabelas de módulos existentes.

-- Código da turma para a vinheta e liberação do "depois" (o "antes" fica aberto enquanto o projeto coleta).
ALTER TABLE public.research_project_classes ADD COLUMN IF NOT EXISTS vinheta_code text;
ALTER TABLE public.research_project_classes ADD COLUMN IF NOT EXISTS vinheta_pos_aberta boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX IF NOT EXISTS research_project_classes_vinheta_code_uq ON public.research_project_classes (upper(vinheta_code)) WHERE vinheta_code IS NOT NULL;

-- Uma vinheta por projeto.
CREATE TABLE IF NOT EXISTS public.research_vignettes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL UNIQUE REFERENCES public.research_projects(id) ON DELETE CASCADE,
  title text NOT NULL,
  scenario text NOT NULL,                 -- o caso curto
  question text NOT NULL,                 -- a decisão pedida
  options jsonb NOT NULL,                 -- [{ "id": "a", "text": "..." }]
  justification_prompt text NOT NULL,     -- o que a justificativa deve conter
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Respostas do aluno. Só inclusão: uma por vinheta, momento e aluno.
CREATE TABLE IF NOT EXISTS public.research_vignette_responses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.research_projects(id) ON DELETE CASCADE,
  vignette_id uuid NOT NULL REFERENCES public.research_vignettes(id) ON DELETE RESTRICT,
  moment text NOT NULL CHECK (moment IN ('pre', 'pos')),
  student_email text NOT NULL,
  decision text NOT NULL,
  justification text NOT NULL,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (vignette_id, moment, student_email)
);
CREATE INDEX IF NOT EXISTS research_vignette_responses_idx ON public.research_vignette_responses (project_id, student_email);

-- Pontuações: IA (primeira correção), segundo juiz (outro provedor) e docente (subamostra cega).
CREATE TABLE IF NOT EXISTS public.research_vignette_scores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.research_projects(id) ON DELETE CASCADE,
  response_id uuid NOT NULL REFERENCES public.research_vignette_responses(id) ON DELETE CASCADE,
  scorer text NOT NULL CHECK (scorer IN ('ia', 'ia2', 'docente')),
  provider text,
  model text,
  criteria jsonb,
  score numeric NOT NULL CHECK (score >= 0 AND score <= 10),
  rubric jsonb,                            -- critérios e pesos usados
  scored_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (response_id, scorer)
);

CREATE OR REPLACE FUNCTION public.research_vignette_responses_imutavel() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Respostas da vinheta não podem ser alteradas nem apagadas (tabela só de inclusão).';
END $$;
DROP TRIGGER IF EXISTS research_vignette_responses_solo_inclusao ON public.research_vignette_responses;
CREATE TRIGGER research_vignette_responses_solo_inclusao
  BEFORE UPDATE OR DELETE ON public.research_vignette_responses
  FOR EACH ROW EXECUTE FUNCTION public.research_vignette_responses_imutavel();

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['research_vignettes','research_vignette_responses','research_vignette_scores']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS "Admins can read %1$s" ON public.%1$I', t);
    EXECUTE format('CREATE POLICY "Admins can read %1$s" ON public.%1$I FOR SELECT TO authenticated USING (public.has_role(auth.uid(), ''admin''))', t);
  END LOOP;
END $$;
