// Segundo juiz de pesquisa: corrige de novo, com o OUTRO provedor de IA, uma atividade já corrigida, só para medir o acordo
// entre IAs. Não grava nenhuma nota. Como o texto do aluno vai a um segundo serviço externo, só roda para atividade elegível do
// projeto (aluno aceitou o termo vigente; dupla e grupo inteiros; a partir da aprovação do CEP) e só para administrador.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.119.0";
import { elegivelNoProjeto, normEmail } from "./research-project.ts";
import { turmaDaSala } from "./pesquisa-credencial.ts";

// deno-lint-ignore no-explicit-any
type Db = any;

export type Provedor2 = "anthropic" | "google";
export const lerJuiz2 = (v: unknown): Provedor2 | null => (v === "anthropic" || v === "google" ? v : null);

/** Última resposta da IA já registrada para o registro (critérios e saída bruta). */
export async function ultimaSaida(modulo: string, refId: string): Promise<{ rubric: any; output: any } | null> {
  try {
    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data } = await db.from("ai_outputs").select("rubric, output").eq("module", modulo).eq("ref_id", refId)
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    return data || null;
  } catch {
    return null;
  }
}

export type Veredito = { ok: true } | { ok: false; motivo: string };

/** O registro pode ir ao segundo juiz? Decide por módulo, resolvendo turma e integrantes. */
export async function podeSegundoJuiz(db: Db, userId: string, projectId: unknown, modulo: "vp" | "soap" | "recon" | "doc" | "juri", refId: string): Promise<Veredito> {
  const { data: ehAdmin } = await db.rpc("has_role", { _user_id: userId, _role: "admin" });
  if (ehAdmin !== true) return { ok: false, motivo: "só administrador" };
  if (typeof projectId !== "string" || !projectId) return { ok: false, motivo: "informe o projeto" };

  let emails: string[] = [];
  let classId: string | null = null;
  let quando = new Date().toISOString();
  let salaId = "";

  if (modulo === "vp") {
    const { data: s } = await db.from("virtual_patient_sessions").select("id, class_virtual_patient_id, group_id, student_email, created_at").eq("id", refId).maybeSingle();
    if (!s) return { ok: false, motivo: "sessão não encontrada" };
    const { data: cvp } = await db.from("class_virtual_patients").select("class_id").eq("id", s.class_virtual_patient_id).maybeSingle();
    classId = cvp?.class_id || null;
    quando = s.created_at;
    if (s.group_id) {
      const { data: g } = await db.from("virtual_patient_sessions").select("student_email").eq("class_virtual_patient_id", s.class_virtual_patient_id).eq("group_id", s.group_id);
      emails = (g || []).map((x: any) => normEmail(x.student_email));
    } else emails = [normEmail(s.student_email)];
  } else if (modulo === "soap") {
    const { data: r } = await db.from("soap_responses").select("room_id, participant_id, submitted_at").eq("id", refId).maybeSingle();
    if (!r) return { ok: false, motivo: "resposta não encontrada" };
    const { data: p } = await db.from("soap_participants").select("student_email").eq("id", r.participant_id).maybeSingle();
    emails = [normEmail(p?.student_email)];
    salaId = r.room_id; quando = r.submitted_at || quando;
  } else if (modulo === "recon" || modulo === "doc") {
    const tabela = modulo === "recon" ? "reconciliation_responses" : "documentation_v2_respostas";
    const part = modulo === "recon" ? "reconciliation_participants" : "documentation_participants";
    const { data: r } = await db.from(tabela).select("room_id, pair_index, submitted_at").eq("id", refId).maybeSingle();
    if (!r) return { ok: false, motivo: "resposta não encontrada" };
    const { data: ps } = await db.from(part).select("student_email, pair_index").eq("room_id", r.room_id).eq("pair_index", r.pair_index);
    emails = (ps || []).map((x: any) => normEmail(x.student_email));
    salaId = r.room_id; quando = r.submitted_at || quando;
  } else {
    // Júri: o refId é a sessão. Todos os grupos do processo precisam ter aceitado (o texto de todos vai ao segundo juiz).
    const { data: ses } = await db.from("mock_trial_sessions").select("id, case_id, created_at").eq("id", refId).maybeSingle();
    if (!ses) return { ok: false, motivo: "sessão não encontrada" };
    const { data: caso } = await db.from("mock_trial_cases").select("mock_trial_id").eq("id", ses.case_id).maybeSingle();
    const { data: ass } = await db.from("mock_trial_assignments").select("group_id").eq("case_id", ses.case_id);
    const gIds = [...new Set<string>((ass || []).map((a: any) => a.group_id))];
    const { data: alunos } = gIds.length ? await db.from("mock_trial_students").select("student_email").in("group_id", gIds) : { data: [] };
    emails = (alunos || []).map((x: any) => normEmail(x.student_email));
    salaId = caso?.mock_trial_id || ""; quando = ses.created_at || quando;
  }

  emails = [...new Set(emails.filter(Boolean))];
  if (!emails.length) return { ok: false, motivo: "sem integrantes identificados" };
  if (!classId) {
    classId = salaId ? await turmaDaSala(db, modulo, salaId, emails[0]) : null;
    if (!classId) return { ok: false, motivo: "não foi possível descobrir a turma" };
  }
  const v = await elegivelNoProjeto(db, { projectId, classId, modulo, email: emails[0], atividadeEm: quando, grupoEmails: emails });
  return v.ok ? { ok: true } : { ok: false, motivo: v.motivo };
}
