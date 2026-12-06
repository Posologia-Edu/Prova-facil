-- Pesquisa, Fase 1, lote 1.1: registro da IA.
-- Uma linha por chamada de correção/avaliação por IA: quem respondeu (provedor e modelo), com que instrução
-- (hash do prompt de sistema e da entrada), qual rubrica e a resposta bruta. Só inclusão: nenhuma edição depois.
-- A nota que o docente ajusta fica nas tabelas de nota e nunca altera esta tabela.
CREATE TABLE IF NOT EXISTS public.ai_outputs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  module text NOT NULL,               -- vp, juri, juri_painel, soap_v2, recon_v2, doc_v2, anamnese, prova, feedback_dupla
  function_name text NOT NULL,        -- edge function que chamou a IA
  ref_table text,                     -- tabela do registro corrigido
  ref_id text,                        -- id desse registro (texto: há chaves uuid e compostas)
  actor_user_id uuid,                 -- docente que disparou a correção
  provider text,                      -- anthropic | google
  model text,
  fallback_reason text,               -- preenchido quando o Gemini respondeu no lugar do Claude
  prompt_sha256 text,                 -- hash da instrução de sistema (identifica a versão do prompt)
  input_sha256 text,                  -- hash da entrada enviada (permite conferir sem guardar o texto do aluno)
  rubric_version text,
  output jsonb                        -- resposta bruta do modelo, já interpretada (JSON)
);

CREATE INDEX IF NOT EXISTS ai_outputs_ref_idx ON public.ai_outputs (ref_table, ref_id);
CREATE INDEX IF NOT EXISTS ai_outputs_module_idx ON public.ai_outputs (module, created_at DESC);

ALTER TABLE public.ai_outputs ENABLE ROW LEVEL SECURITY;

-- Sem política para anon/authenticated: só o servidor (service role) grava. Administradores podem ler.
DROP POLICY IF EXISTS "Admins can read ai_outputs" ON public.ai_outputs;
CREATE POLICY "Admins can read ai_outputs"
ON public.ai_outputs FOR SELECT TO authenticated
USING (public.has_role(auth.uid(), 'admin'));

-- Só inclusão: bloqueia UPDATE (inclusive do service role). A exclusão continua possível para atender pedido de
-- apagamento de dados de um titular.
CREATE OR REPLACE FUNCTION public.ai_outputs_no_update()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'ai_outputs é só de inclusão: registros não podem ser alterados';
END;
$$;

DROP TRIGGER IF EXISTS ai_outputs_no_update ON public.ai_outputs;
CREATE TRIGGER ai_outputs_no_update
BEFORE UPDATE ON public.ai_outputs
FOR EACH ROW EXECUTE FUNCTION public.ai_outputs_no_update();

COMMENT ON TABLE public.ai_outputs IS 'Proveniência das correções por IA (pesquisa, fase 1). Só inclusão.';
