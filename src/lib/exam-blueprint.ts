// Blueprint da prova (lote 4): o que a prova cobre (tags), em que dificuldade e nível de Bloom,
// e se as letras do gabarito estão equilibradas. Funções puras, usadas no Compositor e no ExamEditor.

import { mcAlternatives, mcCorrectLetter, tfAnswer } from "./question-validation";

export interface BlueprintItem {
  type: string;
  points: number;
  difficulty?: string | null;
  tags?: string[] | null;
  contentJson?: Record<string, any> | null;
}

export interface BucketCount {
  key: string;
  label: string;
  count: number;
  points: number;
}

export interface LetterBalance {
  /** Letras do gabarito das múltiplas escolhas e quantas vezes cada uma é a correta. */
  counts: { letter: string; count: number }[];
  total: number;
  /** Mensagem quando há desequilíbrio claro; null se está bom ou se há poucas questões para avaliar. */
  warning: string | null;
}

export interface Blueprint {
  total: number;
  totalPoints: number;
  byTag: BucketCount[];
  byDifficulty: BucketCount[];
  byBloom: BucketCount[];
  byType: BucketCount[];
  letters: LetterBalance;
  trueFalse: { true: number; false: number; warning: string | null };
  untagged: number;
  warnings: string[];
}

export const BLOOM_LABELS: Record<string, string> = {
  remembering: "Lembrar",
  understanding: "Compreender",
  applying: "Aplicar",
  analyzing: "Analisar",
  evaluating: "Avaliar",
  creating: "Criar",
};
const BLOOM_ORDER = Object.keys(BLOOM_LABELS);

export const DIFFICULTY_LABELS: Record<string, string> = { easy: "Fácil", medium: "Média", hard: "Difícil" };
const DIFFICULTY_ORDER = ["easy", "medium", "hard"];

export const TYPE_LABELS: Record<string, string> = {
  multiple_choice: "Múltipla escolha",
  true_false: "V ou F",
  open_ended: "Dissertativa",
  matching: "Associação",
};

function bump(map: Map<string, BucketCount>, key: string, label: string, points: number) {
  const cur = map.get(key) || { key, label, count: 0, points: 0 };
  cur.count++;
  cur.points += points;
  map.set(key, cur);
}

const roundPts = (n: number) => Math.round(n * 100) / 100;

export function bloomOf(cj: Record<string, any> | null | undefined): string | null {
  const b = cj?.bloom_level ?? cj?.bloom ?? cj?.generation_meta?.bloom_level;
  const s = String(b ?? "").trim().toLowerCase();
  return s || null;
}

export function buildBlueprint(items: BlueprintItem[]): Blueprint {
  const answerable = items.filter((i) => i.type !== "case_stem");
  const tags = new Map<string, BucketCount>();
  const diffs = new Map<string, BucketCount>();
  const blooms = new Map<string, BucketCount>();
  const types = new Map<string, BucketCount>();
  const letterCounts = new Map<string, number>();
  let mcTotal = 0;
  let tfTrue = 0;
  let tfFalse = 0;
  let untagged = 0;
  let totalPoints = 0;

  for (const it of answerable) {
    const pts = Number(it.points) || 0;
    totalPoints += pts;
    const itemTags = (it.tags || []).map((t) => String(t).trim()).filter(Boolean);
    if (itemTags.length === 0) {
      untagged++;
      bump(tags, "__none", "Sem tag", pts);
    } else {
      for (const t of itemTags) bump(tags, t.toLowerCase(), t, pts);
    }
    const d = String(it.difficulty || "").toLowerCase();
    bump(diffs, d || "__none", DIFFICULTY_LABELS[d] || "Sem dificuldade", pts);
    const b = bloomOf(it.contentJson);
    bump(blooms, b || "__none", b ? BLOOM_LABELS[b] || b : "Sem nível", pts);
    bump(types, it.type, TYPE_LABELS[it.type] || it.type, pts);

    if (it.type === "multiple_choice") {
      const letter = mcCorrectLetter(it.contentJson);
      if (letter && mcAlternatives(it.contentJson).length > 0) {
        mcTotal++;
        letterCounts.set(letter, (letterCounts.get(letter) || 0) + 1);
      }
    } else if (it.type === "true_false") {
      const a = tfAnswer(it.contentJson?.correct_answer ?? it.contentJson?.correctAnswer);
      if (a === "true") tfTrue++;
      else if (a === "false") tfFalse++;
    }
  }

  const sortBy = (arr: BucketCount[], order: string[]) =>
    arr.sort((a, b) => {
      const ia = order.indexOf(a.key);
      const ib = order.indexOf(b.key);
      if (ia !== -1 || ib !== -1) return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
      return b.count - a.count || a.label.localeCompare(b.label);
    });
  const fin = (m: Map<string, BucketCount>) => [...m.values()].map((b) => ({ ...b, points: roundPts(b.points) }));

  const letters = [...letterCounts.entries()].map(([letter, count]) => ({ letter, count })).sort((a, b) => a.letter.localeCompare(b.letter));
  let letterWarning: string | null = null;
  if (mcTotal >= 8 && letters.length > 0) {
    const max = Math.max(...letters.map((l) => l.count));
    const top = letters.find((l) => l.count === max)!;
    const distinct = letters.length;
    if (max / mcTotal > 0.4) letterWarning = `A letra ${top.letter.toUpperCase()} é a correta em ${Math.round((max / mcTotal) * 100)}% das questões de múltipla escolha. Alunos percebem esse padrão.`;
    else if (distinct <= 2 && mcTotal >= 8) letterWarning = "O gabarito usa só duas letras. Distribua melhor as respostas corretas.";
  }

  const tfTotal = tfTrue + tfFalse;
  let tfWarning: string | null = null;
  if (tfTotal >= 6) {
    const share = Math.max(tfTrue, tfFalse) / tfTotal;
    if (share > 0.65) tfWarning = `${tfTrue > tfFalse ? "Verdadeiro" : "Falso"} é a resposta em ${Math.round(share * 100)}% dos itens V ou F.`;
  }

  const warnings: string[] = [];
  if (answerable.length >= 5 && untagged / answerable.length > 0.3) warnings.push(`${untagged} questão(ões) sem tag: o blueprint por conteúdo fica incompleto.`);
  const hardShare = (diffs.get("hard")?.count || 0) / (answerable.length || 1);
  const easyShare = (diffs.get("easy")?.count || 0) / (answerable.length || 1);
  if (answerable.length >= 8 && hardShare > 0.6) warnings.push("Mais de 60% das questões são difíceis: a prova tende a não separar bem os alunos.");
  if (answerable.length >= 8 && easyShare > 0.6) warnings.push("Mais de 60% das questões são fáceis: a prova tende a não separar bem os alunos.");
  const lowBloom = (blooms.get("remembering")?.count || 0) + (blooms.get("understanding")?.count || 0);
  if (answerable.length >= 8 && lowBloom / answerable.length > 0.8) warnings.push("Mais de 80% das questões pedem só lembrar ou compreender. Considere itens de aplicação e análise.");
  if (letterWarning) warnings.push(letterWarning);
  if (tfWarning) warnings.push(tfWarning);

  return {
    total: answerable.length,
    totalPoints: roundPts(totalPoints),
    byTag: sortBy(fin(tags), []).filter((b) => b.key !== "__none").concat(fin(tags).filter((b) => b.key === "__none")),
    byDifficulty: sortBy(fin(diffs), DIFFICULTY_ORDER),
    byBloom: sortBy(fin(blooms), BLOOM_ORDER),
    byType: sortBy(fin(types), []),
    letters: { counts: letters, total: mcTotal, warning: letterWarning },
    trueFalse: { true: tfTrue, false: tfFalse, warning: tfWarning },
    untagged,
    warnings,
  };
}
