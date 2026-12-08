-- Sistema: prova.facil
-- Lote 5c: percepção do aluno-profissional sobre o feedback que recebeu da anamnese realística (estudo E6).
-- Só inclusão, uma resposta por aluno e projeto. O aluno não sabe qual IA escreveu. Só as funções gravam; administradores leem.
CREATE TABLE IF NOT EXISTS public.research_percepcao_feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  project_id uuid NOT NULL REFERENCES public.research_projects(id) ON DELETE CASCADE,
  sorteio_id uuid NOT NULL REFERENCES public.research_sorteios(id) ON DELETE RESTRICT,
  student_email text NOT NULL,
  descreveu smallint NOT NULL CHECK (descreveu BETWEEN 1 AND 5),   -- descreveu bem o meu atendimento
  util smallint NOT NULL CHECK (util BETWEEN 1 AND 5),             -- apontou melhorias concretas e úteis
  justo smallint NOT NULL CHECK (justo BETWEEN 1 AND 5),           -- pareceu justo
  motivou smallint NOT NULL CHECK (motivou BETWEEN 1 AND 5),       -- o tom me motivou a continuar praticando
  mudaria smallint NOT NULL CHECK (mudaria BETWEEN 1 AND 5),       -- mudaria algo na próxima consulta por causa dele
  comentario text,
  UNIQUE (project_id, student_email)
);

DROP TRIGGER IF EXISTS research_percepcao_feedback_solo_inclusao ON public.research_percepcao_feedback;
CREATE TRIGGER research_percepcao_feedback_solo_inclusao
BEFORE UPDATE OR DELETE ON public.research_percepcao_feedback
FOR EACH ROW EXECUTE FUNCTION public.research_solo_inclusao();

ALTER TABLE public.research_percepcao_feedback ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "research_percepcao_feedback admin read" ON public.research_percepcao_feedback;
CREATE POLICY "research_percepcao_feedback admin read" ON public.research_percepcao_feedback
  FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));
