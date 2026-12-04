// Peer evaluation for Júri Simulado (mock trial) — mirrors src/lib/vp-peer-eval.ts,
// but criteria are keyed by (case, group) and "atuação" wording adapts per role,
// since prosecution/defense (advocacy) and jury (deliberation) do very different things.

export type MtRole = "prosecution" | "defense" | "jury";

export const MT_ROLE_LABELS: Record<MtRole, string> = {
  prosecution: "Acusação",
  defense: "Defesa",
  jury: "Júri Técnico",
};

export interface MtPeerEvalCriterion {
  key: "preparacao_score" | "atuacao_score" | "colaboracao_score";
  label: string;
  description: string;
}

export function getMtPeerEvalCriteria(role: string): MtPeerEvalCriterion[] {
  const atuacaoDescription =
    role === "jury"
      ? "Qualidade das perguntas feitas e imparcialidade no julgamento."
      : "Qualidade da argumentação e atuação durante o julgamento.";
  return [
    {
      key: "preparacao_score",
      label: "Preparação e estudo do caso",
      description: "Participou das reuniões e contribuiu na construção dos argumentos/perguntas antes do julgamento.",
    },
    {
      key: "atuacao_score",
      label: "Atuação no julgamento",
      description: atuacaoDescription,
    },
    {
      key: "colaboracao_score",
      label: "Colaboração em equipe",
      description: "Postura respeitosa e colaborativa do início ao fim.",
    },
  ];
}

// Ajuste individual: limitado, nunca domina a nota do grupo.
// Versão 2: vale só com ao menos MT_PEER_MIN_RATERS colegas e, havendo avaliações suficientes no processo,
// é centrado na média da turma (reordena os alunos em vez de dar bônus a todos).
import { MT_PEER_MIN_RATERS, MT_PEER_MIN_COHORT, MT_PEER_SPREAD } from "./mock-trial-rubrics";

export const MT_PEER_EVAL_MAX_ADJUST = 1.0;

export interface MtPeerEvaluationScores {
  preparacao_score: number;
  atuacao_score: number;
  colaboracao_score: number;
}

const perEvaluatorMean = (e: MtPeerEvaluationScores) =>
  (Number(e.preparacao_score) + Number(e.atuacao_score) + Number(e.colaboracao_score)) / 3;

export function computeMtPeerMean(evaluations: MtPeerEvaluationScores[]): number | null {
  if (!evaluations.length) return null;
  const means = evaluations.map(perEvaluatorMean);
  return means.reduce((a, b) => a + b, 0) / means.length;
}

/** Média de todas as avaliações de um processo (todos os alunos), ou null se houver poucas para servir de referência. */
export function computeMtPeerCenter(allEvaluationsOfCase: MtPeerEvaluationScores[]): number | null {
  if (allEvaluationsOfCase.length < MT_PEER_MIN_COHORT) return null;
  return computeMtPeerMean(allEvaluationsOfCase);
}

export function computeMtPeerBonus(evaluations: MtPeerEvaluationScores[], center?: number | null): number {
  if (evaluations.length < MT_PEER_MIN_RATERS) return 0;
  const mean = computeMtPeerMean(evaluations);
  if (mean == null) return 0;
  const raw = center != null ? ((mean - center) / MT_PEER_SPREAD) * MT_PEER_EVAL_MAX_ADJUST : ((mean - 2.5) / 2.5) * MT_PEER_EVAL_MAX_ADJUST;
  return Math.max(-MT_PEER_EVAL_MAX_ADJUST, Math.min(MT_PEER_EVAL_MAX_ADJUST, raw));
}
