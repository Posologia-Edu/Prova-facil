// Nota final do aluno no SOAP v2 e na Reconciliação v2: 80% rubrica confirmada pelo professor + 20% revisão cruzada recebida.
// Mesma regra de src/lib/soap-grades.ts, recon-v2-nota.ts e doc-v2-nota.ts (as funções não importam de src/).
import { computeFormScore } from "./form-score.ts";

export const PESO_RUBRICA = 0.8;

/** Nota da revisão recebida (0 a 10) a partir do checklist e das respostas. "Não se aplica" sai da conta. null se não há como calcular. */
// deno-lint-ignore no-explicit-any
export function notaDeRevisao(campos: any[] | null | undefined, respostas: Record<string, any> | null | undefined): number | null {
  if (!respostas || typeof respostas !== "object" || !Array.isArray(campos)) return null;
  const max = campos.reduce((s, c) => s + (c.type === "section_header" ? 0 : Number(c.max_score) || 0), 0);
  if (max <= 0) return null;
  const nota = (computeFormScore(campos, respostas) / max) * 10;
  return Math.round(Math.min(10, Math.max(0, nota)) * 100) / 100;
}

/** Sem rubrica confirmada não há nota final. Sem revisão recebida, vale só a rubrica. */
export function notaFinal(rubrica: number | null, revisao: number | null): number | null {
  if (rubrica == null) return null;
  if (revisao == null) return rubrica;
  return Math.round((PESO_RUBRICA * rubrica + (1 - PESO_RUBRICA) * revisao) * 100) / 100;
}

// Revisão cruzada da Documentação v2: 8 itens fixos (+1 por documento extra ativo), sim = 1, em parte = 0,5, não = 0, de 0 a 10.
const ITENS_NUCLEO_DOC = ["rv-destino", "rv-sbar", "rv-cobertura", "rv-grade", "rv-linguagem", "rv-alertas", "rv-coerencia", "rv-usaria"];
const ITEM_EXTRA_DOC: Record<string, string> = { ram: "rv-ram", incidente: "rv-incidente", consulta: "rv-consulta", dispositivo: "rv-dispositivo" };

/** Nota da revisão recebida na Documentação v2 (0 a 10); null se algum item não foi respondido. Mesma regra de src/lib/doc-v2-nota.ts. */
export function notaRevisaoDoc(respostas: Record<string, unknown> | null | undefined, extras: unknown): number | null {
  if (!respostas || typeof respostas !== "object") return null;
  const itens = [...ITENS_NUCLEO_DOC, ...(Array.isArray(extras) ? extras : []).map((e) => ITEM_EXTRA_DOC[String(e)]).filter(Boolean)];
  let soma = 0;
  for (const id of itens) {
    const v = respostas[id];
    if (v === "sim") soma += 1;
    else if (v === "parcial") soma += 0.5;
    else if (v !== "nao") return null;
  }
  return Math.round((soma / itens.length) * 10 * 100) / 100;
}
