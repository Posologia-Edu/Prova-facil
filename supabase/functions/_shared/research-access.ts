// Regras de acesso das funções de pesquisa do Paciente Virtual.
// 1) O chamador precisa ser dono da turma da sessão (ou admin).
// 2) A sessão só entra na pesquisa se o próprio aluno aceitou (research_consent === true)
//    e nenhum integrante do mesmo grupo recusou, porque a conversa em grupo contém as falas de todos.

// deno-lint-ignore no-explicit-any
type Db = any;

export type ResearchCheck = { ok: true } | { ok: false; motivo: string };

export async function checkResearchAccess(admin: Db, userId: string, sessionId: string): Promise<ResearchCheck> {
  const { data: s } = await admin
    .from("virtual_patient_sessions")
    .select("id, class_virtual_patient_id, group_id, research_consent")
    .eq("id", sessionId)
    .maybeSingle();
  if (!s) return { ok: false, motivo: "sessão não encontrada" };

  // Dono da turma ou admin
  let autorizado = false;
  if (s.class_virtual_patient_id) {
    const { data: cvp } = await admin
      .from("class_virtual_patients").select("class_id").eq("id", s.class_virtual_patient_id).maybeSingle();
    if (cvp?.class_id) {
      const { data: turma } = await admin.from("classes").select("user_id").eq("id", cvp.class_id).maybeSingle();
      autorizado = turma?.user_id === userId;
    }
  }
  if (!autorizado) {
    const { data: ehAdmin } = await admin.rpc("has_role", { _user_id: userId, _role: "admin" });
    autorizado = ehAdmin === true;
  }
  if (!autorizado) return { ok: false, motivo: "sessão não autorizada" };

  // Consentimento do próprio aluno
  if (s.research_consent !== true) {
    return { ok: false, motivo: s.research_consent === false ? "estudante recusou o uso em pesquisa" : "estudante ainda não respondeu ao consentimento" };
  }

  // Recusa de qualquer integrante do grupo exclui a sessão
  if (s.group_id) {
    const { data: recusas } = await admin
      .from("virtual_patient_sessions")
      .select("id")
      .eq("class_virtual_patient_id", s.class_virtual_patient_id)
      .eq("group_id", s.group_id)
      .eq("research_consent", false)
      .limit(1);
    if (recusas && recusas.length > 0) return { ok: false, motivo: "um integrante do grupo recusou o uso em pesquisa" };
  }
  return { ok: true };
}
