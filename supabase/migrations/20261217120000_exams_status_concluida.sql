-- O CHECK original só aceitava draft/published/archived, então o app (que grava
-- 'completed', 'in_progress', 'grading') tinha o UPDATE rejeitado em silêncio.
ALTER TABLE public.exams DROP CONSTRAINT IF EXISTS exams_status_check;
ALTER TABLE public.exams
  ADD CONSTRAINT exams_status_check
  CHECK (status IN ('draft', 'published', 'archived', 'in_progress', 'grading', 'completed'));
