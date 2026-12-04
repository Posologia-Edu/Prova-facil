import { supabase } from "@/integrations/supabase/client";

// Duplicar uma sala de SOAP, Reconciliação ou Documentação, inclusive a v2: a cópia leva a versão, os casos com dossiê,
// as tabelas privadas (prescrição, gabarito, conciliação de referência), as configurações e os participantes com os vínculos.
// Usada pelo hub de Simulações e pelas páginas de salas, para as duas telas copiarem a mesma coisa.

const db: any = supabase;
const emailNorm = (e: unknown) => (typeof e === "string" ? e.trim().toLowerCase() : "");

/** Espelhos por caso: as respostas vêm indexadas pelo id do caso antigo; passam a usar o id do caso novo. */
function remapearEspelho(content: any, mapa: Record<string, string>) {
  if (!content || typeof content !== "object" || Array.isArray(content) || !content.case_answers) return content;
  const novas: Record<string, any> = {};
  for (const [antigo, valor] of Object.entries(content.case_answers as Record<string, any>)) novas[mapa[antigo] || antigo] = valor;
  return { ...content, case_answers: novas };
}

const TIPOS_ESPELHO = ["answer_key", "referral_answer_key", "medication_answer_key"];

export async function duplicarSalaSoap(original: any, userId: string) {
  const { data: nova, error } = await db.from("soap_rooms").insert({
    user_id: userId,
    title: `${original.title} (cópia)`,
    description: original.description,
    anamnesis_room_id: original.anamnesis_room_id,
    ...(original.schema_version === 2 ? { schema_version: 2 } : {}),
  }).select().single();
  if (error) throw error;
  try {

    const { data: forms } = await db.from("soap_forms").select("*").eq("room_id", original.id);
    if (forms?.length) {
      const { error: e } = await db.from("soap_forms").insert(forms.map((f: any) => ({ room_id: nova.id, title: f.title, form_type: f.form_type, content_json: f.content_json })));
      if (e) throw e;
    }
    const { data: partes } = await db.from("soap_participants").select("*").eq("room_id", original.id);
    if (partes?.length) {
      const { error: e } = await db.from("soap_participants").insert(partes.map((p: any) => ({
        room_id: nova.id, student_name: p.student_name, student_email: emailNorm(p.student_email), pair_index: p.pair_index, pair_position: p.pair_position,
        participant_role: p.participant_role, anamnesis_participant_id: p.anamnesis_participant_id ?? null,
      })));
      if (e) throw e;
    }
    return nova;
  } catch (e) {
    // Cópia pela metade (sem casos, gabarito ou alunos) é pior que nenhuma: apaga a sala nova.
    await db.from("soap_rooms").delete().eq("id", nova.id);
    throw e;
  }
}

export async function duplicarSalaReconciliacao(original: any, userId: string) {
  const v2 = original.schema_version === 2;
  const { data: nova, error } = await db.from("reconciliation_rooms").insert({
    user_id: userId,
    title: `${original.title} (cópia)`,
    description: original.description,
    soap_room_id: original.soap_room_id,
    ...(v2 ? { schema_version: 2 } : {}),
    ...(original.tempo_etapa_min != null ? { tempo_etapa_min: original.tempo_etapa_min } : {}),
  }).select().single();
  if (error) throw error;
  try {

    const mapa: Record<string, string> = {};
    const { data: casos } = await db.from("reconciliation_clinical_cases").select("*").eq("room_id", original.id).order("position", { ascending: true });
    if (casos?.length) {
      // Um por vez: o id novo de cada caso é conhecido sem depender da ordem de retorno de um insert em lote.
      for (const c of casos) {
        const { data: novo, error: e } = await db.from("reconciliation_clinical_cases")
          .insert({ room_id: nova.id, title: c.title, content: c.content, position: c.position, caso_json: c.caso_json ?? null }).select("id").single();
        if (e) throw e;
        mapa[c.id] = novo.id;
      }
      if (v2) {
        const { data: privados } = await db.from("reconciliation_v2_privado").select("*").eq("room_id", original.id);
        const linhas = (privados || []).filter((x: any) => mapa[x.case_id]).map((x: any) => ({ case_id: mapa[x.case_id], room_id: nova.id, prescricao: x.prescricao, gabarito: x.gabarito }));
        if (linhas.length) { const { error: e2 } = await db.from("reconciliation_v2_privado").insert(linhas); if (e2) throw e2; }
      }
    }
    const { data: forms } = await db.from("reconciliation_forms").select("*").eq("room_id", original.id);
    if (forms?.length) {
      const { error: e } = await db.from("reconciliation_forms").insert(forms.map((f: any) => ({
        room_id: nova.id, title: f.title, form_type: f.form_type, content_json: TIPOS_ESPELHO.includes(f.form_type) ? remapearEspelho(f.content_json, mapa) : f.content_json,
      })));
      if (e) throw e;
    }
    const { data: partes } = await db.from("reconciliation_participants").select("*").eq("room_id", original.id);
    if (partes?.length) {
      const { error: e } = await db.from("reconciliation_participants").insert(partes.map((p: any) => ({
        room_id: nova.id, student_name: p.student_name, student_email: emailNorm(p.student_email), pair_index: p.pair_index, pair_position: p.pair_position,
        participant_role: p.participant_role, soap_participant_id: p.soap_participant_id ?? null,
      })));
      if (e) throw e;
    }
    return nova;
  } catch (e) {
    // Cópia pela metade (sem casos, gabarito ou alunos) é pior que nenhuma: apaga a sala nova.
    await db.from("reconciliation_rooms").delete().eq("id", nova.id);
    throw e;
  }
}

export async function duplicarSalaDocumentacao(original: any, userId: string) {
  const v2 = original.schema_version === 2;
  const { data: nova, error } = await db.from("documentation_rooms").insert({
    user_id: userId,
    title: `${original.title} (cópia)`,
    description: original.description,
    reconciliation_room_id: original.reconciliation_room_id,
    ...(v2 ? {
      schema_version: 2,
      base_conciliacao: original.base_conciliacao ?? "validada",
      tempo_sugerido_min: original.tempo_sugerido_min ?? null,
      usa_paciente: !!original.usa_paciente,
      documentos_extra: Array.isArray(original.documentos_extra) ? original.documentos_extra : [],
    } : {}),
  }).select().single();
  if (error) throw error;
  try {

    const mapa: Record<string, string> = {};
    const { data: casos } = await db.from("documentation_clinical_cases").select("*").eq("room_id", original.id).order("position", { ascending: true });
    if (casos?.length) {
      for (const c of casos) {
        const { data: novo, error: e } = await db.from("documentation_clinical_cases")
          .insert({ room_id: nova.id, reconciliation_case_id: c.reconciliation_case_id, title: c.title, content: c.content, position: c.position, caso_json: c.caso_json ?? null }).select("id").single();
        if (e) throw e;
        mapa[c.id] = novo.id;
      }
      if (v2) {
        const { data: privados } = await db.from("documentation_v2_privado").select("*").eq("room_id", original.id);
        const linhas = (privados || []).filter((x: any) => mapa[x.case_id]).map((x: any) => ({ case_id: mapa[x.case_id], room_id: nova.id, referencia: x.referencia, gabarito: x.gabarito }));
        if (linhas.length) { const { error: e2 } = await db.from("documentation_v2_privado").insert(linhas); if (e2) throw e2; }
      }
    }
    const { data: forms } = await db.from("documentation_forms").select("*").eq("room_id", original.id);
    if (forms?.length) {
      const { error: e } = await db.from("documentation_forms").insert(forms.map((f: any) => ({
        room_id: nova.id, title: f.title, form_type: f.form_type, content_json: TIPOS_ESPELHO.includes(f.form_type) ? remapearEspelho(f.content_json, mapa) : f.content_json,
      })));
      if (e) throw e;
    }
    const { data: partes } = await db.from("documentation_participants").select("*").eq("room_id", original.id);
    if (partes?.length) {
      const { error: e } = await db.from("documentation_participants").insert(partes.map((p: any) => ({
        room_id: nova.id, student_name: p.student_name, student_email: emailNorm(p.student_email), pair_index: p.pair_index, pair_position: p.pair_position,
        participant_role: p.participant_role, reconciliation_participant_id: p.reconciliation_participant_id ?? null,
        paciente_reserva: !!p.paciente_reserva, caso_reserva_id: p.caso_reserva_id ? (mapa[p.caso_reserva_id] ?? null) : null,
      })));
      if (e) throw e;
    }
    return nova;
  } catch (e) {
    // Cópia pela metade (sem casos, gabarito ou alunos) é pior que nenhuma: apaga a sala nova.
    await db.from("documentation_rooms").delete().eq("id", nova.id);
    throw e;
  }
}
