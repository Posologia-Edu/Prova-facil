-- Pesquisa, Fase 4: aluno sintético (N1) e confiança por item (N2).
-- Dados de aluno sintético ficam em tabela PRÓPRIA e nunca se misturam às sessões de alunos reais.

CREATE TABLE IF NOT EXISTS public.research_synthetic_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  owner_id uuid NOT NULL,
  patient_id text NOT NULL,              -- custom_virtual_patients.id
  patient_name text,
  level text NOT NULL CHECK (level IN ('excelente', 'mediano', 'fraco', 'inseguro')),
  planted boolean NOT NULL DEFAULT false,-- erro de segurança plantado de propósito
  turns int NOT NULL,
  student_provider text,
  student_model text,
  grader_provider text,
  grader_model text,
  transcript jsonb NOT NULL,             -- [{role, content}]
  idcg_output jsonb,                     -- resposta bruta da IA que corrigiu
  idcg_score numeric,
  isc_count int,
  isc_score numeric,
  isc_risk text,
  status text NOT NULL DEFAULT 'ok',
  error text
);
CREATE INDEX IF NOT EXISTS research_synthetic_runs_idx ON public.research_synthetic_runs (owner_id, level, created_at DESC);
ALTER TABLE public.research_synthetic_runs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins can read research_synthetic_runs" ON public.research_synthetic_runs;
CREATE POLICY "Admins can read research_synthetic_runs" ON public.research_synthetic_runs FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));

-- N2 (confiança por item) não precisa de coluna nova: a confiança vai em student_answers.answer_json.confidence (1 a 3) e o
-- liga/desliga fica em exams.proctoring_config.askConfidence.
