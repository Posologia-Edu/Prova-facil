// Descobre qual PACIENTE VIRTUAL um aluno atendeu na anamnese, a partir do vínculo com o SOAP.
// Cadeia: participante do SOAP → registro na anamnese → rodada → paciente da mesma dupla → índice do caso
// → roteiro (source_vp_id) → paciente virtual. Mesma lógica de grade-soap-v2, em forma reutilizável.
// Só vale se o paciente virtual for do mesmo professor (ownerId).

const norm = (s: unknown) =>
  String(s ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();

export type PacienteDoSoap = { vpId: string | null; nome: string | null };

/**
 * O REGISTRO da anamnese do aluno: a última resposta enviada de um formulário de registro (anamnesis ou standard).
 * Ignora as fichas de observador, de colega e do professor, que o mesmo aluno também envia em outras rodadas.
 */
export async function registroDaAnamnese(db: any, anamPid: string, simRoomId: string): Promise<{ form_id: string; answers_json: any; round_id: string } | null> {
  const { data: forms } = await db.from("simulation_forms").select("id").eq("room_id", simRoomId).in("form_type", ["anamnesis", "standard"]);
  const ids = (forms || []).map((f: any) => f.id);
  if (!ids.length) return null;
  const { data: rs } = await db.from("simulation_responses").select("form_id, answers_json, round_id")
    .eq("participant_id", anamPid).in("form_id", ids).not("submitted_at", "is", null).order("submitted_at", { ascending: false }).limit(1);
  return rs?.[0] || null;
}

/**
 * Índice do caso que o aluno atendeu naquela rodada: o do paciente da dupla; no modo individual, o da própria atribuição.
 * Sem esse dado, só vale o caso 0 se a sala tem um único caso. Nunca chuta o caso 0 entre vários.
 */
export function indiceDoCaso(prof: any, pac: any, totalDeCasos: number): number | null {
  const idx = pac?.case_index ?? prof?.case_index ?? null;
  if (idx !== null && idx !== undefined) return Number(idx);
  return totalDeCasos === 1 ? 0 : null;
}

export async function pacienteVirtualDoSoap(db: any, soapParticipantId: string | null | undefined, ownerId: string | null | undefined): Promise<PacienteDoSoap> {
  const vazio: PacienteDoSoap = { vpId: null, nome: null };
  if (!soapParticipantId || !ownerId) return vazio;

  const { data: sp } = await db.from("soap_participants")
    .select("room_id, student_email, anamnesis_participant_id").eq("id", soapParticipantId).maybeSingle();
  if (!sp) return vazio;

  let anamPid: string | null = sp.anamnesis_participant_id || null;
  if (!anamPid && sp.student_email) {
    const { data: sala } = await db.from("soap_rooms").select("anamnesis_room_id").eq("id", sp.room_id).maybeSingle();
    if (sala?.anamnesis_room_id) {
      const { data: porEmail } = await db.from("simulation_participants").select("id")
        .eq("room_id", sala.anamnesis_room_id).ilike("student_email", String(sp.student_email).trim()).limit(1);
      anamPid = porEmail?.[0]?.id || null;
    }
  }
  if (!anamPid) return vazio;

  const { data: part } = await db.from("simulation_participants").select("room_id").eq("id", anamPid).maybeSingle();
  const simRoomId: string | null = part?.room_id || null;
  if (!simRoomId) return vazio;
  const registro = await registroDaAnamnese(db, anamPid, simRoomId);
  const roundId: string | null = registro?.round_id || null;
  if (!roundId) return vazio;

  const { data: ass } = await db.from("simulation_round_assignments")
    .select("participant_id, assigned_role, pair_index, case_index").eq("round_id", roundId);
  const prof = (ass || []).find((a: any) => a.participant_id === anamPid);
  const pac = prof ? (ass || []).find((a: any) => a.assigned_role === "patient" && a.pair_index === prof.pair_index) : null;
  const { data: ps } = await db.from("simulation_forms").select("content_json")
    .eq("room_id", simRoomId).eq("form_type", "patient_script").limit(1);
  const cases = (ps?.[0]?.content_json as any)?.[0]?.cases;
  const idxCaso = Array.isArray(cases) && cases.length ? indiceDoCaso(prof, pac, cases.length) : null;
  const caso = idxCaso === null ? null : cases[idxCaso] || null;
  if (!caso) return vazio;

  if (caso.source_vp_id) {
    const { data: vp } = await db.from("custom_virtual_patients").select("id, name, user_id").eq("id", caso.source_vp_id).maybeSingle();
    if (vp && vp.user_id === ownerId) return { vpId: vp.id, nome: vp.name };
  }
  // Casos aplicados antes de guardarmos a origem: procura por nome e idade entre os pacientes do professor.
  const alvo = caso.roteiro?.identidade;
  if (alvo?.nome) {
    const { data: vps } = await db.from("custom_virtual_patients").select("id, name, case_data")
      .eq("user_id", ownerId).eq("is_legacy", false).is("deleted_at", null);
    const achado = (vps || []).find((v: any) => {
      const id = v.case_data?.nucleo?.identidade;
      return id && norm(id.nome) === norm(alvo.nome) && Number(id.idade) === Number(alvo.idade);
    });
    if (achado) return { vpId: achado.id, nome: achado.name };
  }
  return vazio;
}
