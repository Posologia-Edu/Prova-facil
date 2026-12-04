-- SOAP v2, paciente reserva: a marcação do aluno e a ficha de atendimento ficam em tabelas PRIVADAS (sem política para anon):
-- só o dono da sala e as funções do servidor (soap-aluno, grade-soap-v2, soap-v2-ficha) chegam a elas.
-- Assim o aluno não lê as fichas (conteúdo do roteiro), não se marca como reserva e não troca o caso.
CREATE TABLE IF NOT EXISTS public.soap_v2_reserva_alunos (
  participant_id uuid PRIMARY KEY REFERENCES public.soap_participants(id) ON DELETE CASCADE,
  room_id uuid NOT NULL REFERENCES public.soap_rooms(id) ON DELETE CASCADE,
  case_index integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.soap_v2_reserva_fichas (
  room_id uuid NOT NULL REFERENCES public.soap_rooms(id) ON DELETE CASCADE,
  case_index integer NOT NULL,
  respostas jsonb NOT NULL DEFAULT '{}'::jsonb,
  revisada boolean NOT NULL DEFAULT false,
  titulo text,
  gerada_em timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, case_index)
);

CREATE INDEX IF NOT EXISTS idx_soap_v2_reserva_alunos_room ON public.soap_v2_reserva_alunos(room_id);

ALTER TABLE public.soap_v2_reserva_alunos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.soap_v2_reserva_fichas ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can manage all soap_v2_reserva_alunos" ON public.soap_v2_reserva_alunos FOR ALL TO public
  USING (has_role(auth.uid(), 'admin'::app_role)) WITH CHECK (has_role(auth.uid(), 'admin'::app_role));
CREATE POLICY "Owner can manage soap_v2_reserva_alunos" ON public.soap_v2_reserva_alunos FOR ALL TO public
  USING (EXISTS (SELECT 1 FROM public.soap_rooms r WHERE r.id = soap_v2_reserva_alunos.room_id AND r.user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.soap_rooms r WHERE r.id = soap_v2_reserva_alunos.room_id AND r.user_id = auth.uid()));

CREATE POLICY "Admins can manage all soap_v2_reserva_fichas" ON public.soap_v2_reserva_fichas FOR ALL TO public
  USING (has_role(auth.uid(), 'admin'::app_role)) WITH CHECK (has_role(auth.uid(), 'admin'::app_role));
CREATE POLICY "Owner can manage soap_v2_reserva_fichas" ON public.soap_v2_reserva_fichas FOR ALL TO public
  USING (EXISTS (SELECT 1 FROM public.soap_rooms r WHERE r.id = soap_v2_reserva_fichas.room_id AND r.user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.soap_rooms r WHERE r.id = soap_v2_reserva_fichas.room_id AND r.user_id = auth.uid()));
