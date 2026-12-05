// Gerador de questões (lote 3, D10). Duas fases, cada uma numa chamada da tela (cada chamada precisa caber no limite da função):
//  - generate: a IA escreve os itens seguindo o guia (NBME + Haladyna); o CÓDIGO monta alternativas, distribui as letras da correta,
//    embaralha a associação, sorteia V/F e normaliza a rubrica; detecta duplicata contra o banco do professor.
//  - audit: uma IA que NÃO vê o gabarito resolve cada questão; outra confere as falhas técnicas; o código confere as suas próprias regras;
//    o que reprova é reescrito uma vez e reconferido. Nada é aprovado aqui: as questões voltam para o professor revisar.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { callAiWithFallback } from "../_shared/ai-caller.ts";
import {
  BLOOM_GUIDE, DIFFICULTY_GUIDE, FLAW_CODES, GUIDE_COMMON, GUIDE_MATCHING, GUIDE_MC, GUIDE_OPEN, GUIDE_TF,
  balancedPositions, balancedTruth, buildMatching, buildMcOptions, contentTokens, jaccard, lintMc,
  mulberry32, normalizeRubric, rubricToText,
  type Bloom, type Flaw, type QType, type RubricCriterion,
} from "../_shared/item-writing.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const BLOOMS: Bloom[] = ["remembering", "understanding", "applying", "analyzing", "evaluating", "creating"];
const TYPES: QType[] = ["multiple_choice", "true_false", "open_ended", "matching"];
const LANG: Record<string, string> = { pt: "português do Brasil", en: "inglês", es: "espanhol" };
const MAX_COUNT = 8;
const DUP_THRESHOLD = 0.6;

/** Falhas que justificam reescrever o item (as demais só viram aviso para o professor). */
const SERIOUS = new Set([
  "key_disagree", "ambiguous_key", "two_correct", "no_correct", "factual_error", "longest_correct", "absolute_term", "word_repeat",
  "none_all_above", "negative_stem", "open_lead_in", "numeric_order", "uneven_length", "few_options", "vague_frequency",
  "grammatical_cue", "convergence", "paired_options", "not_homogeneous", "implausible_distractor", "options_needed_to_answer", "trick_question",
]);

interface Draft {
  question_text: string;
  type: QType;
  difficulty: string;
  bloom_level: Bloom;
  tags: string[];
  options?: Record<string, string>;
  correct_answer?: string;
  explanation?: string;
  distractor_notes?: Record<string, string>;
  expected_answer?: string;
  grading_criteria?: string;
  rubric?: RubricCriterion[];
  column_a?: string[];
  column_b?: string[];
  correct_matches?: Record<string, number>;
  duplicate_of?: { id?: string; text: string } | null;
  audit?: { key_check: "agree" | "disagree" | "na"; flaws: Flaw[]; repaired: boolean; needs_review: boolean };
}

// ─── Chamada de IA com ferramenta ─────────────────────────────────────────

interface ToolSpec {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

const str = (v: unknown) => (typeof v === "string" ? v : "");

async function callTool(opts: {
  system: string;
  user: string;
  tool: ToolSpec;
  userId: string;
  promptType: string;
}): Promise<{ args: any; provider: string }> {
  const { response, provider } = await callAiWithFallback({
    // "pro": raciocínio e julgamento (Claude Sonnet / Gemini Pro), não o modelo leve
    model: "google/gemini-2.5-pro",
    messages: [
      { role: "system", content: opts.system },
      { role: "user", content: opts.user },
    ],
    tools: [{ type: "function", function: { name: opts.tool.name, description: opts.tool.description, parameters: opts.tool.parameters } }],
    tool_choice: { type: "function", function: { name: opts.tool.name } },
    validate: (data: any) => {
      try {
        const raw = data?.choices?.[0]?.message?.tool_calls?.[0]?.function?.arguments;
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed?.items) && parsed.items.length > 0 ? null : "sem_itens";
      } catch {
        return "json_invalido";
      }
    },
  }, { userId: opts.userId, promptType: opts.promptType });

  if (!response.ok) {
    const text = await response.text();
    console.error("AI error:", response.status, text.slice(0, 300));
    if (response.status === 429) throw new HttpError(429, "Limite de uso da IA atingido. Tente novamente em instantes.");
    if (response.status === 402) throw new HttpError(402, "Créditos de IA esgotados.");
    throw new HttpError(500, "Falha ao gerar questões. Tente novamente.");
  }
  const data = await response.json();
  const raw = data?.choices?.[0]?.message?.tool_calls?.[0]?.function?.arguments;
  if (!raw) throw new HttpError(500, "A IA não devolveu as questões no formato esperado. Tente novamente.");
  try {
    return { args: JSON.parse(raw), provider };
  } catch {
    throw new HttpError(500, "A IA devolveu um formato inválido. Tente novamente.");
  }
}

// ─── Esquemas das ferramentas ─────────────────────────────────────────────

const S = { type: "string" } as const;
const tagsSchema = { type: "array", items: S, description: "1 a 3 etiquetas de tópico, curtas" };
const rubricSchema = {
  type: "array",
  description: "3 a 5 critérios; os pesos (porcentagem) somam 100",
  items: {
    type: "object",
    properties: { criterion: S, weight: { type: "number" }, descriptor: S },
    required: ["criterion", "weight", "descriptor"],
  },
};

function itemSchema(type: QType, optionsCount: number, withIndex: boolean): Record<string, unknown> {
  const idx = withIndex ? { index: { type: "integer", description: "índice do item que está sendo reescrito" } } : {};
  const req = withIndex ? ["index"] : [];
  if (type === "multiple_choice") {
    return {
      type: "object",
      properties: {
        ...idx,
        stem: { ...S, description: "Enunciado completo: caso (se houver) e, na última frase, a pergunta fechada" },
        correct_option: { ...S, description: "Texto da alternativa correta (sem letra)" },
        distractors: {
          type: "array",
          description: `Exatamente ${optionsCount - 1} distratores plausíveis`,
          items: { type: "object", properties: { text: S, error_note: { ...S, description: "erro típico do aluno que este distrator representa" } }, required: ["text", "error_note"] },
        },
        explanation: { ...S, description: "Por que a correta é a melhor resposta (2 a 4 frases)" },
        tags: tagsSchema,
      },
      required: [...req, "stem", "correct_option", "distractors", "explanation", "tags"],
    };
  }
  if (type === "true_false") {
    return {
      type: "object",
      properties: {
        ...idx,
        true_statement: { ...S, description: "Afirmação absolutamente verdadeira" },
        false_statement: { ...S, description: "A mesma afirmação com UMA alteração crítica que a torna inequivocamente falsa" },
        explanation: S,
        tags: tagsSchema,
      },
      required: [...req, "true_statement", "false_statement", "explanation", "tags"],
    };
  }
  if (type === "matching") {
    return {
      type: "object",
      properties: {
        ...idx,
        question_text: { ...S, description: "Enunciado que diz o critério da associação" },
        pairs: {
          type: "array",
          description: "4 a 6 pares premissa -> resposta",
          items: { type: "object", properties: { premise: S, response: S }, required: ["premise", "response"] },
        },
        extra_responses: { type: "array", items: S, description: "1 a 2 respostas plausíveis sem premissa correspondente" },
        explanation: S,
        tags: tagsSchema,
      },
      required: [...req, "question_text", "pairs", "extra_responses", "tags"],
    };
  }
  return {
    type: "object",
    properties: {
      ...idx,
      question_text: S,
      expected_answer: { ...S, description: "Resposta modelo, 3 a 6 frases" },
      rubric: rubricSchema,
      tags: tagsSchema,
    },
    required: [...req, "question_text", "expected_answer", "rubric", "tags"],
  };
}

const toolFor = (name: string, description: string, item: Record<string, unknown>): ToolSpec => ({
  name,
  description,
  parameters: { type: "object", properties: { items: { type: "array", items: item } }, required: ["items"] },
});

// ─── Construção dos rascunhos a partir do que a IA devolveu ───────────────

const cleanTags = (t: unknown): string[] => (Array.isArray(t) ? t.map((x) => String(x).trim()).filter(Boolean).slice(0, 3) : []);

function typeGuide(type: QType): string {
  return type === "multiple_choice" ? GUIDE_MC : type === "true_false" ? GUIDE_TF : type === "matching" ? GUIDE_MATCHING : GUIDE_OPEN;
}

interface BuildCtx {
  type: QType;
  difficulty: string;
  bloom: Bloom;
  optionsCount: number;
  vignette: boolean;
  rng: () => number;
}

/** Monta um rascunho a partir do item bruto. `correctPos` / `wantTrue` preservam a distribuição já decidida. */
function buildDraft(raw: any, ctx: BuildCtx, slot: { correctPos?: number; wantTrue?: boolean }): Draft | null {
  const base = { type: ctx.type, difficulty: ctx.difficulty, bloom_level: ctx.bloom, tags: cleanTags(raw?.tags) };

  if (ctx.type === "multiple_choice") {
    const stem = str(raw?.stem).trim();
    if (!stem || !str(raw?.correct_option).trim()) return null;
    const built = buildMcOptions(
      { stem, correct_option: raw.correct_option, distractors: Array.isArray(raw.distractors) ? raw.distractors : [], explanation: raw.explanation },
      ctx.optionsCount,
      slot.correctPos ?? 0,
      ctx.rng,
    );
    return {
      ...base,
      question_text: stem,
      options: built.options,
      correct_answer: built.correct_answer,
      explanation: str(raw.explanation).trim() || undefined,
      distractor_notes: Object.keys(built.distractor_notes).length ? built.distractor_notes : undefined,
    };
  }

  if (ctx.type === "true_false") {
    const t = str(raw?.true_statement).trim();
    const f = str(raw?.false_statement).trim();
    if (!t || !f) return null;
    const wantTrue = slot.wantTrue ?? true;
    return {
      ...base,
      question_text: wantTrue ? t : f,
      options: { a: "Verdadeiro", b: "Falso" },
      correct_answer: wantTrue ? "true" : "false",
      explanation: str(raw.explanation).trim() || undefined,
    };
  }

  if (ctx.type === "matching") {
    const m = buildMatching({ pairs: Array.isArray(raw?.pairs) ? raw.pairs : [], extra_responses: raw?.extra_responses }, ctx.rng);
    if (m.column_a.length < 2) return null;
    return {
      ...base,
      question_text: str(raw?.question_text).trim() || "Associe cada item da coluna A ao correspondente da coluna B.",
      column_a: m.column_a,
      column_b: m.column_b,
      correct_matches: m.correct_matches,
      explanation: str(raw.explanation).trim() || undefined,
    };
  }

  const rubric = normalizeRubric(Array.isArray(raw?.rubric) ? raw.rubric : []);
  const question = str(raw?.question_text).trim();
  const expected = str(raw?.expected_answer).trim();
  if (!question || !expected) return null;
  return {
    ...base,
    question_text: question,
    expected_answer: expected,
    rubric: rubric.length ? rubric : undefined,
    grading_criteria: rubric.length ? rubricToText(rubric) : undefined,
  };
}

/** Falhas de código de um rascunho. */
function lintDraft(d: Draft, vignette?: boolean): Flaw[] {
  if (d.type === "multiple_choice" && d.options && d.correct_answer) {
    return lintMc({ stem: d.question_text, options: d.options, correct: d.correct_answer, vignette });
  }
  return [];
}

// ─── Duplicatas ───────────────────────────────────────────────────────────

async function markDuplicates(drafts: Draft[], userClient: any) {
  const bank: { id: string; text: string; tokens: Set<string> }[] = [];
  try {
    const { data } = await userClient
      .from("question_bank")
      .select("id, content_json")
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(1000);
    for (const r of data || []) {
      const text = str((r.content_json as any)?.question_text);
      if (text) bank.push({ id: r.id, text, tokens: contentTokens(text) });
    }
  } catch (e) {
    console.warn("Não foi possível comparar com o banco:", e);
  }

  drafts.forEach((d, i) => {
    const tokens = contentTokens(d.question_text);
    let best: { id?: string; text: string; score: number } | null = null;
    for (const b of bank) {
      const s = jaccard(tokens, b.tokens);
      if (s >= DUP_THRESHOLD && (!best || s > best.score)) best = { id: b.id, text: b.text, score: s };
    }
    if (!best) {
      for (let j = 0; j < i; j++) {
        const s = jaccard(tokens, contentTokens(drafts[j].question_text));
        if (s >= DUP_THRESHOLD && (!best || s > best.score)) best = { text: drafts[j].question_text, score: s };
      }
    }
    d.duplicate_of = best ? { id: best.id, text: best.text.slice(0, 200) } : null;
  });
}

// ─── Fase 1: gerar ────────────────────────────────────────────────────────

async function phaseGenerate(body: any, userId: string, userClient: any) {
  const topic = str(body.topic).trim();
  const questionType = body.questionType as QType;
  if (!topic || !TYPES.includes(questionType)) throw new HttpError(400, "Informe o tópico e o tipo de questão.");
  const difficulty = ["easy", "medium", "hard"].includes(body.difficulty) ? body.difficulty : "medium";
  const bloom: Bloom = BLOOMS.includes(body.bloom) ? body.bloom : "applying";
  const count = Math.min(Math.max(parseInt(body.count) || 3, 1), MAX_COUNT);
  const optionsCount = [3, 4, 5].includes(Number(body.optionsCount)) ? Number(body.optionsCount) : 4;
  const vignette = questionType === "multiple_choice" ? body.vignette !== false : false;
  const target = LANG[body.language] || LANG.pt;
  const context = str(body.context).trim().slice(0, 12000);

  const system = `${GUIDE_COMMON}\n\n${typeGuide(questionType)}\n\nIdioma de TODO o texto produzido: ${target}.\nResponda SOMENTE pela ferramenta.`;

  const vignetteRule = questionType === "multiple_choice"
    ? vignette
      ? "Use caso clínico (vinheta) no enunciado, com a pergunta fechada na última frase."
      : "Pode ser enunciado direto, mas com pergunta fechada e respondível cobrindo as alternativas."
    : "";

  const user = `Escreva ${count} ${count === 1 ? "item" : "itens"} sobre o tópico: "${topic}".
Dificuldade: ${DIFFICULTY_GUIDE[difficulty]}
Nível cognitivo: ${BLOOM_GUIDE[bloom]}
${vignetteRule}
${questionType === "multiple_choice" ? `Cada item tem 1 alternativa correta e ${optionsCount - 1} distratores.` : ""}
Varie o subtópico e o cenário entre os itens: nenhum item repete o conceito de outro.
${context ? `\nMATERIAL DE APOIO DO PROFESSOR (base dos itens):\n${context}` : ""}`;

  const tool = toolFor("write_items", "Devolve os itens escritos.", itemSchema(questionType, optionsCount, false));
  const { args, provider } = await callTool({ system, user, tool, userId, promptType: "generate_questions" });

  const rng = mulberry32(crypto.getRandomValues(new Uint32Array(1))[0]);
  const rawItems: any[] = (args.items || []).slice(0, count);
  const positions = balancedPositions(rawItems.length, questionType === "multiple_choice" ? optionsCount : 2, rng);
  const truths = balancedTruth(rawItems.length, rng);
  const ctx: BuildCtx = { type: questionType, difficulty, bloom, optionsCount, vignette, rng };

  const drafts: Draft[] = [];
  rawItems.forEach((raw, i) => {
    const d = buildDraft(raw, ctx, { correctPos: positions[i], wantTrue: truths[i] });
    if (d) drafts.push(d);
  });
  if (drafts.length === 0) throw new HttpError(500, "A IA não conseguiu montar questões válidas. Tente novamente.");

  for (const d of drafts) {
    const flaws = lintDraft(d, vignette);
    d.audit = { key_check: "na", flaws, repaired: false, needs_review: flaws.length > 0 };
  }
  await markDuplicates(drafts, userClient);

  return { questions: drafts, metadata: { provider, topic, count: drafts.length, vignette, optionsCount } };
}

// ─── Fase 2: auditar e consertar ──────────────────────────────────────────

function cleanDraftFromClient(d: any): Draft | null {
  const type = d?.type as QType;
  if (!TYPES.includes(type) || !str(d?.question_text).trim()) return null;
  const draft: Draft = {
    question_text: str(d.question_text).trim(),
    type,
    difficulty: str(d.difficulty) || "medium",
    bloom_level: BLOOMS.includes(d.bloom_level) ? d.bloom_level : "applying",
    tags: cleanTags(d.tags),
    explanation: str(d.explanation).trim() || undefined,
    duplicate_of: d.duplicate_of || null,
  };
  if (d.options && typeof d.options === "object") {
    draft.options = Object.fromEntries(Object.entries(d.options).map(([k, v]) => [String(k).toLowerCase(), str(v)]));
  }
  if (d.correct_answer != null) draft.correct_answer = String(d.correct_answer).toLowerCase();
  if (d.distractor_notes && typeof d.distractor_notes === "object") draft.distractor_notes = d.distractor_notes;
  if (d.expected_answer) draft.expected_answer = str(d.expected_answer);
  if (d.grading_criteria) draft.grading_criteria = str(d.grading_criteria);
  if (Array.isArray(d.rubric)) draft.rubric = normalizeRubric(d.rubric);
  if (Array.isArray(d.column_a)) draft.column_a = d.column_a.map(str);
  if (Array.isArray(d.column_b)) draft.column_b = d.column_b.map(str);
  if (d.correct_matches && typeof d.correct_matches === "object") draft.correct_matches = d.correct_matches;
  return draft;
}

const letterOf = (d: Draft) => String(d.correct_answer || "").toLowerCase();

/** Texto do item SEM gabarito, para a IA que resolve. */
function itemForSolver(d: Draft, i: number): string {
  if (d.type === "true_false") return `ITEM ${i}\nAfirmação: ${d.question_text}\n(responda "true" ou "false")`;
  const opts = Object.entries(d.options || {}).map(([k, v]) => `${k}) ${v}`).join("\n");
  return `ITEM ${i}\n${d.question_text}\n${opts}`;
}

/** Texto do item COM gabarito, para a IA que critica. */
function itemForCritic(d: Draft, i: number, lint: Flaw[]): string {
  const lines: string[] = [`ITEM ${i} (${d.type})`, `Enunciado: ${d.question_text}`];
  if (d.type === "multiple_choice") {
    lines.push(...Object.entries(d.options || {}).map(([k, v]) => `${k}) ${v}${k === letterOf(d) ? "   <- GABARITO" : ""}`));
    if (d.distractor_notes) lines.push("Erro típico de cada distrator: " + JSON.stringify(d.distractor_notes));
  } else if (d.type === "true_false") {
    lines.push(`Gabarito: ${d.correct_answer}`);
  } else if (d.type === "matching") {
    lines.push("Coluna A: " + JSON.stringify(d.column_a), "Coluna B: " + JSON.stringify(d.column_b), "Gabarito (índice A -> índice B): " + JSON.stringify(d.correct_matches));
  } else {
    lines.push(`Resposta esperada: ${d.expected_answer}`, `Rubrica: ${d.grading_criteria || "(sem rubrica)"}`);
  }
  if (d.explanation) lines.push(`Comentário: ${d.explanation}`);
  if (lint.length) lines.push("Falhas já detectadas por código: " + lint.map((f) => f.code).join(", "));
  return lines.join("\n");
}

const solveTool = toolFor("solve_items", "Resposta de cada item, resolvido de forma independente.", {
  type: "object",
  properties: {
    index: { type: "integer" },
    answer: { ...S, description: 'Letra escolhida (a, b, c...) ou "true"/"false"' },
    confidence: { ...S, description: "high, medium ou low" },
    note: { ...S, description: "uma frase com o raciocínio" },
  },
  required: ["index", "answer", "confidence", "note"],
});

const critiqueTool = toolFor("critique_items", "Falhas técnicas de cada item.", {
  type: "object",
  properties: {
    index: { type: "integer" },
    verdict: { ...S, description: "ok ou rewrite" },
    flaws: {
      type: "array",
      items: { type: "object", properties: { code: { ...S, description: `um destes: ${FLAW_CODES.join(", ")}` }, note: S }, required: ["code", "note"] },
    },
  },
  required: ["index", "verdict", "flaws"],
});

async function solveItems(items: { d: Draft; i: number }[], language: string, userId: string): Promise<Map<number, { answer: string; note: string }>> {
  const out = new Map<number, { answer: string; note: string }>();
  const solvable = items.filter(({ d }) => d.type === "multiple_choice" || d.type === "true_false");
  if (solvable.length === 0) return out;
  const system = `Você é um profissional de saúde resolvendo questões de prova. Resolva cada item sozinho, como um aluno muito bem preparado, escolhendo a MELHOR resposta. Não presuma que o item esteja correto: se achar que duas alternativas servem, ou nenhuma, escolha a melhor e diga isso em "note" e com confidence "low". Idioma das notas: ${LANG[language] || LANG.pt}. Responda SOMENTE pela ferramenta.`;
  const user = solvable.map(({ d, i }) => itemForSolver(d, i)).join("\n\n");
  const { args } = await callTool({ system, user, tool: solveTool, userId, promptType: "audit_questions_solve" });
  for (const r of args.items || []) {
    out.set(Number(r.index), { answer: String(r.answer || "").trim().toLowerCase(), note: str(r.note) });
  }
  return out;
}

async function critiqueItems(items: { d: Draft; i: number; lint: Flaw[] }[], language: string, userId: string): Promise<Map<number, { verdict: string; flaws: Flaw[] }>> {
  const out = new Map<number, { verdict: string; flaws: Flaw[] }>();
  const system = `${GUIDE_COMMON}\n\nVocê agora é o REVISOR de itens. Confira cada item contra as regras do NBME e de Haladyna et al.: gabarito correto e único, distratores plausíveis e homogêneos, pistas de test-wiseness (alternativa correta mais longa ou específica, termos absolutos, palavra repetida do enunciado, concordância gramatical, convergência, pares de alternativas), dificuldade irrelevante (negativas, enunciado confuso, alternativas fora de ordem, frequência vaga), pergunta fechada e respondível sem ver as alternativas, nível cognitivo, erro factual. Seja rigoroso mas justo: só aponte falha real, com uma nota curta e específica. verdict "rewrite" se houver qualquer falha séria; "ok" se o item está bom. Idioma das notas: ${LANG[language] || LANG.pt}. Responda SOMENTE pela ferramenta.`;
  const user = items.map(({ d, i, lint }) => itemForCritic(d, i, lint)).join("\n\n");
  const { args } = await callTool({ system, user, tool: critiqueTool, userId, promptType: "audit_questions_critique" });
  for (const r of args.items || []) {
    const flaws: Flaw[] = (Array.isArray(r.flaws) ? r.flaws : [])
      .map((f: any) => ({ code: String(f?.code || "other"), note: str(f?.note) }))
      .filter((f: Flaw) => f.note);
    out.set(Number(r.index), { verdict: String(r.verdict || "ok").toLowerCase(), flaws });
  }
  return out;
}

async function phaseAudit(body: any, userId: string) {
  const language = str(body.language) || "pt";
  const incoming: any[] = Array.isArray(body.questions) ? body.questions.slice(0, MAX_COUNT) : [];
  const drafts = incoming.map(cleanDraftFromClient).filter((d): d is Draft => !!d);
  if (drafts.length === 0) throw new HttpError(400, "Nenhuma questão para auditar.");

  const vignette = body.vignette === true;
  const lints = drafts.map((d) => lintDraft(d, vignette));
  const indexed = drafts.map((d, i) => ({ d, i, lint: lints[i] }));

  let degraded = false;
  let provider = "";
  const [solved, critiqued] = await Promise.all([
    solveItems(indexed, language, userId).catch((e) => { console.error("solver falhou:", e?.message || e); degraded = true; return new Map<number, { answer: string; note: string }>(); }),
    critiqueItems(indexed, language, userId).catch((e) => { console.error("crítico falhou:", e?.message || e); degraded = true; return new Map<number, { verdict: string; flaws: Flaw[] }>(); }),
  ]);

  // junta código + crítico + solver
  const audits = drafts.map((d, i) => {
    const flaws: Flaw[] = [...lints[i]];
    const crit = critiqued.get(i);
    for (const f of crit?.flaws || []) if (!flaws.some((x) => x.code === f.code)) flaws.push(f);

    let key_check: "agree" | "disagree" | "na" = "na";
    const s = solved.get(i);
    if (s && (d.type === "multiple_choice" || d.type === "true_false")) {
      const key = d.type === "multiple_choice" ? letterOf(d) : String(d.correct_answer || "").toLowerCase();
      key_check = s.answer === key ? "agree" : "disagree";
      if (key_check === "disagree") {
        flaws.unshift({ code: "key_disagree", note: `Uma segunda IA, sem ver o gabarito, escolheu "${s.answer}" em vez de "${key}". ${s.note}`.trim() });
      }
    }
    const needsRepair = key_check === "disagree" || crit?.verdict === "rewrite" || flaws.some((f) => SERIOUS.has(f.code));
    return { flaws, key_check, needsRepair };
  });

  // reescreve uma vez o que reprovou
  const repairIdx = audits.map((a, i) => (a.needsRepair ? i : -1)).filter((i) => i >= 0);
  const repaired = new Set<number>();
  if (repairIdx.length > 0) {
    try {
      const byType = new Map<QType, number[]>();
      for (const i of repairIdx) byType.set(drafts[i].type, [...(byType.get(drafts[i].type) || []), i]);

      for (const [type, idxs] of byType) {
        const optionsCount = type === "multiple_choice" ? Math.max(3, Math.min(5, Object.keys(drafts[idxs[0]].options || {}).length || 4)) : 4;
        const system = `${GUIDE_COMMON}\n\n${typeGuide(type)}\n\nVocê agora REESCREVE itens que reprovaram na revisão. Faça a menor mudança necessária para corrigir os problemas apontados, mantendo o conceito avaliado, o nível cognitivo e a dificuldade. Se uma segunda IA discordou do gabarito, examine o item com cuidado: corrija o gabarito se estiver errado ou reescreva o enunciado/distratores para que só UMA alternativa seja defensável. Devolva cada item com o mesmo "index". Idioma: ${LANG[language] || LANG.pt}. Responda SOMENTE pela ferramenta.`;
        const user = idxs.map((i) => {
          const a = audits[i];
          return `${itemForCritic(drafts[i], i, [])}\nPROBLEMAS A CORRIGIR:\n${a.flaws.map((f) => `- [${f.code}] ${f.note}`).join("\n") || "- reprovado na revisão geral"}`;
        }).join("\n\n");
        const tool = toolFor("rewrite_items", "Itens reescritos.", itemSchema(type, optionsCount, true));
        const { args, provider: p } = await callTool({ system, user, tool, userId, promptType: "audit_questions_rewrite" });
        provider = p;

        const rng = mulberry32(crypto.getRandomValues(new Uint32Array(1))[0]);
        for (const raw of args.items || []) {
          const i = Number(raw.index);
          if (!idxs.includes(i)) continue;
          const old = drafts[i];
          const oldPos = type === "multiple_choice" ? Math.max(0, Object.keys(old.options || {}).indexOf(letterOf(old))) : 0;
          const ctx: BuildCtx = { type, difficulty: old.difficulty, bloom: old.bloom_level, optionsCount, vignette, rng };
          const rebuilt = buildDraft(raw, ctx, { correctPos: oldPos, wantTrue: old.correct_answer === "true" });
          if (!rebuilt) continue;
          drafts[i] = { ...rebuilt, tags: rebuilt.tags.length ? rebuilt.tags : old.tags, duplicate_of: old.duplicate_of };
          repaired.add(i);
        }
      }
    } catch (e: any) {
      console.error("reescrita falhou:", e?.message || e);
      degraded = true;
    }
  }

  // reconfere o que foi reescrito (código + novo solver só nos itens em que o gabarito estava em dúvida)
  const finalFlaws = drafts.map((d, i) => (repaired.has(i) ? lintDraft(d, vignette) : audits[i].flaws));
  const finalKey = audits.map((a) => a.key_check);
  const recheck = [...repaired].filter((i) => audits[i].key_check === "disagree" && (drafts[i].type === "multiple_choice" || drafts[i].type === "true_false"));
  if (recheck.length > 0) {
    try {
      const again = await solveItems(recheck.map((i) => ({ d: drafts[i], i })), language, userId);
      for (const i of recheck) {
        const s = again.get(i);
        if (!s) continue;
        const key = drafts[i].type === "multiple_choice" ? letterOf(drafts[i]) : String(drafts[i].correct_answer || "").toLowerCase();
        finalKey[i] = s.answer === key ? "agree" : "disagree";
        if (finalKey[i] === "disagree") finalFlaws[i] = [{ code: "key_disagree", note: `Depois de reescrita, a segunda IA ainda escolheu "${s.answer}" em vez de "${key}". ${s.note}`.trim() }, ...finalFlaws[i]];
      }
    } catch (e: any) {
      console.error("segunda resolução falhou:", e?.message || e);
      degraded = true;
      for (const i of recheck) finalKey[i] = "disagree";
    }
  } else {
    // itens reescritos sem divergência de gabarito: a conferência anterior vale para o gabarito original, que não mudou de letra
  }

  const result = drafts.map((d, i) => {
    const flaws = finalFlaws[i];
    const needs_review = finalKey[i] === "disagree" || flaws.some((f) => SERIOUS.has(f.code)) || (audits[i].needsRepair && !repaired.has(i));
    return { ...d, audit: { key_check: finalKey[i], flaws, repaired: repaired.has(i), needs_review } };
  });

  return { questions: result, metadata: { provider, count: result.length, audit_degraded: degraded } };
}

// ─── Entrada ──────────────────────────────────────────────────────────────

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) return json({ error: "Unauthorized" }, 401);

    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: authHeader } },
    });
    const token = authHeader.replace("Bearer ", "");
    const { data: claimsData, error: claimsError } = await supabase.auth.getClaims(token);
    if (claimsError || !claimsData?.claims) return json({ error: "Unauthorized" }, 401);
    const userId = claimsData.claims.sub as string;

    const body = await req.json();
    const phase = body.phase === "audit" ? "audit" : "generate";

    const result = phase === "audit" ? await phaseAudit(body, userId) : await phaseGenerate(body, userId, supabase);
    return json(result);
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    console.error("generate-questions error:", e);
    return json({ error: e instanceof Error ? e.message : "Unknown error" }, 500);
  }
});
