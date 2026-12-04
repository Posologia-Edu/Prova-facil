-- Reconciliação: uma única resposta por dupla e sala.
-- Antes, dois parceiros que enviavam a BPMH quase juntos criavam duas linhas, e as telas e funções que procuram "a" resposta da dupla
-- passavam a falhar (erro de mais de uma linha). O índice é parcial (dupla formada, pair_index >= 0): alunos sem dupla não entram na regra.
-- Só cria o índice se não houver duplicatas hoje; se houver, avisa e não mexe em nenhum dado (apague a duplicata mais antiga e rode de novo).
--   Para listar duplicatas:  SELECT room_id, pair_index, count(*) FROM public.reconciliation_responses
--                            WHERE pair_index >= 0 GROUP BY 1, 2 HAVING count(*) > 1;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.reconciliation_responses WHERE pair_index >= 0 GROUP BY room_id, pair_index HAVING count(*) > 1) THEN
    RAISE NOTICE 'reconciliation_responses tem duplicatas por (room_id, pair_index): indice unico NAO criado.';
  ELSE
    CREATE UNIQUE INDEX IF NOT EXISTS uq_reconciliation_responses_room_pair
      ON public.reconciliation_responses (room_id, pair_index) WHERE pair_index >= 0;
  END IF;
END $$;
