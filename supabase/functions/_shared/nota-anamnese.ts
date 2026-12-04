// Nota da rodada da anamnese: 70% da média (professor, observador) + 30% do registro escrito.
// Mesma regra de src/lib/anamnese-registro.ts (as funções não importam de src/). Se mudar lá, mude aqui.

export const PESO_REGISTRO = 0.3;

/** Pontuação CONFIRMADA do registro (0–10) de uma resposta de anamnese, ou null se ainda não foi pontuada. */
// deno-lint-ignore no-explicit-any
export function notaDoRegistro(resp: any): number | null {
  if (!resp) return null;
  const av = resp.registro ?? resp.answers_json?._avaliacao_registro;
  if (!av?.confirmado) return null;
  return resp.score != null ? Number(resp.score) : null;
}

/**
 * Sem a nota do registro, vale só a média (parcial). Se a rodada terminou, a sala tem o formulário de registro e o aluno NÃO enviou
 * o registro (`registroAusente`), o registro vale 0. Sem nenhuma avaliação na rodada (aluno ausente), a regra não se aplica.
 */
export function notaDaRodada(prof: number | null, obs: number | null, registro: number | null, registroAusente = false): number {
  const disponiveis = [prof, obs].filter((n): n is number => n != null);
  const media = disponiveis.length > 0 ? disponiveis.reduce((a, b) => a + b, 0) / disponiveis.length : 0;
  if (registro == null && registroAusente && disponiveis.length > 0) return (1 - PESO_REGISTRO) * media;
  if (registro == null) return media;
  return (1 - PESO_REGISTRO) * media + PESO_REGISTRO * registro;
}
