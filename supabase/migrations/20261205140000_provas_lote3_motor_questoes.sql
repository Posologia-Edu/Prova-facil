-- Provas, lote 3 (motor de questões). Decisão D10.

-- 1) Rascunho / aprovada. As questões que já existem ficam aprovadas; as geradas por IA entram como rascunho
--    e só são aprovadas depois da revisão do professor. Prova com questão em rascunho não é publicada.
ALTER TABLE public.question_bank
  ADD COLUMN IF NOT EXISTS review_status text NOT NULL DEFAULT 'approved';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'question_bank_review_status_check'
  ) THEN
    ALTER TABLE public.question_bank
      ADD CONSTRAINT question_bank_review_status_check CHECK (review_status IN ('draft', 'approved'));
  END IF;
END $$;

-- 2) Resultado da geração e da auditoria (conferência do gabarito, falhas encontradas, erro típico que cada distrator representa).
--    Fica FORA do content_json de propósito: o content_json chega ao aluno durante a prova.
ALTER TABLE public.question_bank
  ADD COLUMN IF NOT EXISTS generation_meta jsonb;

NOTIFY pgrst, 'reload schema';
