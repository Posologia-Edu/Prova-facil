-- Júri Simulado, lote 1 da auditoria (2026-12-05).
-- 1) finished_at: quando o juiz finalizou o processo (os grupos ainda podem enviar por 10 minutos depois).
-- 2) Uma sessão por processo e um envio por grupo + sessão + formulário (antes não havia restrição).
-- Rode este SQL ANTES de publicar as funções juri-aluno e juri-juiz. É seguro rodar de novo.

ALTER TABLE public.mock_trial_sessions ADD COLUMN IF NOT EXISTS finished_at timestamptz;

-- Sessões que já estão finalizadas ficam com a data de criação como aproximação (a janela de 10 min já passou)
UPDATE public.mock_trial_sessions SET finished_at = COALESCE(finished_at, created_at) WHERE status = 'finished';

-- Limpa duplicatas ANTES de criar os índices únicos.
-- Sessões duplicadas: fica a mais antiga; respostas e avaliações das outras passam para ela.
WITH ranked AS (
  SELECT id, case_id, first_value(id) OVER (PARTITION BY case_id ORDER BY created_at, id) AS keep_id
  FROM public.mock_trial_sessions
)
UPDATE public.mock_trial_responses r SET session_id = k.keep_id
FROM ranked k WHERE r.session_id = k.id AND k.id <> k.keep_id;

WITH ranked AS (
  SELECT id, case_id, first_value(id) OVER (PARTITION BY case_id ORDER BY created_at, id) AS keep_id
  FROM public.mock_trial_sessions
)
UPDATE public.mock_trial_evaluations e SET session_id = k.keep_id
FROM ranked k WHERE e.session_id = k.id AND k.id <> k.keep_id;

DELETE FROM public.mock_trial_sessions s
USING (
  SELECT id, first_value(id) OVER (PARTITION BY case_id ORDER BY created_at, id) AS keep_id
  FROM public.mock_trial_sessions
) k
WHERE s.id = k.id AND k.id <> k.keep_id;

-- Envios duplicados do mesmo grupo no mesmo formulário e sessão: fica o mais antigo
DELETE FROM public.mock_trial_responses r
USING (
  SELECT id, row_number() OVER (PARTITION BY group_id, session_id, form_id ORDER BY created_at, id) AS rn
  FROM public.mock_trial_responses
) d
WHERE r.id = d.id AND d.rn > 1;

CREATE UNIQUE INDEX IF NOT EXISTS uq_mock_trial_sessions_case ON public.mock_trial_sessions (case_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_mock_trial_responses_group_session_form ON public.mock_trial_responses (group_id, session_id, form_id);
