import { describe, expect, it } from "vitest";
import {
  AI_ADVOCACY_CRITERIA,
  AI_JURY_CRITERIA,
  MT_EVALUATOR_WEIGHTS,
  combineEvaluatorScores,
  weightedCriteriaScore,
} from "@/lib/mock-trial-rubrics";
import { computeMtPeerBonus, computeMtPeerCenter } from "@/lib/mt-peer-eval";
import { consolidateScores } from "@/lib/mock-trial-evaluations";

const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);

describe("rubricas do Júri Simulado", () => {
  it("os pesos de cada rubrica somam 100", () => {
    expect(sum(AI_ADVOCACY_CRITERIA.map((c) => c.weight))).toBe(100);
    expect(sum(AI_JURY_CRITERIA.map((c) => c.weight))).toBe(100);
    expect(sum(Object.values(MT_EVALUATOR_WEIGHTS.advocacy))).toBe(100);
    expect(sum(Object.values(MT_EVALUATOR_WEIGHTS.jury))).toBe(100);
  });

  it("calcula a nota geral da IA pelos pesos", () => {
    const all10 = Object.fromEntries(AI_ADVOCACY_CRITERIA.map((c) => [c.id, 10]));
    expect(weightedCriteriaScore(all10, AI_ADVOCACY_CRITERIA)).toBe(10);
    const c = Object.fromEntries(AI_ADVOCACY_CRITERIA.map((x) => [x.id, 0]));
    c.uso_evidencia = 10; // peso 25
    expect(weightedCriteriaScore(c, AI_ADVOCACY_CRITERIA)).toBe(2.5);
  });

  it("rejeita critério faltando ou fora de 0 a 10", () => {
    const c = Object.fromEntries(AI_JURY_CRITERIA.map((x) => [x.id, 8]));
    delete (c as any).fundamentacao_veredito;
    expect(weightedCriteriaScore(c, AI_JURY_CRITERIA)).toBeNull();
    expect(weightedCriteriaScore({ ...c, fundamentacao_veredito: 11 }, AI_JURY_CRITERIA)).toBeNull();
  });

  it("combina avaliadores com pesos 25/45/30 e recalcula quando falta um", () => {
    expect(combineEvaluatorScores("defense", { judge: 8, teacher: 6, ai: 10 }).score).toBe(7.7); // 2 + 2.7 + 3
    const sem = combineEvaluatorScores("defense", { teacher: 6, ai: 10 });
    expect(sem.score).toBe(7.6); // (6*45 + 10*30) / 75
    expect(sem.used).toBe(2);
    expect(sem.total).toBe(3);
    expect(sem.missing).toEqual(["judge"]);
    expect(combineEvaluatorScores("defense", {}).score).toBeNull();
  });

  it("júri: professor 50, IA 50", () => {
    expect(combineEvaluatorScores("jury", { teacher: 6, ai: 8 }).score).toBe(7);
    expect(combineEvaluatorScores("jury", { ai: 8 })).toMatchObject({ score: 8, used: 1, total: 2, missing: ["teacher"] });
  });

  it("consolidateScores inclui o júri e usa a IA certa de cada papel", () => {
    const assignments = [
      { case_id: "c", group_id: "g1", role: "prosecution" },
      { case_id: "c", group_id: "g3", role: "jury" },
    ];
    const evals = [
      { case_id: "c", group_id: "g1", evaluator_type: "ai_jury", score: 10 },
      { case_id: "c", group_id: "g1", evaluator_type: "judge", score: 0 },
      { case_id: "c", group_id: "g3", evaluator_type: "ai_jury_panel", score: 8 },
      { case_id: "c", group_id: "g3", evaluator_type: "teacher", score: 6 },
    ];
    const r = consolidateScores(evals, assignments);
    expect(r.find((x) => x.role === "prosecution")?.finalGroup).toBe(5.45); // (0*25 + 10*30) / 55: sem professor, pesos recalculados
    expect(r.find((x) => x.role === "jury")?.finalGroup).toBe(7);
  });
});

describe("bônus dos colegas", () => {
  const e = (p: number, a: number, c: number) => ({ preparacao_score: p, atuacao_score: a, colaboracao_score: c });
  it("não vale com menos de 2 avaliadores", () => {
    expect(computeMtPeerBonus([e(5, 5, 5)])).toBe(0);
  });
  it("sem média da turma usa o ponto neutro 2,5", () => {
    expect(computeMtPeerBonus([e(5, 5, 5), e(5, 5, 5)])).toBe(1);
    expect(computeMtPeerBonus([e(2.5, 2.5, 2.5), e(2.5, 2.5, 2.5)])).toBe(0);
  });
  it("com média da turma, quem está na média fica em 0 mesmo com notas altas", () => {
    expect(computeMtPeerBonus([e(4.5, 4.5, 4.5), e(4.5, 4.5, 4.5)], 4.5)).toBe(0);
    expect(computeMtPeerBonus([e(5, 5, 5), e(5, 5, 5)], 4.5)).toBeCloseTo(0.333, 2);
  });
  it("a média da turma só existe com avaliações suficientes", () => {
    expect(computeMtPeerCenter([e(4, 4, 4), e(4, 4, 4)])).toBeNull();
    expect(computeMtPeerCenter(Array.from({ length: 6 }, () => e(4, 4, 4)))).toBe(4);
  });
});
