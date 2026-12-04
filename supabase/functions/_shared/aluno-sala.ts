// Regras comuns às funções do aluno (SOAP, Reconciliação e Documentação).

/**
 * Salas em que o aluno ainda pode ENTRAR e LER (ver a devolutiva e a própria entrega). Sala encerrada pelo professor
 * ("completed" na Reconciliação e no SOAP, "finished" na Documentação) continua legível; só os envios ficam bloqueados.
 */
export const STATUS_LEITURA = ["active", "completed", "finished"];

/** Só sala ativa aceita envio, mensagem ou checklist. */
export const salaAceitaEnvio = (sala: { status?: string | null }) => sala?.status === "active";

export const MSG_SALA_ENCERRADA = "O professor encerrou esta sala. Você ainda pode ver a sua entrega e a devolutiva, mas não enviar mais nada.";

/** E-mail sem espaços e em minúsculas: a mesma forma em todo lugar. */
export const normEmail = (e: unknown) => (typeof e === "string" ? e.trim().toLowerCase() : "");

/**
 * Acha o aluno da sala pelo e-mail, sem diferenciar maiúsculas nem espaços. Se o mesmo e-mail aparece em mais de uma linha
 * (importação repetida), prefere a que já está em uma dupla, para o aluno não alternar entre "sem dupla" e a dupla certa.
 */
export function acharAluno<T extends { student_email?: string | null; pair_index?: number | null }>(lista: T[] | null | undefined, email: unknown): T | undefined {
  const alvo = normEmail(email);
  if (!alvo) return undefined;
  const iguais = (lista || []).filter((p) => normEmail(p.student_email) === alvo);
  return iguais.find((p) => (p.pair_index ?? -1) >= 0) || iguais[0];
}
