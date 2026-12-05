/**
 * Monta o texto da correção item a item (o que o professor copiava para o Gemini) a partir do JSON salvo pela correção da IA.
 * Aceita texto simples, ou objeto com um item por pergunta ({ score, feedback }) e uma chave "feedback" com o resumo geral.
 */
export function correcaoDeJson(json: unknown, fields: { id: string; label?: string; max_score?: number }[] = []): string {
  if (!json) return "";
  if (typeof json === "string") return json;
  if (typeof json !== "object" || Array.isArray(json)) return "";
  const NL = String.fromCharCode(10);
  const linhas: string[] = [];
  for (const [k, v] of Object.entries(json as Record<string, any>)) {
    if (k === "feedback" || k === "rubric_version") continue;
    const f = fields.find((x) => x.id === k);
    const rotulo = f?.label && !/^item[_ ]?\d+$/i.test(f.label) ? f.label : `Pergunta ${f?.label || k}`;
    if (v && typeof v === "object") {
      const max = f?.max_score ? ` de ${f.max_score}` : "";
      linhas.push(`${rotulo}: ${v.feedback || ""} (nota ${v.score ?? 0}${max})`);
    } else if (v != null && v !== "") linhas.push(`${rotulo}: ${v}`);
  }
  const geral = (json as any).feedback;
  if (typeof geral === "string" && geral.trim()) linhas.push(`RESUMO GERAL: ${geral.trim()}`);
  return linhas.join(NL);
}
