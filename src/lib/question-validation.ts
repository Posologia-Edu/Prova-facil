// Validação de questões (decisão D8): o mesmo critério vale ao salvar, ao gerar por IA, ao importar e ao publicar a prova.
// A leitura das alternativas aceita os formatos que existem no banco: options{a:..} (o do banco de questões),
// options[] e alternatives[{letter,text,correct}] (o de provas antigas).

export type IssueSeverity = "error" | "warning";

export interface QuestionIssue {
  code: string;
  severity: IssueSeverity;
  message: string;
}

export interface McAlternative {
  letter: string;
  text: string;
  correct: boolean;
}

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

export function questionStatement(cj: any): string {
  return str(cj?.question_text) || str(cj?.statement) || str(cj?.title);
}

export function mcAlternatives(cj: any): McAlternative[] {
  if (!cj) return [];
  if (Array.isArray(cj.alternatives)) {
    return cj.alternatives.map((a: any, i: number) => ({
      letter: String(a?.letter ?? String.fromCharCode(97 + i)).toLowerCase(),
      text: str(a?.text),
      correct: !!a?.correct,
    }));
  }
  const opts = cj.options;
  if (Array.isArray(opts)) {
    return opts.map((o: any, i: number) => ({
      letter: String.fromCharCode(97 + i),
      text: typeof o === "string" ? o.trim() : str(o?.text),
      correct: typeof o === "object" && !!o?.isCorrect,
    }));
  }
  if (opts && typeof opts === "object") {
    return Object.entries(opts)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => ({
        letter: k.toLowerCase(),
        text: typeof v === "string" ? v.trim() : str((v as any)?.text),
        correct: false,
      }));
  }
  return [];
}

/** Letra correta (minúscula) de uma questão de múltipla escolha, ou null. */
export function mcCorrectLetter(cj: any): string | null {
  const alts = mcAlternatives(cj);
  const flagged = alts.filter((a) => a.correct);
  if (flagged.length === 1) return flagged[0].letter;
  if (flagged.length > 1) return null;
  const ca = cj?.correct_answer;
  if (ca != null && String(ca).trim() !== "") return String(ca).trim().toLowerCase();
  return null;
}

/** Verdadeiro/Falso: aceita "true"/"false", "v"/"f", "verdadeiro"/"falso" e o formato antigo a/b (a = Verdadeiro). */
export function tfAnswer(v: unknown): "true" | "false" | null {
  const s = String(v ?? "").trim().toLowerCase();
  if (["true", "v", "verdadeiro", "a"].includes(s)) return "true";
  if (["false", "f", "falso", "b"].includes(s)) return "false";
  return null;
}

const issue = (code: string, severity: IssueSeverity, message: string): QuestionIssue => ({ code, severity, message });

export function validateQuestion(type: string, cj: any): QuestionIssue[] {
  const out: QuestionIssue[] = [];
  const statement = questionStatement(cj);
  if (!statement) out.push(issue("no_statement", "error", "A questão está sem enunciado."));
  else if (statement.length < 15 && type !== "case_stem") out.push(issue("short_statement", "warning", "O enunciado está muito curto."));

  if (type === "multiple_choice") {
    const alts = mcAlternatives(cj);
    const filled = alts.filter((a) => a.text);
    if (alts.length === 0 || filled.length < 2) {
      out.push(issue("few_options", "error", "A múltipla escolha precisa de pelo menos duas alternativas preenchidas."));
    } else {
      if (filled.length !== alts.length) out.push(issue("empty_option", "error", "Há alternativa vazia."));
      const seen = new Set<string>();
      for (const a of filled) {
        const key = a.text.toLowerCase().replace(/\s+/g, " ");
        if (seen.has(key)) {
          out.push(issue("duplicate_option", "error", "Há alternativas repetidas."));
          break;
        }
        seen.add(key);
      }
      const flagged = alts.filter((a) => a.correct).length;
      if (flagged > 1) out.push(issue("many_correct", "error", "Mais de uma alternativa está marcada como correta."));
      const correct = mcCorrectLetter(cj);
      if (!correct) out.push(issue("no_key", "error", "A questão está sem gabarito."));
      else if (!filled.some((a) => a.letter === correct)) out.push(issue("bad_key", "error", "O gabarito aponta para uma alternativa que não existe ou está vazia."));
      if (/(todas|nenhuma) as anteriores|todas as alternativas/i.test(filled.map((a) => a.text).join("\n"))) {
        out.push(issue("all_none_above", "warning", "Evite \"todas as anteriores\" e \"nenhuma das anteriores\"."));
      }
    }
  } else if (type === "true_false") {
    if (!tfAnswer(cj?.correct_answer)) out.push(issue("no_key", "error", "A questão de verdadeiro ou falso está sem gabarito."));
  } else if (type === "matching") {
    const a: unknown[] = Array.isArray(cj?.column_a) ? cj.column_a : [];
    const b: unknown[] = Array.isArray(cj?.column_b) ? cj.column_b : [];
    if (a.length < 2 || b.length < a.length) {
      out.push(issue("bad_columns", "error", "A associação precisa de pelo menos dois itens e a coluna B não pode ter menos itens que a coluna A."));
    } else {
      if (a.some((x) => !str(x)) || b.some((x) => !str(x))) out.push(issue("empty_item", "error", "Há item vazio nas colunas."));
      const bKeys = b.map((x) => str(x).toLowerCase());
      if (new Set(bKeys).size !== bKeys.length) out.push(issue("duplicate_item", "error", "Há itens repetidos na coluna B."));
      const m = cj?.correct_matches;
      if (!m || typeof m !== "object") {
        out.push(issue("no_key", "error", "A associação está sem gabarito."));
      } else {
        const targets: number[] = [];
        let ok = true;
        for (let i = 0; i < a.length; i++) {
          const t = (m as any)[String(i)] ?? (m as any)[i];
          const n = Number(t);
          if (t == null || t === "" || !Number.isInteger(n) || n < 0 || n >= b.length) ok = false;
          else targets.push(n);
        }
        if (!ok) out.push(issue("bad_key", "error", "O gabarito da associação não cobre todos os itens da coluna A."));
        else if (new Set(targets).size !== targets.length) out.push(issue("bad_key", "error", "O gabarito liga dois itens da coluna A ao mesmo item da coluna B."));
      }
    }
  } else if (type === "open_ended") {
    if (!str(cj?.expected_answer) && !str(cj?.answer_key) && !str(cj?.grading_criteria)) {
      out.push(issue("no_reference", "error", "A dissertativa precisa de resposta esperada ou critérios de correção (a IA e o professor corrigem por eles)."));
    }
  }
  return out;
}

export const hasErrors = (issues: QuestionIssue[]) => issues.some((i) => i.severity === "error");

export interface ExamQuestionForCheck {
  title: string;
  type: string;
  points: number;
  content_json: any;
  /** "draft" = ainda não revisada pelo professor (questão gerada por IA); só "approved" (ou ausente) pode ser publicada. */
  reviewStatus?: string;
}

export interface ExamCheckResult {
  /** Problemas por questão (número na prova, começando em 1). */
  perQuestion: { number: number; title: string; issues: QuestionIssue[] }[];
  totalPoints: number;
  answerableCount: number;
  totalMismatch: boolean;
  errors: string[];
  warnings: string[];
}

/** Confere a prova inteira antes de publicar: questões válidas, pontos positivos e total igual ao alvo (se houver). */
export function checkExamForPublish(questions: ExamQuestionForCheck[], targetTotal: number | null): ExamCheckResult {
  const perQuestion: ExamCheckResult["perQuestion"] = [];
  let totalPoints = 0;
  let answerableCount = 0;
  const errors: string[] = [];
  const warnings: string[] = [];

  questions.forEach((q, idx) => {
    const issues = validateQuestion(q.type, q.content_json);
    if (q.reviewStatus === "draft") {
      issues.push(issue("draft", "error", "Esta questão ainda é um rascunho: revise e aprove no banco de questões."));
    }
    if (q.type !== "case_stem") {
      answerableCount++;
      totalPoints += Number(q.points) || 0;
      if (!(Number(q.points) > 0)) issues.push(issue("no_points", "error", "A questão está com 0 ponto: ela não contaria na nota."));
    }
    if (issues.length > 0) perQuestion.push({ number: idx + 1, title: q.title, issues });
  });

  if (questions.length === 0) errors.push("A prova não tem questões.");
  else if (answerableCount === 0) errors.push("A prova só tem enunciados-base, sem nenhuma questão para responder.");

  for (const pq of perQuestion) {
    for (const i of pq.issues) {
      const line = `Questão ${pq.number}: ${i.message}`;
      if (i.severity === "error") errors.push(line);
      else warnings.push(line);
    }
  }

  const rounded = Math.round(totalPoints * 100) / 100;
  const totalMismatch = targetTotal != null && Math.abs(rounded - targetTotal) > 0.01;
  if (totalMismatch) {
    errors.push(`A soma dos pontos é ${rounded.toString().replace(".", ",")}, mas o total da prova é ${String(targetTotal).replace(".", ",")}. Use "Distribuir pesos" ou ajuste os pontos.`);
  }

  return { perQuestion, totalPoints: rounded, answerableCount, totalMismatch, errors, warnings };
}

/** Distribui `total` em partes iguais entre n questões, em centésimos, sem perder o resto (a última recebe a diferença). */
export function splitPoints(total: number, n: number): number[] {
  if (n <= 0) return [];
  const cents = Math.round(total * 100);
  const base = Math.floor(cents / n);
  const out = Array.from({ length: n }, () => base / 100);
  const rest = cents - base * n;
  for (let i = 0; i < rest; i++) out[n - 1 - i] = Math.round((out[n - 1 - i] + 0.01) * 100) / 100;
  return out;
}
