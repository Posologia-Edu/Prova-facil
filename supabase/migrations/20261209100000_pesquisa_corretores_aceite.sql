-- Sistema: prova.facil
-- Aceite do termo pela segunda corretora/avaliadora: sem aceite registrado, o link não libera nenhuma fila.
ALTER TABLE public.research_corretores ADD COLUMN IF NOT EXISTS aceite_em timestamptz;
