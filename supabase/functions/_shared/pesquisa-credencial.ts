// Identifica o aluno de qualquer módulo da pesquisa (PIN da sala + e-mail) e descobre a turma dele.
// Cada módulo tem a sua sala e o seu PIN; a turma vem do vínculo de atividade (class_activity_links) ou, no
// Paciente Virtual, da própria sala. O e-mail precisa estar na lista da turma.

// deno-lint-ignore no-explicit-any
type Db = any;

export const normEmail = (e: unknown) => (typeof e === "string" ? e.trim().toLowerCase() : "");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const MODULOS_PESQUISA = ["vp", "anamnese", "soap", "recon", "doc", "juri"] as const;
export type ModuloPesquisa = typeof MODULOS_PESQUISA[number];
// A prova também pergunta o termo, mas não tem escalas pré e pós: por isso fica fora de MODULOS_PESQUISA (que vale para instrumentos).
// A vinheta (estudo E6) também tem credencial própria: código da turma no projeto + e-mail. Não é módulo de instrumento.
export const MODULOS_CREDENCIAL: readonly string[] = [...MODULOS_PESQUISA, "prova", "vinheta"];

// Tipo de vínculo da sala com a turma, por módulo
const VINCULO: Record<string, string> = {
  anamnese: "simulation_anamnese", soap: "simulation_soap", recon: "simulation_reconciliation",
  doc: "simulation_documentation", juri: "mock_trial",
};
// Tabela da sala e dos participantes, por módulo (sala com access_code em minúsculas)
const SALAS: Record<string, { sala: string; part: string; deleted: boolean }> = {
  anamnese: { sala: "simulation_rooms", part: "simulation_participants", deleted: true },
  soap: { sala: "soap_rooms", part: "soap_participants", deleted: true },
  recon: { sala: "reconciliation_rooms", part: "reconciliation_participants", deleted: true },
  doc: { sala: "documentation_rooms", part: "documentation_participants", deleted: true },
};

// Na vinheta, salaId é o id do PROJETO (o código da turma identifica projeto e turma de uma vez).
export interface AlunoPesquisa { classId: string; email: string; modulo: ModuloPesquisa | "prova" | "vinheta"; salaId: string }

/** Turma de uma sala: a vinculada em que o e-mail consta na lista. */
export async function turmaDaSala(db: Db, modulo: string, salaId: string, email: string): Promise<string | null> {
  const tipo = VINCULO[modulo];
  if (!tipo) return null;
  const { data: links } = await db.from("class_activity_links").select("class_id").eq("activity_type", tipo).eq("activity_id", salaId);
  const ids = [...new Set<string>((links || []).map((l: any) => l.class_id))];
  if (!ids.length) return null;
  const { data: est } = await db.from("class_students").select("class_id, student_email").in("class_id", ids);
  const dele = (est || []).find((s: any) => normEmail(s.student_email) === email);
  return dele ? dele.class_id : null;
}

/** Confere PIN e e-mail do módulo e devolve a turma. Null se a credencial não vale. */
export async function identificarAluno(db: Db, b: any): Promise<AlunoPesquisa | null> {
  const email = normEmail(b.email);
  const modulo = String(b.modulo || "vp") as ModuloPesquisa | "prova" | "vinheta";
  if (!email || !MODULOS_CREDENCIAL.includes(modulo)) return null;

  // Vinheta: o código da turma (gerado pelo administrador) acha o projeto e a turma; o e-mail precisa estar na lista da turma.
  if (modulo === "vinheta") {
    const codigo = typeof b.pin === "string" ? b.pin.trim().toUpperCase() : "";
    if (!/^[A-Z0-9]{8}$/.test(codigo)) return null; // o código é gerado em maiúsculas; igualdade exata, sem curinga
    const { data: vinc } = await db.from("research_project_classes").select("project_id, class_id").eq("vinheta_code", codigo).limit(1);
    const v = vinc?.[0];
    if (!v) return null;
    const { data: turma } = await db.from("class_students").select("student_email").eq("class_id", v.class_id);
    if (!(turma || []).some((s: any) => normEmail(s.student_email) === email)) return null;
    return { classId: v.class_id, email, modulo, salaId: v.project_id };
  }

  // Prova: a credencial é a sessão da prova do próprio aluno (id sigiloso) e o e-mail dela. A turma vem da prova.
  if (modulo === "prova") {
    if (typeof b.session_id !== "string" || !UUID.test(b.session_id)) return null;
    const { data: s } = await db.from("exam_sessions").select("id, student_email, exam_publications(exam_id, exams(class_id))").eq("id", b.session_id).maybeSingle();
    if (!s || normEmail(s.student_email) !== email) return null;
    const pub = Array.isArray(s.exam_publications) ? s.exam_publications[0] : s.exam_publications;
    const exam = Array.isArray(pub?.exams) ? pub.exams[0] : pub?.exams;
    return exam?.class_id ? { classId: exam.class_id, email, modulo, salaId: pub.exam_id } : null;
  }
  const pin = typeof b.pin === "string" ? b.pin.trim() : "";
  if (pin.length < 4) return null;

  if (modulo === "vp") {
    if (typeof b.cvp_id !== "string" || !UUID.test(b.cvp_id)) return null;
    const { data: cvp } = await db.from("class_virtual_patients").select("id, class_id, access_code").eq("id", b.cvp_id).maybeSingle();
    if (!cvp || String(cvp.access_code || "").trim().toLowerCase() !== pin.toLowerCase()) return null;
    const { data: turma } = await db.from("class_students").select("student_email").eq("class_id", cvp.class_id);
    if (!(turma || []).some((s: any) => normEmail(s.student_email) === email)) return null;
    return { classId: cvp.class_id, email, modulo, salaId: cvp.id };
  }

  if (modulo === "juri") {
    const { data: juris } = await db.from("mock_trials").select("id, access_code").eq("access_code", pin).limit(1);
    const juri = juris?.[0];
    if (!juri) return null;
    const { data: gs } = await db.from("mock_trial_groups").select("id").eq("mock_trial_id", juri.id);
    const gIds = (gs || []).map((g: any) => g.id);
    if (!gIds.length) return null;
    const { data: alunos } = await db.from("mock_trial_students").select("student_email").in("group_id", gIds);
    if (!(alunos || []).some((a: any) => normEmail(a.student_email) === email)) return null;
    const classId = await turmaDaSala(db, modulo, juri.id, email);
    return classId ? { classId, email, modulo, salaId: juri.id } : null;
  }

  const cfg = SALAS[modulo];
  const { data: salas } = await db.from(cfg.sala).select("id").eq("access_code", pin.toLowerCase()).is("deleted_at", null).limit(1);
  const sala = salas?.[0];
  if (!sala) return null;
  const { data: part } = await db.from(cfg.part).select("student_email").eq("room_id", sala.id);
  if (!(part || []).some((p: any) => normEmail(p.student_email) === email)) return null;
  const classId = await turmaDaSala(db, modulo, sala.id, email);
  return classId ? { classId, email, modulo, salaId: sala.id } : null;
}
