-- SOAP v2: aluno que faltou à anamnese faz o SOAP com um paciente reserva do sistema.
-- paciente_reserva marca o aluno; reserva_case_index é o caso (posição na lista de casos do roteiro da sala de anamnese vinculada)
-- que o professor escolheu. fichas_reserva guarda, por caso, a "ficha de atendimento": o formulário de anamnese preenchido a partir
-- do roteiro (gerada pela IA e revisada pelo professor), que ocupa o lugar do registro do aluno. Nenhuma política nova: a do dono da sala já cobre.
ALTER TABLE public.soap_participants
  ADD COLUMN IF NOT EXISTS paciente_reserva boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS reserva_case_index integer;
ALTER TABLE public.soap_rooms
  ADD COLUMN IF NOT EXISTS fichas_reserva jsonb NOT NULL DEFAULT '{}'::jsonb;
