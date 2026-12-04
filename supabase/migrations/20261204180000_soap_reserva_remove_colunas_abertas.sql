-- Rodar SÓ DEPOIS de publicar as funções soap-aluno, grade-soap-v2 e soap-v2-ficha novas e o front (que passam a usar as tabelas privadas).
-- Remove as colunas do paciente reserva que ficaram em tabelas legíveis ao anônimo.
ALTER TABLE public.soap_participants DROP COLUMN IF EXISTS paciente_reserva, DROP COLUMN IF EXISTS reserva_case_index;
ALTER TABLE public.soap_rooms DROP COLUMN IF EXISTS fichas_reserva;
