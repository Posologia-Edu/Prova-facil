-- Sistema: prova.facil
-- Lote 3 (cadeia SOAP, Reconciliação, Documentação): guarda a pontuação por critério que o docente deu ANTES de ver a IA
-- e a final, para medir a mudança critério a critério. Só as funções (service role) gravam; administradores leem.
ALTER TABLE public.research_correcoes ADD COLUMN IF NOT EXISTS detalhe_antes jsonb;
ALTER TABLE public.research_correcoes ADD COLUMN IF NOT EXISTS detalhe_final jsonb;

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
  IF OLD.detalhe_antes IS NOT NULL AND NEW.detalhe_antes IS DISTINCT FROM OLD.detalhe_antes THEN
    RAISE EXCEPTION 'a pontuação antes da IA não muda depois de gravada';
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
