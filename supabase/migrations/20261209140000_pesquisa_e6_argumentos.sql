-- Estudo E6 (Júri), lote 3: livro de códigos por fonte (Paciente Virtual ou argumentos do Júri), no mesmo módulo de codificação.
-- Rode ANTES do deploy de pesquisa-codificar e pesquisa-exportar.

ALTER TABLE public.research_codebooks ADD COLUMN IF NOT EXISTS scope text NOT NULL DEFAULT 'vp';
ALTER TABLE public.research_codebooks DROP CONSTRAINT IF EXISTS research_codebooks_project_id_version_key;
CREATE UNIQUE INDEX IF NOT EXISTS research_codebooks_project_scope_version_uq ON public.research_codebooks (project_id, scope, version);
