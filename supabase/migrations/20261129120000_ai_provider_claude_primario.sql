-- Claude como IA primária, Gemini como reserva.
-- Rodar no editor SQL do Lovable. Seguro para rodar mais de uma vez.

-- 1) Motivo do desvio no registro de uso (ex.: 'credito', 'limite', 'sem_ferramenta').
ALTER TABLE public.ai_usage_log ADD COLUMN IF NOT EXISTS fallback_reason text;

-- 2) Estado dos provedores: qual é o primário e a pausa do Claude após erro de crédito/chave.
--    key = 'primary'            -> value = 'google' | 'anthropic'
--    key = 'anthropic_cooldown' -> until = até quando o Claude fica sem ser tentado; value = motivo
CREATE TABLE IF NOT EXISTS public.ai_provider_state (
  key text PRIMARY KEY,
  value text,
  until timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.ai_provider_state ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins can manage ai_provider_state" ON public.ai_provider_state;
CREATE POLICY "Admins can manage ai_provider_state"
ON public.ai_provider_state
FOR ALL
TO authenticated
USING (public.has_role(auth.uid(), 'admin'::app_role))
WITH CHECK (public.has_role(auth.uid(), 'admin'::app_role));

-- Começa com o Gemini como primário: nada muda para os alunos até você virar o interruptor.
INSERT INTO public.ai_provider_state (key, value) VALUES ('primary', 'google')
ON CONFLICT (key) DO NOTHING;

-- 3) Garante a linha da chave da Anthropic (já existia no seed original).
INSERT INTO public.ai_api_keys (provider) VALUES ('anthropic')
ON CONFLICT (provider) DO NOTHING;
