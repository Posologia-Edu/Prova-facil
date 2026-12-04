-- Júri Simulado: avaliação v2. Guarda qual IA respondeu (Claude ou Gemini), o modelo e a avaliação anterior,
-- para que reavaliar não apague a nota antiga sem deixar rastro.
-- As funções de IA funcionam sem estas colunas (gravam do jeito antigo), mas só registram provedor e histórico depois deste SQL.

ALTER TABLE public.mock_trial_evaluations
  ADD COLUMN IF NOT EXISTS ai_provider text,
  ADD COLUMN IF NOT EXISTS ai_model text,
  ADD COLUMN IF NOT EXISTS previous_json jsonb;

COMMENT ON COLUMN public.mock_trial_evaluations.ai_provider IS 'anthropic ou google: qual IA respondeu esta avaliação';
COMMENT ON COLUMN public.mock_trial_evaluations.ai_model IS 'modelo que respondeu';
COMMENT ON COLUMN public.mock_trial_evaluations.previous_json IS 'avaliação anterior (score, criteria_json, feedback, provedor, data) antes da última reavaliação';
