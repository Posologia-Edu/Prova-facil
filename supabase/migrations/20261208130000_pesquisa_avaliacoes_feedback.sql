-- Sistema: prova.facil
-- Lote 5b: avaliação cega, por dois avaliadores (links pessoais), do texto BRUTO que a IA escreveu como feedback da anamnese.
-- Só inclusão: uma nota por avaliador e por rodada sorteada. O avaliador não vê qual IA escreveu.
CREATE TABLE IF NOT EXISTS public.research_avaliacoes_feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  project_id uuid NOT NULL REFERENCES public.research_projects(id) ON DELETE CASCADE,
  sorteio_id uuid NOT NULL REFERENCES public.research_sorteios(id) ON DELETE RESTRICT,
  corretor_id uuid NOT NULL REFERENCES public.research_corretores(id),
  fidelidade smallint NOT NULL CHECK (fidelidade BETWEEN 1 AND 5),     -- fidelidade às anotações do professor
  ausencias smallint NOT NULL CHECK (ausencias BETWEEN 1 AND 5),       -- ausências específicas do caso, conferidas contra o roteiro
  invencao text NOT NULL CHECK (invencao IN ('nenhuma', 'leve', 'grave')),
  tom smallint NOT NULL CHECK (tom BETWEEN 1 AND 5),
  comentario text,
  opened_at timestamptz,
  UNIQUE (sorteio_id, corretor_id)
);

DROP TRIGGER IF EXISTS research_avaliacoes_feedback_solo_inclusao ON public.research_avaliacoes_feedback;
CREATE TRIGGER research_avaliacoes_feedback_solo_inclusao
BEFORE UPDATE OR DELETE ON public.research_avaliacoes_feedback
FOR EACH ROW EXECUTE FUNCTION public.research_solo_inclusao();

ALTER TABLE public.research_avaliacoes_feedback ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "research_avaliacoes_feedback admin read" ON public.research_avaliacoes_feedback;
CREATE POLICY "research_avaliacoes_feedback admin read" ON public.research_avaliacoes_feedback
  FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));
