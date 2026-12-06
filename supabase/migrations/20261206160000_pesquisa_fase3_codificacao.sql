-- Pesquisa, Fase 3, lote 3.3: livro de códigos e codificação das falas dos alunos no Paciente Virtual.
-- Fechadas ao navegador (RLS ligado, sem política para anon/authenticated); só as edge functions gravam.

CREATE TABLE IF NOT EXISTS public.research_codebooks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.research_projects(id) ON DELETE CASCADE,
  name text NOT NULL,
  codes jsonb NOT NULL,                    -- [{ "id": "pergunta_aberta", "label": "...", "description": "..." }]
  version int NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, version)
);

CREATE TABLE IF NOT EXISTS public.research_codings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.research_projects(id) ON DELETE CASCADE,
  codebook_id uuid NOT NULL REFERENCES public.research_codebooks(id) ON DELETE CASCADE,
  session_id uuid NOT NULL,
  message_id uuid NOT NULL,                -- virtual_patient_messages.id
  code_id text NOT NULL,
  source text NOT NULL CHECK (source IN ('ia', 'humano')),
  provider text,
  model text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (codebook_id, message_id, source)
);
CREATE INDEX IF NOT EXISTS research_codings_proj_idx ON public.research_codings (project_id, session_id);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['research_codebooks','research_codings']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS "Admins can read %1$s" ON public.%1$I', t);
    EXECUTE format('CREATE POLICY "Admins can read %1$s" ON public.%1$I FOR SELECT TO authenticated USING (public.has_role(auth.uid(), ''admin''))', t);
  END LOOP;
END $$;
