// Correção das questões objetivas, compartilhada por student-exam-access (envio do aluno) e exam-regrade (anulação e troca de gabarito).
// Só funções puras: nada aqui fala com o banco.

export const norm = (v: unknown) => String(v ?? "").trim().toLowerCase();

/** Chaves de content_json que nunca vão para o aluno enquanto a prova está aberta (gabarito, explicação, rubrica). */
export const SECRET_KEY = /correct|answer|explanation|rationale|gabarito|rubric|grading|feedback|solution|distractor|ai_meta|audit/i;

export type Alt = { letter: string; text: string; image: string | null; correct: boolean };

/** Alternativas de uma questão de múltipla escolha, qualquer que seja o formato gravado (alternatives[] ou options{}/[]). */
export function getAlternatives(content: Record<string, any>): Alt[] {
  if (Array.isArray(content.alternatives)) {
    return content.alternatives.map((a: any, i: number) => ({
      letter: String(a?.letter ?? String.fromCharCode(97 + i)),
      text: String(a?.text ?? ""),
      image: a?.image || null,
      correct: !!a?.correct,
    }));
  }
  const opts = content.options;
  if (Array.isArray(opts)) {
    return opts.map((o: any, i: number) => ({
      letter: String.fromCharCode(97 + i),
      text: typeof o === "string" ? o : String(o?.text ?? ""),
      image: null,
      correct: typeof o === "object" && !!o?.isCorrect,
    }));
  }
  if (opts && typeof opts === "object") {
    return Object.entries(opts)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => ({
        letter: k,
        text: typeof v === "string" ? v : String((v as any)?.text ?? ""),
        image: null,
        correct: false,
      }));
  }
  return [];
}

/** Letra correta (minúscula) da múltipla escolha no formato ORIGINAL da questão, ou null se não há gabarito. */
export function getCorrectLetter(content: Record<string, any>): string | null {
  const alts = getAlternatives(content);
  const flagged = alts.find((a) => a.correct);
  if (flagged) return norm(flagged.letter);
  if (content.correct_answer != null && String(content.correct_answer).trim() !== "") return norm(content.correct_answer);
  return null;
}

/** Verdadeiro/Falso: aceita true/false, v/f, verdadeiro/falso e o formato antigo a/b (a = Verdadeiro). */
export function normTF(v: unknown): "true" | "false" | null {
  const s = norm(v);
  if (["true", "v", "verdadeiro", "a"].includes(s)) return "true";
  if (["false", "f", "falso", "b"].includes(s)) return "false";
  return null;
}

/** Letra exibida → letra original, usando o mapa gravado na sessão (posição i exibida = letra original map[i]). */
export function toOriginalLetter(selected: unknown, map?: string[] | null): string {
  const s = norm(selected);
  if (!map) return s;
  const idx = s.length === 1 ? s.charCodeAt(0) - 97 : -1;
  if (idx < 0 || idx >= map.length) return "";
  return norm(map[idx]);
}

/** Conteúdo da questão sem nada que denuncie a resposta (tela da prova e tela de resultado antes da liberação). */
export function publicContent(content: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(content || {})) {
    if (SECRET_KEY.test(k)) continue;
    if (k === "options" || k === "alternatives") continue;
    out[k] = v;
  }
  return out;
}

export const OBJECTIVE_TYPES = ["multiple_choice", "true_false", "matching"];
export const isObjectiveType = (type: string) => OBJECTIVE_TYPES.includes(type);

const round2 = (n: number) => Math.round(n * 100) / 100;

export type Override = { mode: "annul" | "set_correct"; correct_letters?: string[] | null } | null | undefined;

export interface GradeResult {
  isCorrect: boolean;
  pointsEarned: number;
  /** A questão não tem gabarito utilizável: nota 0 e o professor precisa corrigir a questão. */
  keyMissing: boolean;
}

/** Associação: compara os pares do aluno ({"0":"2"}) com correct_matches ({"0":2}). Nota proporcional aos pares certos. */
export function gradeMatching(content: Record<string, any>, answerJson: Record<string, any> | null | undefined, points: number): GradeResult {
  const cm = content?.correct_matches;
  const colA: unknown[] = Array.isArray(content?.column_a) ? content.column_a : [];
  if (!cm || typeof cm !== "object" || colA.length === 0) {
    return { isCorrect: false, pointsEarned: 0, keyMissing: true };
  }
  const student = (answerJson?.matches && typeof answerJson.matches === "object" ? answerJson.matches : {}) as Record<string, unknown>;
  let right = 0;
  for (let i = 0; i < colA.length; i++) {
    const expected = (cm as any)[String(i)] ?? (cm as any)[i];
    const given = student[String(i)];
    if (expected == null || given == null || given === "") continue;
    if (String(given) === String(expected)) right++;
  }
  return {
    isCorrect: right === colA.length,
    pointsEarned: round2((points * right) / colA.length),
    keyMissing: false,
  };
}

/** Corrige uma resposta objetiva. `shuffleMapForQuestion`: ordem exibida → letra original (só múltipla escolha). */
export function gradeObjective(args: {
  type: string;
  content: Record<string, any>;
  answerJson: Record<string, any> | null | undefined;
  shuffleMapForQuestion?: string[] | null;
  points: number;
  override?: Override;
}): GradeResult {
  const { type, content, answerJson, shuffleMapForQuestion, points, override } = args;

  // Anulada: todos recebem a pontuação cheia, inclusive quem deixou em branco
  if (override?.mode === "annul") return { isCorrect: true, pointsEarned: round2(points), keyMissing: false };

  if (type === "matching") return gradeMatching(content, answerJson, points);

  if (type === "true_false") {
    const selected = normTF(answerJson?.selected);
    const accepted = override?.mode === "set_correct"
      ? (override.correct_letters || []).map((l) => normTF(l)).filter((l): l is "true" | "false" => !!l)
      : (() => { const c = normTF(content?.correct_answer); return c ? [c] : []; })();
    if (accepted.length === 0) return { isCorrect: false, pointsEarned: 0, keyMissing: true };
    const ok = !!selected && accepted.includes(selected);
    return { isCorrect: ok, pointsEarned: ok ? round2(points) : 0, keyMissing: false };
  }

  if (type === "multiple_choice") {
    const selected = toOriginalLetter(answerJson?.selected, shuffleMapForQuestion);
    const accepted = override?.mode === "set_correct"
      ? (override.correct_letters || []).map(norm).filter(Boolean)
      : (() => { const c = getCorrectLetter(content); return c ? [c] : []; })();
    if (accepted.length === 0) return { isCorrect: false, pointsEarned: 0, keyMissing: true };
    const ok = !!selected && accepted.includes(selected);
    return { isCorrect: ok, pointsEarned: ok ? round2(points) : 0, keyMissing: false };
  }

  return { isCorrect: false, pointsEarned: 0, keyMissing: true };
}
