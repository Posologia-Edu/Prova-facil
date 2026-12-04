import { supabase } from "@/integrations/supabase/client";
import {
  JUDGE_EVALUATION_TEMPLATE,
  TEACHER_EVALUATION_TEMPLATE,
  LEGACY_JUDGE_FIELD_IDS,
  LEGACY_TEACHER_FIELD_IDS,
} from "@/lib/mock-trial-evaluation-templates";
import { combineEvaluatorScores, type CombinedScore } from "@/lib/mock-trial-rubrics";

const sameIds = (fields: any[] | null | undefined, ids: string[]) => {
  const have = (fields || []).map((f: any) => f?.id).sort();
  const want = [...ids].sort();
  return have.length === want.length && have.every((v: string, i: number) => v === want[i]);
};

/**
 * Garante que existem formulários de avaliação (judge e teacher) para o júri.
 * Formulários que ainda são a versão 1 (sem personalização do professor) passam para a versão 2.
 * Retorna o array atualizado.
 */
export async function ensureEvaluationForms(mockTrialId: string) {
  const { data: existing } = await supabase
    .from("mock_trial_evaluation_forms")
    .select("*")
    .eq("mock_trial_id", mockTrialId);

  const have = new Set((existing || []).map((f: any) => f.evaluator_type));
  const toCreate: any[] = [];

  if (!have.has("judge")) {
    toCreate.push({
      mock_trial_id: mockTrialId,
      evaluator_type: "judge",
      title: JUDGE_EVALUATION_TEMPLATE.title,
      fields_json: JUDGE_EVALUATION_TEMPLATE.fields,
    });
  }
  if (!have.has("teacher")) {
    toCreate.push({
      mock_trial_id: mockTrialId,
      evaluator_type: "teacher",
      title: TEACHER_EVALUATION_TEMPLATE.title,
      fields_json: TEACHER_EVALUATION_TEMPLATE.fields,
    });
  }

  if (toCreate.length > 0) {
    await supabase.from("mock_trial_evaluation_forms").insert(toCreate);
  }

  // Versão 1 -> versão 2 (só se o formulário ainda tem exatamente os critérios originais).
  for (const f of existing || []) {
    if (f.evaluator_type === "judge" && sameIds(f.fields_json as any[], LEGACY_JUDGE_FIELD_IDS)) {
      await supabase.from("mock_trial_evaluation_forms").update({ fields_json: JUDGE_EVALUATION_TEMPLATE.fields as any }).eq("id", f.id);
    }
    if (f.evaluator_type === "teacher" && sameIds(f.fields_json as any[], LEGACY_TEACHER_FIELD_IDS)) {
      await supabase.from("mock_trial_evaluation_forms").update({ fields_json: TEACHER_EVALUATION_TEMPLATE.fields as any }).eq("id", f.id);
    }
  }

  const { data: refreshed } = await supabase
    .from("mock_trial_evaluation_forms")
    .select("*")
    .eq("mock_trial_id", mockTrialId);

  return refreshed || [];
}

export interface ConsolidatedScore {
  groupId: string;
  role: "prosecution" | "defense" | "jury";
  judge?: number;
  teacher?: number;
  ai?: number;
  /** Nota ponderada do grupo (juiz 25, professor 45, IA 30; júri: professor 50, IA 50). */
  finalGroup: number | null;
  /** Quantos avaliadores entraram na conta e quantos deveriam. */
  used: number;
  total: number;
  missing: string[];
}

/** Dados de uma nota ponderada para um grupo em um processo. */
export function consolidateGroupScore(
  role: "prosecution" | "defense" | "jury",
  evals: any[],
): Omit<ConsolidatedScore, "groupId" | "role"> {
  const num = (e: any) => (e && e.score != null && !Number.isNaN(Number(e.score)) ? Number(e.score) : undefined);
  const judge = num(evals.find((e) => e.evaluator_type === "judge"));
  const teacher = num(evals.find((e) => e.evaluator_type === "teacher"));
  const ai = num(evals.find((e) => e.evaluator_type === (role === "jury" ? "ai_jury_panel" : "ai_jury")));
  const c: CombinedScore = combineEvaluatorScores(role, role === "jury" ? { teacher, ai } : { judge, teacher, ai });
  return { judge, teacher, ai, finalGroup: c.score, used: c.used, total: c.total, missing: c.missing };
}

/**
 * Calcula a nota final por grupo, com pesos (ver mock-trial-rubrics.ts):
 *  - Acusação/Defesa: juiz 25%, professor 45%, IA 30%
 *  - Júri Técnico: professor 50%, IA 50%
 * Quando falta um avaliador, os pesos dos presentes são recalculados e a tela mostra "x de y".
 */
export function consolidateScores(
  evaluations: any[],
  assignments: any[]
): ConsolidatedScore[] {
  const result: ConsolidatedScore[] = [];
  for (const a of assignments) {
    if (a.role !== "prosecution" && a.role !== "defense" && a.role !== "jury") continue;
    const evals = evaluations.filter(
      (e) => e.group_id === a.group_id && e.case_id === a.case_id
    );
    result.push({ groupId: a.group_id, role: a.role, ...consolidateGroupScore(a.role, evals) });
  }
  return result;
}
