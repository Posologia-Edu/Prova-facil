-- Pesquisa, Fase 2, lote 2.2: instrumentos pré/pós (escalas Likert aplicadas dentro da sala do aluno).
-- Fechadas ao navegador (RLS ligado, sem política para anon/authenticated); só as edge functions gravam.

CREATE TABLE IF NOT EXISTS public.research_instruments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.research_projects(id) ON DELETE CASCADE,
  key text NOT NULL,                       -- ex.: sus_pt_br; define a forma de calcular o escore
  title text NOT NULL,
  instructions text,
  items jsonb NOT NULL,                    -- [{ "id": "i1", "text": "...", "reverse": false }]
  scale_min int NOT NULL DEFAULT 1,
  scale_max int NOT NULL DEFAULT 5,
  scale_labels jsonb,                      -- {"1": "Discordo totalmente", "5": "Concordo totalmente"}
  module text NOT NULL,                    -- onde aparece: vp, anamnese, soap, recon, doc, juri
  moments text[] NOT NULL DEFAULT '{pre,pos}',
  source text,                             -- referência da escala
  validated boolean NOT NULL DEFAULT false,-- true só para escala com validação conferida na literatura
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, key)
);

CREATE TABLE IF NOT EXISTS public.research_instrument_responses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.research_projects(id) ON DELETE CASCADE,
  instrument_id uuid NOT NULL REFERENCES public.research_instruments(id) ON DELETE RESTRICT,
  moment text NOT NULL CHECK (moment IN ('pre', 'pos')),
  student_email text NOT NULL,
  answers jsonb NOT NULL,
  score numeric,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, instrument_id, moment, student_email)
);
CREATE INDEX IF NOT EXISTS research_instrument_responses_idx ON public.research_instrument_responses (project_id, student_email);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['research_instruments','research_instrument_responses']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS "Admins can read %1$s" ON public.%1$I', t);
    EXECUTE format('CREATE POLICY "Admins can read %1$s" ON public.%1$I FOR SELECT TO authenticated USING (public.has_role(auth.uid(), ''admin''))', t);
  END LOOP;
END $$;
