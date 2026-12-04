-- Reconciliação v2: aluno que faltou ao SOAP faz a Reconciliação com um paciente reserva do sistema.
-- paciente_reserva marca o aluno (o professor vê, a nota não muda); caso_reserva_id é o caso que o professor escolheu
-- entre os da própria sala e vale para a dupla toda. Sem caso escolhido, vale a regra de sempre. Nenhuma política nova.
ALTER TABLE public.reconciliation_participants
  ADD COLUMN IF NOT EXISTS paciente_reserva boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS caso_reserva_id uuid REFERENCES public.reconciliation_clinical_cases(id) ON DELETE SET NULL;
