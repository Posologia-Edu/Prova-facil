-- Sistema: prova.facil
-- Lote 4: corretor por link pessoal (segunda professora). O link guarda só o hash do token; quem o tem corrige às cegas,
-- sem login, apenas as respostas da subamostra comum cujos autores aceitaram o termo. Grava só em research_correcoes (papel "segundo").
CREATE TABLE IF NOT EXISTS public.research_corretores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  project_id uuid NOT NULL REFERENCES public.research_projects(id) ON DELETE CASCADE,
  label text NOT NULL,                 -- nome de referência, só o administrador vê
  token_hash text NOT NULL UNIQUE,     -- sha-256 do token; o token em si nunca é guardado
  revoked_at timestamptz,
  last_used_at timestamptz
);

ALTER TABLE public.research_correcoes ADD COLUMN IF NOT EXISTS corretor_id uuid REFERENCES public.research_corretores(id);

ALTER TABLE public.research_corretores ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "research_corretores admin read" ON public.research_corretores;
CREATE POLICY "research_corretores admin read" ON public.research_corretores
  FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));
