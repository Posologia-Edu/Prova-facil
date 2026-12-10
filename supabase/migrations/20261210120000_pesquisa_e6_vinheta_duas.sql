-- Estudo E6 (Júri): DUAS vinhetas equivalentes (A e B) com ordem cruzada sorteada por aluno, sem turma de comparação,
-- com prazo para o "antes" e o "depois" e registro dos lembretes por e-mail.
-- A ordem de cada aluno não é guardada: ela sai de um hash SHA-256 do projeto e do e-mail (função ordemDoAluno) (reproduzível pela resposta e pela exportação).

-- 1) Duas vinhetas por projeto (slot A e B), em vez de uma.
ALTER TABLE public.research_vignettes ADD COLUMN IF NOT EXISTS slot text NOT NULL DEFAULT 'A';
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'research_vignettes_slot_check') THEN
    ALTER TABLE public.research_vignettes ADD CONSTRAINT research_vignettes_slot_check CHECK (slot IN ('A', 'B'));
  END IF;
END $$;
ALTER TABLE public.research_vignettes DROP CONSTRAINT IF EXISTS research_vignettes_project_id_key;
CREATE UNIQUE INDEX IF NOT EXISTS research_vignettes_project_slot_uq ON public.research_vignettes (project_id, slot);

-- 2) Uma resposta por aluno e momento, qualquer que seja a vinheta (antes só valia por vinheta).
CREATE UNIQUE INDEX IF NOT EXISTS research_vignette_responses_momento_uq ON public.research_vignette_responses (project_id, moment, student_email);

-- 3) Prazos por turma (nulo = sem prazo).
ALTER TABLE public.research_project_classes ADD COLUMN IF NOT EXISTS vinheta_pre_prazo timestamptz;
ALTER TABLE public.research_project_classes ADD COLUMN IF NOT EXISTS vinheta_pos_prazo timestamptz;

-- 4) Lembretes enviados (para não repetir em menos de 20 horas e para o docente ver quantos foram).
CREATE TABLE IF NOT EXISTS public.research_vignette_lembretes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.research_projects(id) ON DELETE CASCADE,
  class_id uuid NOT NULL,
  moment text NOT NULL CHECK (moment IN ('pre', 'pos')),
  student_email text NOT NULL,
  sent_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS research_vignette_lembretes_idx ON public.research_vignette_lembretes (project_id, class_id, moment, student_email, sent_at DESC);
ALTER TABLE public.research_vignette_lembretes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins can read research_vignette_lembretes" ON public.research_vignette_lembretes;
CREATE POLICY "Admins can read research_vignette_lembretes" ON public.research_vignette_lembretes FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));
