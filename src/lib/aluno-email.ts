/** E-mail do aluno: mesma forma em todo lugar (sem espaços, minúsculas), porque ele é a "credencial" de entrada por PIN. */
export const normalizarEmail = (e: unknown): string => (typeof e === "string" ? e.trim().toLowerCase() : "");

export const emailValido = (e: unknown): boolean => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizarEmail(e));

/** True se algum participante da sala já usa esse e-mail. */
export function emailJaNaSala(participantes: { student_email?: string | null }[] | null | undefined, email: unknown): boolean {
  const alvo = normalizarEmail(email);
  return !!alvo && (participantes || []).some((p) => normalizarEmail(p.student_email) === alvo);
}

/**
 * Separa quem pode ser importado: sem e-mail repetido (na sala ou dentro da própria lista) e contando quem veio sem e-mail,
 * que entra mas não consegue acessar a atividade até o professor preencher.
 */
export function separarImportaveis<T extends { student_email?: string | null }>(
  candidatos: T[],
  existentes: { student_email?: string | null }[] | null | undefined,
): { novos: T[]; repetidos: number; semEmail: number } {
  const vistos = new Set((existentes || []).map((p) => normalizarEmail(p.student_email)).filter(Boolean));
  const novos: T[] = [];
  let repetidos = 0;
  let semEmail = 0;
  for (const c of candidatos) {
    const e = normalizarEmail(c.student_email);
    if (!e) { semEmail++; novos.push(c); continue; }
    if (vistos.has(e)) { repetidos++; continue; }
    vistos.add(e);
    novos.push(c);
  }
  return { novos, repetidos, semEmail };
}

/** Frase para o aviso depois de importar. */
export function resumoImportacao(n: number, r: { repetidos: number; semEmail: number }): string {
  const partes = [`${n} aluno(s) importado(s).`];
  if (r.repetidos) partes.push(`${r.repetidos} já estavam na sala (mesmo e-mail) e foram pulados.`);
  if (r.semEmail) partes.push(`${r.semEmail} sem e-mail: eles só conseguem entrar depois que você preencher o e-mail.`);
  return partes.join(" ");
}
