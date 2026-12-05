// Apoio da exportação em PDF (lote 4): texto seguro, embaralhamento reproduzível e gabarito por tipo de questão.

import { mcAlternatives, mcCorrectLetter, tfAnswer } from "./question-validation";

export interface PdfQuestion {
  type: string;
  title: string;
  points: number;
  contentJson?: Record<string, any>;
}

/** Escapa texto vindo do banco ou do Marketplace antes de entrar em innerHTML. Quebras de linha viram <br>. */
export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export const escapeHtmlBr = (value: unknown) => escapeHtml(value).replace(/\r?\n/g, "<br>");

/** Gerador pseudoaleatório com semente (mulberry32): a mesma semente repete a mesma ordem. */
export function seededRandom(seed: string): () => number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffleWith<T>(array: T[], rand: () => number): T[] {
  const out = [...array];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Embaralha as questões de uma seção sem separar o enunciado-base (case_stem) das questões que dependem dele.
 * O enunciado-base abre um grupo com as questões que vêm depois dele, até o próximo enunciado-base.
 */
export function shuffleKeepingStems<Q extends { type: string }>(questions: Q[], rand: () => number): Q[] {
  const groups: Q[][] = [];
  for (const q of questions) {
    if (q.type === "case_stem" || groups.length === 0) groups.push([q]);
    else if (groups[groups.length - 1][0].type === "case_stem") groups[groups.length - 1].push(q);
    else groups.push([q]);
  }
  const shuffled = shuffleWith(groups, rand).map((g) =>
    g[0].type === "case_stem" ? [g[0], ...shuffleWith(g.slice(1), rand)] : g
  );
  return shuffled.flat();
}

/** Número de bolhas do cartão-resposta para uma questão de múltipla escolha (mínimo 2, máximo 5). */
export function bubbleCount(q: PdfQuestion): number {
  const n = mcAlternatives(q.contentJson).length;
  if (n === 0) return 5;
  return Math.max(2, Math.min(5, n));
}

/** Resposta esperada, em texto, para a página de gabarito. */
export function answerKeyText(q: PdfQuestion): string {
  const c = q.contentJson;
  if (!c) return "— (sem gabarito)";

  if (q.type === "multiple_choice") {
    const letter = mcCorrectLetter(c);
    if (!letter) return "— (sem gabarito)";
    const alt = mcAlternatives(c).find((a) => a.letter === letter);
    return alt ? `${letter.toUpperCase()}) ${alt.text}` : letter.toUpperCase();
  }

  if (q.type === "true_false") {
    const a = tfAnswer(c.correct_answer ?? c.correctAnswer ?? c.isTrue);
    return a === "true" ? "Verdadeiro" : a === "false" ? "Falso" : "— (sem gabarito)";
  }

  if (q.type === "matching") {
    const colA: unknown[] = Array.isArray(c.column_a) ? c.column_a : [];
    const colB: unknown[] = Array.isArray(c.column_b) ? c.column_b : [];
    const cm = c.correct_matches;
    if (colA.length > 0 && cm && typeof cm === "object") {
      const parts: string[] = [];
      for (let i = 0; i < colA.length; i++) {
        const idx = Number((cm as any)[String(i)] ?? (cm as any)[i]);
        if (Number.isInteger(idx) && idx >= 0 && idx < colB.length) parts.push(`${i + 1} → ${String.fromCharCode(65 + idx)}`);
        else parts.push(`${i + 1} → ?`);
      }
      return parts.join(";  ");
    }
    const pairs = c.pairs as { left: string; right: string }[] | undefined;
    if (Array.isArray(pairs) && pairs.length > 0) return pairs.map((p) => `${p.left} → ${p.right}`).join("; ");
    return "— (sem gabarito)";
  }

  if (q.type === "open_ended") {
    const expected = String(c.expected_answer || c.expectedAnswer || c.correct_answer || "").trim();
    const rubric: any[] = Array.isArray(c.rubric) ? c.rubric : [];
    const rubricText = rubric
      .filter((r) => r && r.criterion)
      .map((r, i) => `${i + 1}) ${r.criterion}${r.weight != null ? ` (${r.weight}%)` : ""}${r.descriptor ? `: ${r.descriptor}` : ""}`)
      .join("\n");
    const parts = [expected, rubricText ? `Critérios:\n${rubricText}` : ""].filter(Boolean);
    return parts.length > 0 ? parts.join("\n") : "— (sem resposta esperada)";
  }

  return "—";
}

/** Quantidade de linhas de resposta de uma dissertativa, conforme a pontuação, entre 4 e 12. */
export function openAnswerLines(points: number, perPoint = 3): number {
  const p = Number.isFinite(points) ? points : 1;
  return Math.max(4, Math.min(12, Math.round(4 + (p - 1) * perPoint)));
}
