-- Pesquisa, Fase 1, lote 1.2: projetos de pesquisa, termo versionado e consentimento por projeto.
-- Todas as tabelas ficam fechadas ao navegador (RLS ligado, sem política para anon/authenticated):
-- só as edge functions (service role) leem e gravam. Administradores podem ler.

-- 1) Projeto. Nasce como rascunho; só vira 'ativo' com parecer do CEP e data de aprovação (trava feita na função).
CREATE TABLE IF NOT EXISTS public.research_projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  owner_id uuid NOT NULL,
  title text NOT NULL,
  description text,
  cep_number text,                 -- número do parecer (CAAE ou parecer consubstanciado)
  cep_approved_at date,            -- só atividades a partir desta data entram no projeto
  status text NOT NULL DEFAULT 'rascunho' CHECK (status IN ('rascunho', 'ativo', 'encerrado'))
);

-- 2) Turmas do projeto, módulos incluídos e condição do estudo (usada na Fase 2).
CREATE TABLE IF NOT EXISTS public.research_project_classes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.research_projects(id) ON DELETE CASCADE,
  class_id uuid NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  modules text[] NOT NULL DEFAULT '{}',   -- ex.: vp, juri, soap, recon, doc
  condition_label text,                   -- ex.: "controle 2026.1", "intervenção 2026.2"
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, class_id)
);

-- 3) Termo versionado. Depois de publicado (published_at preenchido) o texto não muda mais.
CREATE TABLE IF NOT EXISTS public.research_terms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.research_projects(id) ON DELETE CASCADE,
  version int NOT NULL,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz,
  UNIQUE (project_id, version)
);

CREATE OR REPLACE FUNCTION public.research_terms_imutavel()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.published_at IS NOT NULL THEN
      RAISE EXCEPTION 'termo publicado não pode ser apagado';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD.published_at IS NOT NULL THEN
    RAISE EXCEPTION 'termo publicado não pode ser alterado: publique uma nova versão';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS research_terms_imutavel ON public.research_terms;
CREATE TRIGGER research_terms_imutavel
BEFORE UPDATE OR DELETE ON public.research_terms
FOR EACH ROW EXECUTE FUNCTION public.research_terms_imutavel();

-- 4) Decisão vigente do aluno (uma linha por projeto, versão do termo e e-mail normalizado).
CREATE TABLE IF NOT EXISTS public.research_consents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.research_projects(id) ON DELETE CASCADE,
  term_id uuid NOT NULL REFERENCES public.research_terms(id) ON DELETE RESTRICT,
  student_email text NOT NULL,            -- sempre minúsculo e sem espaços
  decision text NOT NULL CHECK (decision IN ('aceito', 'recusado')),
  decided_at timestamptz NOT NULL DEFAULT now(),
  decided_ip text,
  revoked_at timestamptz,
  UNIQUE (project_id, term_id, student_email)
);
CREATE INDEX IF NOT EXISTS research_consents_proj_email_idx ON public.research_consents (project_id, student_email);

-- 5) Histórico de cada decisão (só inclusão): prova do que o aluno decidiu e quando, mesmo que ele mude depois.
CREATE TABLE IF NOT EXISTS public.research_consent_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  at timestamptz NOT NULL DEFAULT now(),
  project_id uuid NOT NULL REFERENCES public.research_projects(id) ON DELETE CASCADE,
  term_id uuid NOT NULL REFERENCES public.research_terms(id) ON DELETE RESTRICT,
  student_email text NOT NULL,
  event text NOT NULL CHECK (event IN ('aceito', 'recusado', 'revogado')),
  ip text
);
CREATE INDEX IF NOT EXISTS research_consent_events_idx ON public.research_consent_events (project_id, student_email, at);

CREATE OR REPLACE FUNCTION public.research_events_no_update()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'research_consent_events é só de inclusão';
END;
$$;
DROP TRIGGER IF EXISTS research_events_no_update ON public.research_consent_events;
CREATE TRIGGER research_events_no_update
BEFORE UPDATE ON public.research_consent_events
FOR EACH ROW EXECUTE FUNCTION public.research_events_no_update();

-- RLS: fechado ao navegador; administradores leem.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['research_projects','research_project_classes','research_terms','research_consents','research_consent_events']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS "Admins can read %1$s" ON public.%1$I', t);
    EXECUTE format('CREATE POLICY "Admins can read %1$s" ON public.%1$I FOR SELECT TO authenticated USING (public.has_role(auth.uid(), ''admin''))', t);
  END LOOP;
END $$;
