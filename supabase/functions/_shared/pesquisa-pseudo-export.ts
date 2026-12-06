// Ajudantes da exportação de pesquisa: limpeza de texto livre, tabelas e contagem de exclusões.

export interface Tabela { colunas: string[]; linhas: unknown[][]; descricoes: Record<string, string> }

export function novaTabela(descricoes: Record<string, string>): Tabela {
  return { colunas: Object.keys(descricoes), linhas: [], descricoes };
}
export function addLinha(t: Tabela, obj: Record<string, unknown>) {
  t.linhas.push(t.colunas.map((c) => {
    const v = obj[c];
    if (v === undefined || v === null) return "";
    if (typeof v === "object") return JSON.stringify(v);
    return v;
  }));
}

/** Limpeza automática de texto livre: troca e-mails e nomes (inteiros e partes com 4+ letras) por [NOME]. Não é perfeita. */
export function criarLimpador(nomes: string[]) {
  const partes = new Set<string>();
  for (const n of nomes) {
    const limpo = (n || "").trim();
    if (limpo.length >= 4) partes.add(limpo);
    for (const p of limpo.split(/\s+/)) if (p.replace(/[^\p{L}]/gu, "").length >= 4) partes.add(p.replace(/[^\p{L}'-]/gu, ""));
  }
  // frases mais longas primeiro, para não sobrar pedaço de nome
  const escapar = (p: string) => p.split("").map((c) => (".*+?^${}()|[]\\".includes(c) ? "\\" + c : c)).join("");
  const ordenadas = [...partes].sort((a, b) => b.length - a.length).map(escapar);
  const reNomes = ordenadas.length ? new RegExp(String.raw`(?<![\p{L}])(?:` + ordenadas.join("|") + String.raw`)(?![\p{L}])`, "giu") : null;
  const reEmail = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
  let trocas = 0;
  const limpar = (t: unknown): string => {
    let s = typeof t === "string" ? t : t == null ? "" : JSON.stringify(t);
    s = s.replace(reEmail, () => { trocas++; return "[EMAIL]"; });
    if (reNomes) s = s.replace(reNomes, () => { trocas++; return "[NOME]"; });
    return s;
  };
  return { limpar, trocas: () => trocas };
}

export type Exclusoes = Record<string, Record<string, number>>;
export function contar(ex: Exclusoes, modulo: string, motivo: string) {
  const m = (ex[modulo] ||= {});
  m[motivo] = (m[motivo] || 0) + 1;
}

export function chunk<T>(arr: T[], n = 100): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}
