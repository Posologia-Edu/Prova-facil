// Análise de itens (lote 4, D12): dificuldade, discriminação e análise das alternativas.
// Referências: NBME Item-Writing Guide (2016) e a teoria clássica dos testes.
// Funções puras: recebem sessões e respostas já carregadas e não falam com o banco.

import { mcAlternatives, mcCorrectLetter } from "./question-validation";

export interface ItemSession {
  id: string;
  total_score?: number | null;
  max_score?: number | null;
  /** question_id → letra original de cada posição exibida (só quando a prova embaralhou). */
  shuffle_map?: Record<string, string[]> | null;
}

export interface ItemAnswer {
  session_id: string;
  question_id: string;
  answer_json: any;
  answer_text?: string | null;
  points_earned: number | null;
  max_points: number | null;
  ai_score?: number | null;
  teacher_score?: number | null;
  question_bank: { type: string; content_json: any } | null;
}

export interface ItemOverride {
  mode: string;
  correct_letters: string[] | null;
}

export type ItemFlagCode =
  | "too_hard"
  | "too_easy"
  | "negative_discrimination"
  | "weak_discrimination"
  | "suspect_key"
  | "dead_distractor"
  | "annulled"
  | "small_sample";

export interface ItemFlag {
  code: ItemFlagCode;
  tone: "bad" | "warn" | "neutral";
  label: string;
  detail: string;
}

export interface AlternativeStat {
  letter: string;
  text: string;
  correct: boolean;
  count: number;
  share: number; // 0..1 sobre quem respondeu
  upper: number; // escolhas no grupo alto
  lower: number; // escolhas no grupo baixo
}

export interface ItemStat {
  questionId: string;
  type: string;
  text: string;
  n: number;
  /** Dificuldade (índice de facilidade): média da fração de pontos obtida, 0..1. */
  p: number;
  /** Discriminação D = p(grupo alto) − p(grupo baixo), 27% de cada ponta. Null se amostra pequena demais. */
  d: number | null;
  /** Ponto-bisserial corrigido (nota total sem o item). Null se amostra pequena demais. */
  rpb: number | null;
  upperN: number;
  lowerN: number;
  blank: number;
  alternatives: AlternativeStat[];
  flags: ItemFlag[];
  annulled: boolean;
}

/** Abaixo disso os índices de discriminação e distratores não são confiáveis. */
export const MIN_SAMPLE_DISCRIMINATION = 10;
export const MIN_SAMPLE_DISTRACTOR = 15;
export const GROUP_FRACTION = 0.27;

const norm = (v: unknown) => String(v ?? "").trim().toLowerCase();

function fractionOf(a: ItemAnswer): number {
  const max = Number(a.max_points) || 0;
  if (max <= 0) return 0;
  const pts = Number(a.teacher_score ?? a.points_earned ?? a.ai_score) || 0;
  return Math.max(0, Math.min(1, pts / max));
}

function statementOf(cj: any): string {
  const t = cj?.question_text || cj?.statement || cj?.title || "Questão";
  return String(t);
}

function pearson(xs: number[], ys: number[]): number | null {
  const n = xs.length;
  if (n < 3) return null;
  const mx = xs.reduce((s, v) => s + v, 0) / n;
  const my = ys.reduce((s, v) => s + v, 0) / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sxx += (xs[i] - mx) ** 2;
    syy += (ys[i] - my) ** 2;
  }
  if (sxx === 0 || syy === 0) return null;
  return sxy / Math.sqrt(sxx * syy);
}

/** Letra original escolhida pelo aluno numa múltipla escolha ("" se em branco). */
function chosenOriginalLetter(a: ItemAnswer, map?: string[] | null): string {
  const sel = norm(a.answer_json?.selected);
  if (!sel) return "";
  if (!map) return sel;
  const idx = sel.length === 1 ? sel.charCodeAt(0) - 97 : -1;
  if (idx < 0 || idx >= map.length) return "";
  return norm(map[idx]);
}

export function analyzeItems(
  sessions: ItemSession[],
  answers: ItemAnswer[],
  overrides: Record<string, ItemOverride> = {}
): ItemStat[] {
  const sessionById = new Map(sessions.map((s) => [s.id, s]));
  const byQuestion = new Map<string, ItemAnswer[]>();
  for (const a of answers) {
    if (!sessionById.has(a.session_id)) continue;
    const list = byQuestion.get(a.question_id) || [];
    list.push(a);
    byQuestion.set(a.question_id, list);
  }

  // Nota total do aluno em fração, e fração obtida em cada questão
  const sessionTotals = new Map<string, number>(); // soma de pontos
  const sessionMax = new Map<string, number>();
  for (const a of answers) {
    if (!sessionById.has(a.session_id)) continue;
    sessionTotals.set(a.session_id, (sessionTotals.get(a.session_id) || 0) + (Number(a.teacher_score ?? a.points_earned ?? a.ai_score) || 0));
    sessionMax.set(a.session_id, (sessionMax.get(a.session_id) || 0) + (Number(a.max_points) || 0));
  }

  const result: ItemStat[] = [];
  for (const [questionId, list] of byQuestion) {
    const first = list[0];
    const type = first.question_bank?.type || "";
    const cj = first.question_bank?.content_json || {};
    const ov = overrides[questionId];
    const annulled = ov?.mode === "annul";
    const n = list.length;

    const fractions = list.map(fractionOf);
    const p = n > 0 ? fractions.reduce((s, v) => s + v, 0) / n : 0;

    // Grupos alto e baixo pela nota total
    const ranked = list
      .map((a, i) => {
        const tot = sessionTotals.get(a.session_id) || 0;
        const mx = sessionMax.get(a.session_id) || 0;
        return { a, f: fractions[i], total: tot, ratio: mx > 0 ? tot / mx : 0 };
      })
      .sort((x, y) => y.ratio - x.ratio);
    const k = Math.max(1, Math.round(n * GROUP_FRACTION));
    const upper = ranked.slice(0, k);
    const lower = ranked.slice(n - k);
    const enough = n >= MIN_SAMPLE_DISCRIMINATION && k >= 2;
    const mean = (xs: { f: number }[]) => xs.reduce((s, v) => s + v.f, 0) / (xs.length || 1);
    const d = enough ? mean(upper) - mean(lower) : null;

    // Ponto-bisserial corrigido: item contra o restante da prova
    let rpb: number | null = null;
    if (n >= MIN_SAMPLE_DISCRIMINATION) {
      const xs = ranked.map((r) => r.f);
      const ys = ranked.map((r) => {
        const rest = r.total - r.f * (Number(r.a.max_points) || 0);
        const restMax = (sessionMax.get(r.a.session_id) || 0) - (Number(r.a.max_points) || 0);
        return restMax > 0 ? rest / restMax : 0;
      });
      rpb = pearson(xs, ys);
    }

    // Alternativas (só múltipla escolha)
    let alternatives: AlternativeStat[] = [];
    let blank = 0;
    if (type === "multiple_choice") {
      const alts = mcAlternatives(cj);
      const correctLetters = ov?.mode === "set_correct" ? (ov.correct_letters || []).map(norm) : (() => { const c = mcCorrectLetter(cj); return c ? [c] : []; })();
      const counts: Record<string, { c: number; u: number; l: number }> = {};
      for (const alt of alts) counts[alt.letter] = { c: 0, u: 0, l: 0 };
      const upperIds = new Set(upper.map((r) => r.a.session_id));
      const lowerIds = new Set(lower.map((r) => r.a.session_id));
      let answered = 0;
      for (const a of list) {
        const map = sessionById.get(a.session_id)?.shuffle_map?.[questionId];
        const letter = chosenOriginalLetter(a, map);
        if (!letter || !counts[letter]) {
          blank++;
          continue;
        }
        answered++;
        counts[letter].c++;
        if (upperIds.has(a.session_id)) counts[letter].u++;
        if (lowerIds.has(a.session_id)) counts[letter].l++;
      }
      alternatives = alts.map((alt) => ({
        letter: alt.letter,
        text: alt.text,
        correct: correctLetters.includes(alt.letter),
        count: counts[alt.letter].c,
        share: answered > 0 ? counts[alt.letter].c / answered : 0,
        upper: counts[alt.letter].u,
        lower: counts[alt.letter].l,
      }));
    } else if (type === "true_false") {
      for (const a of list) if (!norm(a.answer_json?.selected)) blank++;
    } else {
      for (const a of list) if (!norm(a.answer_text) && !a.answer_json?.selected && !Object.keys(a.answer_json?.matches || {}).length) blank++;
    }

    // Alertas
    const flags: ItemFlag[] = [];
    if (annulled) {
      flags.push({ code: "annulled", tone: "neutral", label: "Anulada", detail: "Questão anulada: todos receberam a pontuação cheia. Os índices abaixo não valem." });
    } else {
      if (n < MIN_SAMPLE_DISCRIMINATION) {
        flags.push({ code: "small_sample", tone: "neutral", label: "Amostra pequena", detail: `Com ${n} resposta(s), os índices ainda não são confiáveis (mínimo ${MIN_SAMPLE_DISCRIMINATION}).` });
      }
      if (n >= 3 && p < 0.3) {
        flags.push({ code: "too_hard", tone: "warn", label: "Muito difícil", detail: "Menos de 30% de acerto. Confira o gabarito e a clareza do enunciado antes de concluir que o conteúdo não foi aprendido." });
      }
      if (n >= 3 && p > 0.95) {
        flags.push({ code: "too_easy", tone: "neutral", label: "Muito fácil", detail: "Mais de 95% de acerto: a questão quase não separa quem sabe de quem não sabe." });
      }
      if (d !== null && d < 0) {
        flags.push({ code: "negative_discrimination", tone: "bad", label: "Discriminação negativa", detail: "Quem foi melhor na prova acertou menos do que quem foi pior. Revise o gabarito e o enunciado." });
      } else if (d !== null && d < 0.15 && p >= 0.3 && p <= 0.95) {
        flags.push({ code: "weak_discrimination", tone: "warn", label: "Discrimina pouco", detail: "A diferença entre o grupo alto e o baixo é menor que 0,15." });
      }
      if (type === "multiple_choice" && alternatives.length > 0 && n >= MIN_SAMPLE_DISTRACTOR) {
        const correct = alternatives.filter((x) => x.correct);
        const bestCorrectUpper = correct.reduce((m, x) => Math.max(m, x.upper), 0);
        const suspects = alternatives.filter((x) => !x.correct && x.upper > x.lower && x.upper > bestCorrectUpper && x.upper >= 2);
        for (const s of suspects) {
          flags.push({ code: "suspect_key", tone: "bad", label: "Gabarito suspeito", detail: `A alternativa ${s.letter.toUpperCase()}, marcada como errada, atraiu mais o grupo alto do que a correta. Confira o gabarito.` });
        }
        const dead = alternatives.filter((x) => !x.correct && x.count === 0);
        if (dead.length > 0) {
          flags.push({ code: "dead_distractor", tone: "warn", label: "Distrator sem uso", detail: `Ninguém escolheu ${dead.map((x) => x.letter.toUpperCase()).join(", ")}. Um distrator que ninguém escolhe não cumpre a função e pode ser trocado.` });
        }
      }
    }

    result.push({
      questionId,
      type,
      text: statementOf(cj),
      n,
      p,
      d,
      rpb,
      upperN: upper.length,
      lowerN: lower.length,
      blank,
      alternatives,
      flags,
      annulled,
    });
  }
  return result;
}

export const flagsNeedingReview = (s: ItemStat) => s.flags.filter((f) => f.tone === "bad" || f.tone === "warn");

export function difficultyLabel(p: number): string {
  if (p < 0.3) return "Difícil";
  if (p <= 0.7) return "Média";
  if (p <= 0.95) return "Fácil";
  return "Muito fácil";
}

export function formatIndex(v: number | null, digits = 2): string {
  return v === null ? "—" : v.toFixed(digits).replace(".", ",");
}
