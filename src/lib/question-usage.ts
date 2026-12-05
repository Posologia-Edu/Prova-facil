// Onde uma questão do banco está sendo usada (D5/D6): provas que a contêm e quais delas já foram iniciadas por alunos.
// "Aplicada" = a prova tem alguma publicação com pelo menos uma sessão de aluno (é o que trava exam_questions no banco).
import { supabase } from "@/integrations/supabase/client";
import { chunk, fetchAllRows } from "@/lib/paginate";

export interface QuestionUsage {
  /** Provas (ids) que contêm a questão. */
  examIds: string[];
  /** Subconjunto de examIds que já foi iniciado por algum aluno. */
  appliedExamIds: string[];
  /** Títulos das provas, para mensagens. */
  titles: Record<string, string>;
}

const EMPTY: QuestionUsage = { examIds: [], appliedExamIds: [], titles: {} };

export async function getQuestionsUsage(questionIds: string[]): Promise<Record<string, QuestionUsage>> {
  const result: Record<string, QuestionUsage> = {};
  for (const id of questionIds) result[id] = { examIds: [], appliedExamIds: [], titles: {} };
  if (questionIds.length === 0) return result;

  // 1) provas de cada questão
  const eqRows: { question_id: string; exam_id: string }[] = [];
  for (const ids of chunk(questionIds, 100)) {
    const rows = await fetchAllRows<{ question_id: string; exam_id: string }>((from, to) =>
      supabase.from("exam_questions").select("question_id, exam_id").in("question_id", ids).order("id").range(from, to),
    );
    eqRows.push(...rows);
  }
  const examIds = Array.from(new Set(eqRows.map((r) => r.exam_id)));
  if (examIds.length === 0) return result;

  // 2) publicações dessas provas, 3) quais publicações têm sessão de aluno, 4) títulos
  const pubRows: { id: string; exam_id: string }[] = [];
  const titles: Record<string, string> = {};
  for (const ids of chunk(examIds, 100)) {
    const { data: pubs, error: pubErr } = await supabase.from("exam_publications").select("id, exam_id").in("exam_id", ids);
    if (pubErr) throw pubErr;
    pubRows.push(...(pubs || []));
    const { data: exams } = await supabase.from("exams").select("id, title").in("id", ids);
    for (const e of exams || []) titles[e.id] = e.title;
  }

  const pubsWithSessions = new Set<string>();
  for (const ids of chunk(pubRows.map((p) => p.id), 50)) {
    // só interessa saber se existe ao menos uma sessão por publicação
    const { data, error } = await supabase.from("exam_sessions").select("publication_id").in("publication_id", ids).limit(1000);
    if (error) throw error;
    for (const s of data || []) pubsWithSessions.add(s.publication_id);
    // publicação sem aparecer nas primeiras 1000 linhas: confere uma a uma
    if ((data || []).length >= 1000) {
      for (const pid of ids) {
        if (pubsWithSessions.has(pid)) continue;
        const { count } = await supabase.from("exam_sessions").select("id", { count: "exact", head: true }).eq("publication_id", pid);
        if ((count || 0) > 0) pubsWithSessions.add(pid);
      }
    }
  }

  const appliedExams = new Set(pubRows.filter((p) => pubsWithSessions.has(p.id)).map((p) => p.exam_id));

  for (const r of eqRows) {
    const u = result[r.question_id];
    if (!u || u.examIds.includes(r.exam_id)) continue;
    u.examIds.push(r.exam_id);
    u.titles[r.exam_id] = titles[r.exam_id] || "Prova";
    if (appliedExams.has(r.exam_id)) u.appliedExamIds.push(r.exam_id);
  }
  return result;
}

export async function getQuestionUsage(questionId: string): Promise<QuestionUsage> {
  const all = await getQuestionsUsage([questionId]);
  return all[questionId] || EMPTY;
}

/** O erro vindo da trava do banco (exam_questions de prova já iniciada). */
export const isExamLockedError = (err: any) =>
  String(err?.message || err?.details || err || "").includes("exam_locked");
