// Revisão de notas das respostas escritas (usada no editor da prova e no monitoramento).
import { supabase } from "@/integrations/supabase/client";

/** Converte o texto digitado em nota. Vazio ou fora de 0..máximo é recusado (antes virava 0 sem avisar). */
export function parseTeacherScore(input: string, max: number): { ok: boolean; value: number; error: string } {
  const text = String(input ?? "").trim().replace(",", ".");
  if (text === "") return { ok: false, value: 0, error: "Informe a nota." };
  const value = Number(text);
  if (!Number.isFinite(value)) return { ok: false, value: 0, error: "Nota inválida." };
  if (value < 0) return { ok: false, value: 0, error: "A nota não pode ser negativa." };
  if (value > max + 1e-9) return { ok: false, value: 0, error: `A nota não pode passar de ${String(max).replace(".", ",")}.` };
  return { ok: true, value: Math.round(value * 100) / 100, error: "" };
}

/** Grava a nota do professor; devolve a mensagem de erro, se houver. */
export async function saveTeacherReview(answerId: string, score: number, feedback: string): Promise<string | null> {
  const { error } = await supabase
    .from("student_answers")
    .update({ teacher_score: score, teacher_feedback: feedback, grading_status: "reviewed" })
    .eq("id", answerId);
  return error ? error.message : null;
}

/** Refaz total e máximo da sessão a partir das respostas. Devolve os novos valores ou a mensagem de erro. */
export async function recalcSessionTotalDb(sessionId: string): Promise<{ total: number; max: number } | { error: string }> {
  const { data, error } = await supabase
    .from("student_answers")
    .select("teacher_score, ai_score, points_earned, max_points")
    .eq("session_id", sessionId);
  if (error || !data) return { error: error?.message || "Não foi possível ler as respostas." };
  const total = data.reduce((s: number, a: any) => s + (Number(a.teacher_score ?? a.ai_score ?? a.points_earned) || 0), 0);
  const max = data.reduce((s: number, a: any) => s + (Number(a.max_points) || 0), 0);
  const rounded = { total: Number(total.toFixed(2)), max: Number(max.toFixed(2)) };
  const { data: updated, error: updErr } = await supabase
    .from("exam_sessions")
    .update({ total_score: rounded.total, max_score: rounded.max })
    .eq("id", sessionId)
    .select("id");
  if (updErr) return { error: updErr.message };
  if (!updated || updated.length === 0) return { error: "O total da prova não foi gravado (sem permissão)." };
  return rounded;
}

/** Texto de referência da questão (resposta esperada, espelho, critérios) para o professor conferir a correção. */
export function questionReference(content: Record<string, any> | null | undefined): { label: string; value: string }[] {
  const cj = content || {};
  const out: { label: string; value: string }[] = [];
  if (typeof cj.expected_answer === "string" && cj.expected_answer.trim()) out.push({ label: "Resposta esperada", value: cj.expected_answer.trim() });
  if (typeof cj.answer_key === "string" && cj.answer_key.trim()) out.push({ label: "Espelho de correção", value: cj.answer_key.trim() });
  if (typeof cj.grading_criteria === "string" && cj.grading_criteria.trim()) out.push({ label: "Critérios de correção", value: cj.grading_criteria.trim() });
  return out;
}
