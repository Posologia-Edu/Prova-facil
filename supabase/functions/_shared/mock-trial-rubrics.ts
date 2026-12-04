// FONTE ÚNICA das rubricas de IA e dos pesos da nota do Júri Simulado.
// Usado pelas funções de avaliação (grade-mock-trial-jury, grade-mock-trial-jury-panel), pela função do assistente
// (student-performance) e pelo painel do professor (src/lib/mock-trial-rubrics.ts reexporta este arquivo).
// Arquivo sem imports, para rodar igual no Deno e no navegador. Mudou um peso aqui, mudou em todo lugar.

export interface RubricCriterion {
  id: string;
  label: string;
  /** Peso em porcentagem dentro da rubrica (a soma de cada rubrica é 100). */
  weight: number;
  /** O que o critério pergunta. */
  description: string;
  /** Régua de quatro níveis: [0–2, 3–5, 6–8, 9–10]. */
  levels: [string, string, string, string];
}

export const SCORE_BANDS = [
  { range: "0–2", name: "Ausente" },
  { range: "3–5", name: "Parcial" },
  { range: "6–8", name: "Adequado" },
  { range: "9–10", name: "Exemplar" },
] as const;

/** IA avaliando Acusação e Defesa. */
export const AI_ADVOCACY_CRITERIA: RubricCriterion[] = [
  {
    id: "fidelidade_processo",
    label: "Fidelidade ao processo",
    weight: 20,
    description: "As alegações batem com fatos, datas, documentos e depoimentos do processo? Não inventa nem distorce.",
    levels: [
      "Contradiz o processo ou inventa fatos.",
      "Cita o processo, mas com erros ou omissões importantes.",
      "Fiel ao processo, com pequenas imprecisões.",
      "Preciso: usa fatos, datas e documentos exatos, inclusive os menos óbvios.",
    ],
  },
  {
    id: "uso_evidencia",
    label: "Uso de evidências e diretrizes",
    weight: 25,
    description: "Fundamenta com diretrizes, protocolos, bulas ou literatura pertinentes ao caso. Citação de memória sem fonte conta menos.",
    levels: [
      "Nenhuma evidência além da opinião.",
      "Evidência genérica ou citada sem ligação com o caso.",
      "Evidência pertinente, ligada ao caso concreto.",
      "Evidência pertinente, bem escolhida, aplicada ao caso e com os limites reconhecidos.",
    ],
  },
  {
    id: "raciocinio_clinico",
    label: "Raciocínio clínico e farmacêutico",
    weight: 25,
    description: "A linha argumentativa é clinicamente correta: diagnóstico, escolha e dose do antimicrobiano, monitorização, conduta do profissional dentro do seu papel.",
    levels: [
      "Erros clínicos que invalidam o argumento.",
      "Raciocínio correto em partes, com lacunas ou erros relevantes.",
      "Raciocínio correto e encadeado, com lacunas pequenas.",
      "Raciocínio completo, correto e conectado ao papel do réu e ao desfecho.",
    ],
  },
  {
    id: "refutacao",
    label: "Refutação do lado oposto",
    weight: 15,
    description: "Antecipa e rebate os pontos fortes do adversário, em vez de só repetir a própria tese.",
    levels: [
      "Ignora o lado oposto.",
      "Menciona o adversário sem rebater com argumento.",
      "Rebate os principais pontos com argumentos próprios.",
      "Rebate os pontos mais fortes do adversário e mostra por que não sustentam a conclusão dele.",
    ],
  },
  {
    id: "cobertura_fatos_ancora",
    label: "Cobertura dos fatos-âncora",
    weight: 15,
    description: "Usou os fatos fortes do seu lado e tratou os fatos ambíguos como ambíguos, sem forçar uma certeza que o processo não dá. Avaliado com o gabarito do professor.",
    levels: [
      "Usou poucos ou nenhum dos fatos fortes do seu lado.",
      "Usou parte dos fatos fortes e resolveu fatos ambíguos como se fossem certos.",
      "Usou a maioria dos fatos fortes e reconheceu a ambiguidade dos outros.",
      "Usou todos os fatos fortes do seu lado e explorou os ambíguos com honestidade.",
    ],
  },
];

/** IA avaliando o Júri Técnico. */
export const AI_JURY_CRITERIA: RubricCriterion[] = [
  {
    id: "qualidade_perguntas",
    label: "Qualidade das perguntas",
    weight: 35,
    description: "O júri buscou esclarecer pontos importantes? As perguntas e dúvidas registradas mostram atenção, profundidade técnica e foco no que decide o caso.",
    levels: [
      "Sem perguntas ou perguntas irrelevantes.",
      "Perguntas superficiais, sobre detalhes que não decidem o caso.",
      "Perguntas pertinentes sobre pontos importantes.",
      "Perguntas que esclarecem os pontos ambíguos que realmente decidem o caso.",
    ],
  },
  {
    id: "ponderacao_equilibrada",
    label: "Ponderação equilibrada de provas e argumentos",
    weight: 35,
    description: "Pesou provas, argumentos da acusação e contra-argumentos da defesa de forma equilibrada, sem ignorar evidência forte nem desprezar contra-argumento relevante.",
    levels: [
      "Ignora um dos lados ou as provas.",
      "Considera os dois lados, mas favorece um sem justificar.",
      "Pondera os dois lados com base nas provas.",
      "Pondera provas e contra-argumentos de cada lado e reconhece o que permanece incerto.",
    ],
  },
  {
    id: "fundamentacao_veredito",
    label: "Fundamentação do veredito",
    weight: 30,
    description: "O veredito é coerente com o que foi apresentado e vem justificado com fatos do processo. Não se mede se o júri acertou a decisão, e sim se ela se sustenta.",
    levels: [
      "Veredito sem justificativa ou contrário ao processo.",
      "Justificativa genérica, sem citar fatos do processo.",
      "Justificativa baseada em fatos do processo.",
      "Justificativa baseada em fatos, que enfrenta os argumentos do lado vencido.",
    ],
  },
];

/**
 * Pesos de cada avaliador na nota do grupo (em %).
 * Acusação e Defesa: juiz 25, professor 45, IA 30. Júri Técnico: professor 50, IA 50 (sem juiz).
 * Quando falta um avaliador, os pesos dos presentes são recalculados para somar 100 e a tela avisa "x de y".
 */
export const MT_EVALUATOR_WEIGHTS = {
  advocacy: { judge: 25, teacher: 45, ai: 30 },
  jury: { teacher: 50, ai: 50 },
} as const;

export type MtScoredRole = "prosecution" | "defense" | "jury";

export interface EvaluatorScores {
  judge?: number | null;
  teacher?: number | null;
  ai?: number | null;
}

export interface CombinedScore {
  score: number | null;
  /** Quantos avaliadores entraram na conta. */
  used: number;
  /** Quantos avaliadores essa nota deveria ter. */
  total: number;
  /** Quais faltam: "judge" | "teacher" | "ai". */
  missing: string[];
}

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Nota ponderada do grupo, com os pesos dos presentes recalculados. */
export function combineEvaluatorScores(role: MtScoredRole, parts: EvaluatorScores): CombinedScore {
  const weights: Record<string, number> = role === "jury" ? MT_EVALUATOR_WEIGHTS.jury : MT_EVALUATOR_WEIGHTS.advocacy;
  const keys = Object.keys(weights) as (keyof EvaluatorScores)[];
  let sum = 0;
  let wsum = 0;
  const missing: string[] = [];
  for (const k of keys) {
    const v = parts[k];
    if (isNum(v)) {
      sum += v * weights[k];
      wsum += weights[k];
    } else {
      missing.push(k);
    }
  }
  return {
    score: wsum > 0 ? Number((sum / wsum).toFixed(2)) : null,
    used: keys.length - missing.length,
    total: keys.length,
    missing,
  };
}

/** Nota geral (0–10) a partir dos critérios 0–10 e dos pesos. Devolve null se faltar algum critério. */
export function weightedCriteriaScore(criteria: Record<string, unknown>, defs: RubricCriterion[]): number | null {
  let sum = 0;
  let wsum = 0;
  for (const d of defs) {
    const v = Number(criteria?.[d.id]);
    if (!Number.isFinite(v) || v < 0 || v > 10) return null;
    sum += v * d.weight;
    wsum += d.weight;
  }
  return wsum > 0 ? Number((sum / wsum).toFixed(2)) : null;
}

export const MT_EVALUATOR_LABELS: Record<string, string> = { judge: "Juiz", teacher: "Professor", ai: "IA" };

// ─────────────────────────────────────────────────────────────────────────
// Avaliação entre colegas
// ─────────────────────────────────────────────────────────────────────────

/** Mínimo de colegas avaliando para o bônus valer. */
export const MT_PEER_MIN_RATERS = 2;
/** Mínimo de avaliações no processo para centralizar o bônus na média da turma. */
export const MT_PEER_MIN_COHORT = 6;
/** Distância da média da turma (em pontos de 0–5) que dá o bônus ou a penalidade máxima. */
export const MT_PEER_SPREAD = 1.5;
