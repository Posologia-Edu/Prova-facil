-- Pesquisa: experimentos de correção (cego x assistido) e de feedback (provedor de IA), lote 1 (base).
-- Três tabelas, todas fechadas ao navegador (RLS ligado, sem política para anon/authenticated):
--   research_experiments  configuração por projeto e módulo; congelada quando o projeto sai de rascunho
--   research_sorteios     o braço sorteado de cada item; só inclusão
--   research_correcoes    o andamento de cada correção (nota antes da IA, revelação, nota final); campos-chave imutáveis
-- Só as edge functions (service role) leem e gravam. Administradores podem ler.

-- 1) Configuração do experimento
CREATE TABLE IF NOT EXISTS public.research_experiments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  project_id uuid NOT NULL REFERENCES public.research_projects(id) ON DELETE CASCADE,
  module text NOT NULL CHECK (module IN ('prova', 'soap', 'recon', 'doc', 'anamnese')),
  kind text NOT NULL CHECK (kind IN ('correcao', 'feedback')),
  arms text[] NOT NULL,                        -- correcao: {cego,assistido}; feedback: {anthropic,google}
  block_size int NOT NULL DEFAULT 4 CHECK (block_size >= 2 AND block_size <= 12),
  subsample_pct numeric NOT NULL DEFAULT 0 CHECK (subsample_pct >= 0 AND subsample_pct <= 50),
  seed text NOT NULL,                          -- semente do sorteio; só administrador lê
  UNIQUE (project_id, module, kind),
  CHECK (array_length(arms, 1) >= 2 AND block_size % array_length(arms, 1) = 0)
);

-- 2) Braço sorteado de cada item. Um item (ref_table, ref_id) tem um único braço por experimento.
CREATE TABLE IF NOT EXISTS public.research_sorteios (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  experiment_id uuid NOT NULL REFERENCES public.research_experiments(id) ON DELETE RESTRICT,
  project_id uuid NOT NULL,
  module text NOT NULL,
  ref_table text NOT NULL,
  ref_id text NOT NULL,
  class_id uuid,
  stratum text NOT NULL,                       -- ex.: id do docente + turma
  seq int,                                     -- posição no estrato; nulo na subamostra comum
  arm text NOT NULL,
  origem text NOT NULL CHECK (origem IN ('sorteio', 'subamostra')),
  UNIQUE (experiment_id, ref_table, ref_id),
  UNIQUE (experiment_id, stratum, seq)
);
CREATE INDEX IF NOT EXISTS research_sorteios_proj_idx ON public.research_sorteios (project_id, module);

-- 3) Andamento da correção do docente
CREATE TABLE IF NOT EXISTS public.research_correcoes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  sorteio_id uuid NOT NULL REFERENCES public.research_sorteios(id) ON DELETE RESTRICT,
  role text NOT NULL DEFAULT 'principal' CHECK (role IN ('principal', 'segundo')),
  grader_user_id uuid,
  opened_at timestamptz,                       -- quando o docente abriu a correção
  nota_antes_ia numeric,                       -- nota gravada antes de ver a IA (braço cego)
  nota_antes_em timestamptz,
  revealed_at timestamptz,                     -- quando a IA foi revelada
  peeked boolean NOT NULL DEFAULT false,       -- tentou ver a IA antes de gravar a nota
  nota_final numeric,
  confirmed_at timestamptz,
  UNIQUE (sorteio_id, role)
);

-- Triggers de proteção -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.research_solo_inclusao()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% é só de inclusão', TG_TABLE_NAME;
END;
$$;
DROP TRIGGER IF EXISTS research_sorteios_solo_inclusao ON public.research_sorteios;
CREATE TRIGGER research_sorteios_solo_inclusao
BEFORE UPDATE OR DELETE ON public.research_sorteios
FOR EACH ROW EXECUTE FUNCTION public.research_solo_inclusao();

-- A configuração não muda nem some depois do primeiro sorteio.
CREATE OR REPLACE FUNCTION public.research_experiments_travado()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.research_sorteios s WHERE s.experiment_id = OLD.id) THEN
    RAISE EXCEPTION 'experimento já tem sorteios e não pode ser alterado ou apagado';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS research_experiments_travado ON public.research_experiments;
CREATE TRIGGER research_experiments_travado
BEFORE UPDATE OR DELETE ON public.research_experiments
FOR EACH ROW EXECUTE FUNCTION public.research_experiments_travado();

-- Na correção: o que já foi gravado não volta atrás, e nada é apagado.
CREATE OR REPLACE FUNCTION public.research_correcoes_protege()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'research_correcoes não pode ser apagada';
  END IF;
  IF NEW.sorteio_id <> OLD.sorteio_id OR NEW.role <> OLD.role OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'sorteio, papel e criação da correção não mudam';
  END IF;
  IF OLD.grader_user_id IS NOT NULL AND NEW.grader_user_id IS DISTINCT FROM OLD.grader_user_id THEN
    RAISE EXCEPTION 'o corretor não muda';
  END IF;
  IF OLD.nota_antes_ia IS NOT NULL AND (NEW.nota_antes_ia IS DISTINCT FROM OLD.nota_antes_ia OR NEW.nota_antes_em IS DISTINCT FROM OLD.nota_antes_em) THEN
    RAISE EXCEPTION 'a nota antes da IA não muda depois de gravada';
  END IF;
  IF OLD.revealed_at IS NOT NULL AND NEW.revealed_at IS DISTINCT FROM OLD.revealed_at THEN
    RAISE EXCEPTION 'o momento da revelação não muda';
  END IF;
  IF OLD.opened_at IS NOT NULL AND NEW.opened_at IS DISTINCT FROM OLD.opened_at THEN
    RAISE EXCEPTION 'o momento da abertura não muda';
  END IF;
  IF OLD.peeked AND NOT NEW.peeked THEN
    RAISE EXCEPTION 'a marca de espiada não é removida';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS research_correcoes_protege ON public.research_correcoes;
CREATE TRIGGER research_correcoes_protege
BEFORE UPDATE OR DELETE ON public.research_correcoes
FOR EACH ROW EXECUTE FUNCTION public.research_correcoes_protege();

-- RLS: fechado ao navegador; administradores leem.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['research_experiments','research_sorteios','research_correcoes']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS "Admins can read %1$s" ON public.%1$I', t);
    EXECUTE format('CREATE POLICY "Admins can read %1$s" ON public.%1$I FOR SELECT TO authenticated USING (public.has_role(auth.uid(), ''admin''))', t);
  END LOOP;
END $$;
