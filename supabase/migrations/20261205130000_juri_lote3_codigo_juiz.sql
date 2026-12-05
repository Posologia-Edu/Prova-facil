-- Júri Simulado, lote 3 da auditoria (2026-12-05): código próprio do juiz.
-- Antes o juiz entrava com o PIN do júri (que os alunos conhecem) e o nome do juiz. Agora o professor gera um código só do juiz.
-- Fica em tabela separada, só o professor dono do júri lê e grava; o aluno não tem acesso, mesmo antes do fechamento do acesso anônimo.
-- É seguro rodar de novo.

CREATE TABLE IF NOT EXISTS public.mock_trial_judge_codes (
  mock_trial_id uuid PRIMARY KEY REFERENCES public.mock_trials(id) ON DELETE CASCADE,
  code text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.mock_trial_judge_codes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owner manages judge code" ON public.mock_trial_judge_codes;
CREATE POLICY "Owner manages judge code" ON public.mock_trial_judge_codes
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.mock_trials t WHERE t.id = mock_trial_id AND t.user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.mock_trials t WHERE t.id = mock_trial_id AND t.user_id = auth.uid()));
