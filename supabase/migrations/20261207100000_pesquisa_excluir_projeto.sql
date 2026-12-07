-- Pesquisa: permitir excluir um projeto que nunca teve consentimento, mesmo com termo publicado.
-- Regra anterior: termo publicado nunca podia ser apagado, o que impedia apagar projetos de teste.
-- Agora um termo publicado só pode ser apagado se NENHUM aluno chegou a responder a ele (sem decisão e sem evento de consentimento).
-- Termo publicado continua sem poder ser alterado. A função pesquisa-admin só deixa excluir projeto sem nenhum dado.
CREATE OR REPLACE FUNCTION public.research_terms_imutavel()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.published_at IS NOT NULL AND (
      EXISTS (SELECT 1 FROM public.research_consents WHERE term_id = OLD.id)
      OR EXISTS (SELECT 1 FROM public.research_consent_events WHERE project_id = OLD.project_id)
    ) THEN
      RAISE EXCEPTION 'termo publicado com respostas de alunos não pode ser apagado';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD.published_at IS NOT NULL THEN
    RAISE EXCEPTION 'termo publicado não pode ser alterado: publique uma nova versão';
  END IF;
  RETURN NEW;
END;
$$;
