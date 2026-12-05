-- Provas, lote 4 (LGPD da vigilância): prazo de retenção das fotos da webcam.
-- A exclusão acontece na função exam-proctoring (apaga os arquivos do storage e anula photo_url);
-- esta coluna marca quando as fotos de uma sessão foram apagadas.
-- O prazo vem de exams.proctoring_config.photoRetentionDays (padrão 30 dias, mínimo 7, máximo 365).

ALTER TABLE public.exam_sessions
  ADD COLUMN IF NOT EXISTS photos_purged_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_exam_sessions_photos_pending
  ON public.exam_sessions (started_at)
  WHERE photo_url IS NOT NULL AND photos_purged_at IS NULL;
