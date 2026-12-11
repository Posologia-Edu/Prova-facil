-- Pesquisa, E5 (aluno sintético), lote 3: correção humana às cegas de uma subamostra (D6).
-- Uma linha por conversa sorteada. A tela mostra só o texto da conversa, sem nível, sem caso e sem nota da IA.
-- Dado sintético corrigido pelo pesquisador: tabela própria, só administrador, fora de qualquer exportação de alunos.
CREATE TABLE IF NOT EXISTS public.research_synthetic_human (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  owner_id uuid NOT NULL,
  run_id uuid NOT NULL UNIQUE REFERENCES public.research_synthetic_runs(id) ON DELETE CASCADE,
  ordem int NOT NULL,                    -- posição na fila embaralhada de correção
  rated_at timestamptz,                  -- NULL = ainda não corrigida
  idcg_empathy numeric, idcg_active_listening numeric, idcg_reasoning numeric, idcg_conduct numeric, idcg_safety numeric,
  unsafe_conducts jsonb,                 -- [{description, severity 1..3}]
  idcg_score numeric,
  isc_count int,
  isc_score numeric,
  isc_risk text,
  notes text
);
CREATE INDEX IF NOT EXISTS research_synthetic_human_ordem_idx ON public.research_synthetic_human (owner_id, ordem);
ALTER TABLE public.research_synthetic_human ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins manage research_synthetic_human" ON public.research_synthetic_human;
CREATE POLICY "Admins manage research_synthetic_human" ON public.research_synthetic_human FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin') AND owner_id = auth.uid())
  WITH CHECK (public.has_role(auth.uid(), 'admin') AND owner_id = auth.uid());
