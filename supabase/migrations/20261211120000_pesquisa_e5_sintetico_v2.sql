-- Pesquisa, E5 (aluno sintético) v2: modelo do aluno escolhido, correções repetidas por provedor e checagem objetiva.
-- Continua tudo em tabelas PRÓPRIAS, só para administrador, fora de sessões e exportações de alunos reais.

ALTER TABLE public.research_synthetic_runs
  ADD COLUMN IF NOT EXISTS student_forced text CHECK (student_forced IN ('anthropic', 'google')),  -- provedor do aluno sorteado/pedido no início (NULL = execução antiga)
  ADD COLUMN IF NOT EXISTS persona_version text,       -- versão do texto das personas usado
  ADD COLUMN IF NOT EXISTS manipulation jsonb,         -- checagem objetiva automática do que o aluno sintético fez
  ADD COLUMN IF NOT EXISTS batch_label text;           -- rótulo do lote (piloto, rodada completa)

-- Uma linha por correção de uma conversa: provedor fixado (sem reserva silenciosa) e repetição 1 ou 2 (teste-reteste).
CREATE TABLE IF NOT EXISTS public.research_synthetic_gradings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  run_id uuid NOT NULL REFERENCES public.research_synthetic_runs(id) ON DELETE CASCADE,
  owner_id uuid NOT NULL,
  grader_provider text NOT NULL CHECK (grader_provider IN ('anthropic', 'google')),
  repetition int NOT NULL CHECK (repetition IN (1, 2)),
  grader_model text,
  idcg_output jsonb,
  idcg_score numeric,
  isc_count int,
  isc_score numeric,
  isc_risk text,
  status text NOT NULL DEFAULT 'ok',
  error text,
  UNIQUE (run_id, grader_provider, repetition)
);
CREATE INDEX IF NOT EXISTS research_synthetic_gradings_run_idx ON public.research_synthetic_gradings (run_id);
ALTER TABLE public.research_synthetic_gradings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins can read research_synthetic_gradings" ON public.research_synthetic_gradings;
CREATE POLICY "Admins can read research_synthetic_gradings" ON public.research_synthetic_gradings FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));

-- As correções que já existem na tabela das execuções (um corretor, uma vez) passam a constar também aqui.
INSERT INTO public.research_synthetic_gradings (run_id, owner_id, grader_provider, repetition, grader_model, idcg_output, idcg_score, isc_count, isc_score, isc_risk, status, error)
SELECT id, owner_id, CASE WHEN grader_provider = 'anthropic' THEN 'anthropic' ELSE 'google' END, 1, grader_model, idcg_output, idcg_score, isc_count, isc_score, isc_risk, status, error
FROM public.research_synthetic_runs
WHERE status IN ('ok', 'erro') AND (idcg_output IS NOT NULL OR error IS NOT NULL)
ON CONFLICT (run_id, grader_provider, repetition) DO NOTHING;
