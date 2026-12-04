-- Documentação v2: aluno que faltou à Reconciliação faz a Documentação com um paciente reserva do sistema.
-- paciente_reserva marca o aluno (o professor vê, a nota não muda); caso_reserva_id é o caso que o professor escolheu
-- entre os da própria sala. Sem caso escolhido, vale o rodízio de sempre. Nenhuma política nova: a do dono da sala já cobre.
ALTER TABLE public.documentation_participants
  ADD COLUMN IF NOT EXISTS paciente_reserva boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS caso_reserva_id uuid REFERENCES public.documentation_clinical_cases(id) ON DELETE SET NULL;
