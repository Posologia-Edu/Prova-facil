// Motor de questões (lote 3, D10): guia de redação de itens + funções puras que montam e conferem as questões em código.
//
// Fontes do guia:
//  - NBME, "Constructing Written Test Questions for the Basic and Clinical Sciences" (Paniagua & Swanson, ed. 2016):
//    regras 1 a 5 do item de melhor resposta única, estrutura da vinheta, "cover-the-options", falhas técnicas
//    (dificuldade irrelevante e pistas de test-wiseness) e a recomendação de evitar verdadeiro/falso de seleção múltipla.
//  - Haladyna, Downing & Rodriguez (2002), "A review of multiple-choice item-writing guidelines for classroom assessment":
//    31 diretrizes validadas (conteúdo, formato, redação do enunciado e das alternativas).
//  - Rodriguez (2005), meta-análise: três alternativas bem feitas funcionam tão bem quanto quatro ou cinco.
// Nada aqui fala com o banco nem com a IA.

export type Bloom = "remembering" | "understanding" | "applying" | "analyzing" | "evaluating" | "creating";
export type QType = "multiple_choice" | "true_false" | "open_ended" | "matching";

export interface Flaw {
  code: string;
  note: string;
}

// ─── Aleatoriedade e utilidades ───────────────────────────────────────────

export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle<T>(arr: T[], rng: () => number): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Posição da alternativa correta de cada item do lote, repartida por igual entre 0..k-1 (a IA não escolhe a letra). */
export function balancedPositions(n: number, k: number, rng: () => number): number[] {
  const base = Array.from({ length: n }, (_, i) => i % k);
  return shuffle(base, rng);
}

const LETTERS = ["a", "b", "c", "d", "e", "f"];

const stripAccents = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "");

// ─── Montagem das questões a partir do que a IA devolve ───────────────────

export interface McRaw {
  stem: string;
  correct_option: string;
  distractors: { text: string; error_note?: string }[];
  explanation?: string;
  tags?: string[];
}

export interface BuiltMc {
  options: Record<string, string>;
  correct_answer: string;
  distractor_notes: Record<string, string>;
}

const isNumericOption = (t: string) => /^\s*[-+]?\d/.test(t);
const numericValue = (t: string) => {
  const m = t.replace(",", ".").match(/[-+]?\d+(\.\d+)?/);
  return m ? parseFloat(m[0]) : 0;
};

/**
 * Monta as alternativas: a correta vai para a posição sorteada pelo código; opções numéricas ficam em ordem crescente
 * (NBME: "Options are not in a logical order" é falha de dificuldade irrelevante) e, nesse caso, a posição é a da ordem.
 */
export function buildMcOptions(raw: McRaw, optionsCount: number, correctPos: number, rng: () => number): BuiltMc {
  const correctText = String(raw.correct_option || "").trim();
  const distractors = (raw.distractors || [])
    .map((d) => ({ text: String(d?.text || "").trim(), note: String(d?.error_note || "").trim() }))
    .filter((d) => d.text)
    .slice(0, Math.max(1, optionsCount - 1));

  type Entry = { text: string; correct: boolean; note: string };
  const all: Entry[] = [
    { text: correctText, correct: true, note: "" },
    ...distractors.map((d) => ({ text: d.text, correct: false, note: d.note })),
  ];

  let ordered: Entry[];
  if (all.every((e) => isNumericOption(e.text))) {
    ordered = [...all].sort((x, y) => numericValue(x.text) - numericValue(y.text));
  } else {
    const others = shuffle(all.filter((e) => !e.correct), rng);
    const pos = Math.min(Math.max(0, correctPos), others.length);
    ordered = [...others.slice(0, pos), all[0], ...others.slice(pos)];
  }

  const options: Record<string, string> = {};
  const notes: Record<string, string> = {};
  let correct = "a";
  ordered.forEach((e, i) => {
    const letter = LETTERS[i];
    options[letter] = e.text;
    if (e.correct) correct = letter;
    else if (e.note) notes[letter] = e.note;
  });
  return { options, correct_answer: correct, distractor_notes: notes };
}

/** V/F: a IA escreve a afirmação verdadeira e a versão falsa dela; o código decide qual cai neste item (metade e metade). */
export function balancedTruth(n: number, rng: () => number): boolean[] {
  const base = Array.from({ length: n }, (_, i) => i % 2 === 0);
  return shuffle(base, rng);
}

export interface MatchingRaw {
  pairs: { premise: string; response: string }[];
  extra_responses?: string[];
}

/** Associação: coluna B embaralhada (e sem repetir a ordem da A), com até 2 respostas extras para impedir eliminação. */
export function buildMatching(raw: MatchingRaw, rng: () => number) {
  const pairs = (raw.pairs || [])
    .map((p) => ({ premise: String(p?.premise || "").trim(), response: String(p?.response || "").trim() }))
    .filter((p) => p.premise && p.response);
  const extras = (raw.extra_responses || []).map((x) => String(x || "").trim()).filter(Boolean).slice(0, 2);
  const responses = [...pairs.map((p) => p.response), ...extras];
  let order = responses.map((_, i) => i);
  for (let tries = 0; tries < 8; tries++) {
    order = shuffle(responses.map((_, i) => i), rng);
    const identity = pairs.every((_, i) => order[i] === i);
    if (!identity) break;
  }
  const correct_matches: Record<string, number> = {};
  pairs.forEach((_, i) => {
    correct_matches[String(i)] = order.indexOf(i);
  });
  return {
    column_a: pairs.map((p) => p.premise),
    column_b: order.map((i) => responses[i]),
    correct_matches,
  };
}

export interface RubricCriterion {
  criterion: string;
  weight: number;
  descriptor: string;
}

/** Pesos positivos, somando 100 (a última linha absorve o arredondamento). */
export function normalizeRubric(rubric: RubricCriterion[] | undefined): RubricCriterion[] {
  const items = (rubric || [])
    .map((r) => ({ criterion: String(r?.criterion || "").trim(), weight: Number(r?.weight) || 0, descriptor: String(r?.descriptor || "").trim() }))
    .filter((r) => r.criterion);
  if (items.length === 0) return [];
  const sum = items.reduce((s, r) => s + Math.max(0, r.weight), 0);
  const scaled = items.map((r) => (sum > 0 ? Math.max(0, r.weight) / sum : 1 / items.length) * 100);
  const rounded = scaled.map((w) => Math.max(1, Math.round(w)));
  const diff = 100 - rounded.reduce((s, w) => s + w, 0);
  rounded[rounded.length - 1] += diff;
  return items.map((r, i) => ({ ...r, weight: rounded[i] }));
}

export function rubricToText(rubric: RubricCriterion[]): string {
  return rubric.map((r, i) => `${i + 1}) ${r.criterion} (${r.weight}%): ${r.descriptor}`).join("\n");
}

// ─── Conferência em código (falhas técnicas do NBME e de Haladyna) ────────

const ABSOLUTES = /\b(sempre|nunca|jamais|todos?|todas?|nenhum[a]?|somente|apenas|exclusivamente|totalmente|absolutamente|invariavelmente)\b/i;
const VAGUE_FREQ = /\b(frequentemente|geralmente|usualmente|habitualmente|comumente|raramente|[aà]s vezes|muitas vezes|em geral)\b/i;
const NONE_ALL = /\b(nenhuma?|todas?)\s+(d?as?|d?os?)\s+(anteriores|alternativas|op[cç][oõ]es|acima)\b|\bnenhuma das anteriores\b|\btodas as anteriores\b/i;
// NÃO em maiúsculas (o jeito de pedir "qual NÃO é") ou EXCETO/INCORRETA/FALSA/MENOS PROVÁVEL; um "não" comum dentro da frase não conta
const NEGATIVE_LEADIN = /\b(exceto|incorretas?|falsas?|menos prov[aá]vel)\b|\b(N[ÃA]O)\b/;
const NEGATIVE_LEADIN_CI = /\b(exceto|incorretas?|falsas?|menos prov[aá]vel)\b/i;

const STOP = new Set(["para", "como", "qual", "quais", "entre", "sobre", "pelo", "pela", "pelos", "pelas", "seguinte", "seguintes", "esta", "este", "esse", "essa", "isso", "mais", "menos", "mesmo", "mesma", "quando", "porque", "onde", "ainda", "apos", "assim", "cada", "tambem", "desse", "dessa", "deste", "desta", "paciente"]);

export function contentTokens(text: string): Set<string> {
  const words = stripAccents(String(text || "").toLowerCase()).replace(/[^a-z0-9]+/g, " ").split(" ");
  return new Set(words.filter((w) => w.length >= 4 && !STOP.has(w)));
}

export function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

/** Última frase do enunciado (o lead-in). */
export function leadIn(stem: string): string {
  const text = String(stem || "").trim();
  const parts = text.split(/(?<=[.?!])\s+/);
  return parts[parts.length - 1] || text;
}

/**
 * Falhas de redação que dá para achar sem IA. `strict`: o lote pediu vinheta (enunciado curto vira aviso).
 * Cada código corresponde a uma falha técnica do NBME (cap. 3) ou a uma diretriz de Haladyna et al. (2002).
 */
export function lintMc(args: { stem: string; options: Record<string, string>; correct: string; vignette?: boolean }): Flaw[] {
  const { stem, options, correct, vignette } = args;
  const flaws: Flaw[] = [];
  const entries = Object.entries(options);
  const correctText = options[correct] || "";
  const others = entries.filter(([k]) => k !== correct).map(([, v]) => v);
  if (entries.length < 2 || !correctText) return [{ code: "few_options", note: "A questão não tem alternativas suficientes." }];

  // pistas de test-wiseness
  const lens = others.map((t) => t.length);
  const maxOther = Math.max(...lens);
  const meanOther = lens.reduce((s, x) => s + x, 0) / lens.length;
  if (correctText.length > maxOther * 1.15 && correctText.length > meanOther * 1.4) {
    flaws.push({ code: "longest_correct", note: "A alternativa correta é bem mais longa e detalhada que as outras (pista para quem sabe fazer prova)." });
  }
  if (ABSOLUTES.test(entries.map(([, v]) => v).join(" | "))) {
    flaws.push({ code: "absolute_term", note: "Alguma alternativa usa termo absoluto (sempre, nunca, todos, somente...): permite eliminar sem saber o conteúdo." });
  }
  const stemTokens = contentTokens(stem);
  const correctOverlap = [...contentTokens(correctText)].filter((w) => w.length >= 6 && stemTokens.has(w));
  const othersOverlap = new Set(others.flatMap((t) => [...contentTokens(t)].filter((w) => w.length >= 6 && stemTokens.has(w))));
  if (correctOverlap.some((w) => !othersOverlap.has(w))) {
    flaws.push({ code: "word_repeat", note: "Uma palavra do enunciado aparece só na alternativa correta (pista por repetição)." });
  }
  // dificuldade irrelevante
  if (NONE_ALL.test(entries.map(([, v]) => v).join(" | "))) {
    flaws.push({ code: "none_all_above", note: "Evite \"todas as anteriores\" e \"nenhuma das anteriores\"." });
  }
  if (VAGUE_FREQ.test(entries.map(([, v]) => v).join(" | "))) {
    flaws.push({ code: "vague_frequency", note: "Termo de frequência vago nas alternativas (frequentemente, geralmente...): leitores diferentes interpretam diferente." });
  }
  const allText = entries.map(([, v]) => v);
  const minLen = Math.min(...allText.map((t) => t.length));
  const maxLen = Math.max(...allText.map((t) => t.length));
  if (minLen > 0 && maxLen / minLen > 3 && maxLen > 60) {
    flaws.push({ code: "uneven_length", note: "As alternativas têm tamanhos muito diferentes: reescreva para ficarem parecidas." });
  }
  if (allText.every(isNumericOption)) {
    const vals = allText.map(numericValue);
    const sorted = [...vals].sort((x, y) => x - y);
    if (vals.some((v, i) => v !== sorted[i])) flaws.push({ code: "numeric_order", note: "Alternativas numéricas fora de ordem crescente." });
  }
  // enunciado
  const lead = leadIn(stem);
  if (NEGATIVE_LEADIN.test(lead) || NEGATIVE_LEADIN_CI.test(lead)) {
    flaws.push({ code: "negative_stem", note: "A pergunta está em forma negativa (EXCETO, NÃO, INCORRETA...). Reescreva de forma positiva." });
  }
  if (!/\?\s*$/.test(lead.trim())) {
    flaws.push({ code: "open_lead_in", note: "A pergunta final não é uma pergunta fechada (NBME: o aluno deve conseguir responder cobrindo as alternativas)." });
  }
  if (vignette && stem.length < 180) {
    flaws.push({ code: "short_vignette", note: "Foi pedido um caso clínico, mas o enunciado está curto demais para ter contexto." });
  }
  if (/\b(todas as alternativas|alternativas? (acima|abaixo))\b/i.test(stem)) {
    flaws.push({ code: "refers_to_options", note: "O enunciado refere-se às alternativas; ele deve se sustentar sozinho." });
  }
  return flaws;
}

// ─── Textos do guia (vão no prompt) ───────────────────────────────────────

export const BLOOM_GUIDE: Record<Bloom, string> = {
  remembering: "Lembrar: reconhecer ou recordar um fato, definição ou classificação. Use só quando o conteúdo for realmente básico; prefira ainda assim um contexto curto.",
  understanding: "Compreender: interpretar, explicar ou classificar com as próprias palavras, reconhecer o princípio por trás do fato.",
  applying: "Aplicar: usar o conhecimento numa situação nova (decidir conduta, escolher o exame, prever o efeito, calcular). É o nível mínimo recomendado para prova de avaliação somativa.",
  analyzing: "Analisar: integrar dados do caso (história, exame, exames complementares) para chegar a um diagnóstico, distinguir causas ou identificar o erro de raciocínio.",
  evaluating: "Avaliar: julgar entre condutas plausíveis, justificar a melhor com base em evidência ou diretriz e reconhecer o que não se aplica ao caso.",
  creating: "Criar: propor um plano ou combinação de condutas coerente com o caso (mais adequado a questão dissertativa).",
};

export const DIFFICULTY_GUIDE: Record<string, string> = {
  easy: "Fácil: apresentação típica e clássica, um único passo de raciocínio, dados que apontam claramente para a resposta.",
  medium: "Média: exige integrar dois ou mais dados do caso e descartar uma alternativa plausível; sem peculiaridades raras.",
  hard: "Difícil: exige integrar vários dados, reconhecer uma armadilha de raciocínio frequente ou escolher entre condutas próximas. Continua justa: um especialista concordaria com a resposta. Nunca difícil por vocabulário raro, texto confuso ou 'pegadinha'.",
};

export const GUIDE_COMMON = `Você é um elaborador experiente de itens de prova para o ensino superior em ciências da saúde, treinado nas diretrizes do NBME (Constructing Written Test Questions for the Basic and Clinical Sciences, 2016) e de Haladyna, Downing e Rodriguez (2002).

PRINCÍPIOS (valem para todos os tipos)
- Cada item avalia UM conceito importante do tópico. Nada de trivialidade, nada de opinião, nada de "pegadinha".
- Prefira aplicação do conhecimento a memorização de fato isolado. Os fatos devem ser corretos e atuais, de acordo com a literatura e as diretrizes reconhecidas; se não tiver certeza de um dado (dose, ponto de corte, conduta), não o use.
- Se o professor forneceu material de apoio, baseie o item NELE e não invente dados que o material contradiga.
- Vocabulário simples para o público; gramática, pontuação e ortografia corretas; nenhum texto desnecessário.
- Itens independentes entre si: um não pode dar a resposta do outro, nem repetir o mesmo conceito.
- Foque em problemas comuns ou potencialmente graves; evite raridades ("zebras") e exceções esotéricas.`;

export const GUIDE_MC = `ITEM DE MÚLTIPLA ESCOLHA, MELHOR RESPOSTA ÚNICA (formato do NBME)
Estrutura do enunciado: o texto do caso vem ANTES da pergunta, e a pergunta é a última frase.
Quando houver vinheta, use esta ordem (só os componentes necessários): idade e sexo; local de atendimento; queixa principal; duração; história (antecedentes, medicações, hábitos); achados do exame físico; resultados de exames; conduta inicial e achados seguintes.
Pergunta final (lead-in): UMA pergunta fechada, focada e clara, que um aluno preparado consegue responder COBRINDO as alternativas ("cover-the-options"). Ex.: "Qual é o diagnóstico mais provável?", "Qual é a próxima conduta mais adequada?". Nunca frase aberta ("O diagnóstico do paciente é:").
O enunciado traz TODOS os dados necessários; nenhuma informação nova aparece só nas alternativas.
Forma positiva: nada de EXCETO, NÃO, INCORRETA, MENOS PROVÁVEL. Sem enunciado complicado ou truque.

Alternativas:
- Exatamente uma é a MELHOR resposta, e um especialista concordaria. As outras (distratores) são plausíveis para quem não domina o assunto, mas claramente inferiores para quem domina.
- Escreva os distratores a partir de ERROS TÍPICOS de alunos (confundir condições parecidas, conduta certa na hora errada, dose ou via errada, esquecer uma contraindicação). Para cada distrator informe, em "error_note", qual erro típico ele representa.
- Alternativas HOMOGÊNEAS: mesma categoria (todas diagnósticos, ou todas condutas, ou todas mecanismos) e mesma estrutura gramatical, de tamanho parecido. A correta NÃO pode ser a mais longa, a mais específica nem a mais completa.
- Sem pistas: nada de termos absolutos (sempre, nunca, todos, somente), nada de frequência vaga (geralmente, frequentemente), nenhuma palavra do enunciado repetida só na correta, nenhuma alternativa que não combine gramaticalmente com a pergunta, nenhum par ou trio de alternativas que se complementem.
- Proibido "todas as anteriores" e "nenhuma das anteriores". Valores numéricos no mesmo formato e em ordem crescente.
- NÃO decida a posição (letra) da correta: devolva só o texto da correta e os distratores; o sistema embaralha.`;

export const GUIDE_TF = `ITEM DE VERDADEIRO OU FALSO
O NBME desaconselha esse formato quando as afirmações são vagas, porque o aluno precisa adivinhar o que o autor tinha em mente. Por isso:
- Escreva uma afirmação ABSOLUTAMENTE verdadeira ("true_statement") sobre um conceito importante, clara, sem "geralmente", "frequentemente", "está associado a", "pode".
- Escreva a versão FALSA dela ("false_statement"): a mesma afirmação com UMA única alteração crítica de conteúdo (um fato trocado), de modo que fique inequivocamente falsa. Não use negação simples ("não") para falsear, nem termos absolutos como pista.
- As duas versões têm quase o mesmo tamanho e a mesma estrutura. O sistema decide qual delas entra no item.
- "explanation" diz por que a verdadeira é verdadeira e em que a falsa erra.`;

export const GUIDE_MATCHING = `ITEM DE ASSOCIAÇÃO DE COLUNAS
- 4 a 6 pares. Todas as premissas (coluna A) são da mesma categoria, e todas as respostas (coluna B) também, para que nenhuma seja eliminada por categoria.
- Cada premissa tem UMA resposta correta e cada resposta serve a uma premissa só.
- Informe de 1 a 2 "extra_responses": respostas plausíveis que não correspondem a nenhuma premissa (evita a eliminação por exclusão).
- Textos curtos, de tamanho parecido, sem pistas de gramática ou de palavras repetidas entre premissa e resposta.
- O enunciado ("question_text") diz com clareza o critério da associação.`;

export const GUIDE_OPEN = `ITEM DISSERTATIVO
- O enunciado propõe uma tarefa específica e delimitada (preferencialmente a partir de um caso), com verbo de comando claro (explique, justifique, proponha, compare) e, se útil, o limite de extensão.
- "expected_answer": resposta modelo (3 a 6 frases) que um bom aluno daria.
- "rubric": de 3 a 5 critérios observáveis, cada um com "criterion", "weight" (porcentagem; a soma é 100) e "descriptor" (o que a resposta precisa mostrar para ganhar o peso cheio). Cada critério avalia uma coisa só; nenhum critério depende de estilo ou extensão.
- Nada de pergunta com várias respostas igualmente aceitáveis sem que a rubrica diga como pontuar.`;

/** Códigos de falha que a auditoria pode usar (NBME cap. 3 + Haladyna). */
export const FLAW_CODES = [
  "key_disagree", "ambiguous_key", "two_correct", "no_correct", "factual_error",
  "longest_correct", "absolute_term", "word_repeat", "grammatical_cue", "convergence", "paired_options",
  "none_all_above", "vague_frequency", "uneven_length", "numeric_order", "not_homogeneous", "implausible_distractor",
  "negative_stem", "open_lead_in", "options_needed_to_answer", "overcomplicated_stem", "trivial_content", "trick_question",
  "short_vignette", "recall_only", "other",
] as const;
