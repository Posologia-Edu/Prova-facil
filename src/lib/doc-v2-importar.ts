import { supabase } from "@/integrations/supabase/client";
import { derivarReferencia } from "@/lib/doc-v2";

export type ResultadoImportacao = { casos: number; atualizados: number; alunos: number; conflitos: number };

/**
 * Documentação v2: traz da Reconciliação v2 as duplas completas (individuais também), os casos com dossiê v2 e, para cada caso,
 * a conciliação de referência derivada (rascunho que o professor revisa na sala). Pode rodar de novo sem duplicar nada:
 *  - caso que já veio SEM dossiê (importado pelo botão da v1) é atualizado para o dossiê v2;
 *  - caso que ainda não existe na sala é criado;
 *  - aluno que já está na sala é pulado, e o que cairia numa dupla já ocupada por outra pessoa é contado em `conflitos`.
 */
export async function sincronizarDaReconV2(docRoomId: string, reconRoomId: string): Promise<ResultadoImportacao> {
  const db: any = supabase;
  const out: ResultadoImportacao = { casos: 0, atualizados: 0, alunos: 0, conflitos: 0 };

  // ---- alunos: só duplas completas ----
  const { data: partes } = await db.from("reconciliation_participants").select("*").eq("room_id", reconRoomId).eq("participant_role", "student");
  const { data: jaAlunos } = await db.from("documentation_participants").select("reconciliation_participant_id, student_email, pair_index, paciente_reserva").eq("room_id", docRoomId).eq("participant_role", "student");
  const porDupla = new Map<number, any[]>();
  for (const p of partes || []) if (p.pair_index >= 0) porDupla.set(p.pair_index, [...(porDupla.get(p.pair_index) || []), p]);
  const completas = [...porDupla.values()].filter((g) => g.length === 2 || (g.length === 1 && g[0].pair_position === "S")).flat();
  const idsJa = new Set((jaAlunos || []).map((a: any) => a.reconciliation_participant_id).filter(Boolean));
  const emailsJa = new Set((jaAlunos || []).map((a: any) => (a.student_email || "").trim().toLowerCase()).filter(Boolean));
  const indicesOcupados = new Set((jaAlunos || []).map((a: any) => a.pair_index));
  const novosAlunos: any[] = [];
  for (const rp of completas) {
    if (idsJa.has(rp.id) || emailsJa.has((rp.student_email || "").trim().toLowerCase())) continue;
    // Dupla já ocupada na sala por alguém que não veio desta Reconciliação (ex.: aluno com paciente reserva).
    // "Outro" = quem ocupa a dupla sem ter vindo desta importação: o aluno com paciente reserva também guarda o id da Reconciliação.
    const ocupadoPorOutro = indicesOcupados.has(rp.pair_index) && !(jaAlunos || []).some((a: any) => a.pair_index === rp.pair_index && a.reconciliation_participant_id && !a.paciente_reserva);
    if (ocupadoPorOutro) { out.conflitos++; continue; }
    novosAlunos.push({
      room_id: docRoomId, student_name: rp.student_name, student_email: (rp.student_email || "").trim().toLowerCase(), pair_index: rp.pair_index,
      pair_position: rp.pair_position, reconciliation_participant_id: rp.id, participant_role: "student",
    });
  }
  if (novosAlunos.length) {
    const { error } = await db.from("documentation_participants").insert(novosAlunos);
    if (error) throw error;
    out.alunos = novosAlunos.length;
  }

  // ---- casos com dossiê v2 ----
  const { data: casosRecon } = await db.from("reconciliation_clinical_cases").select("*").eq("room_id", reconRoomId).order("position", { ascending: true });
  const v2 = (casosRecon || []).filter((c: any) => c.caso_json);
  if (!v2.length) return out;
  const { data: casosDoc } = await db.from("documentation_clinical_cases").select("id, reconciliation_case_id, caso_json").eq("room_id", docRoomId);
  const porOrigem = new Map<string, any>((casosDoc || []).filter((c: any) => c.reconciliation_case_id).map((c: any) => [c.reconciliation_case_id, c]));
  const docIds: { docId: string; reconId: string }[] = [];

  const novos = v2.filter((rc: any) => !porOrigem.has(rc.id));
  const atualizar = v2.filter((rc: any) => porOrigem.has(rc.id) && !porOrigem.get(rc.id).caso_json);
  for (const rc of v2) { const ex = porOrigem.get(rc.id); if (ex) docIds.push({ docId: ex.id, reconId: rc.id }); }
  for (const rc of atualizar) {
    const { error } = await db.from("documentation_clinical_cases").update({ caso_json: rc.caso_json, title: rc.title, content: "" }).eq("id", porOrigem.get(rc.id).id);
    if (error) throw error;
    out.atualizados++;
  }
  if (novos.length) {
    const base = (casosDoc || []).length;
    const { data: criados, error } = await db.from("documentation_clinical_cases").insert(novos.map((rc: any, i: number) => ({
      room_id: docRoomId, reconciliation_case_id: rc.id, title: rc.title, content: "", position: base + i, caso_json: rc.caso_json,
    }))).select("id, reconciliation_case_id");
    if (error) throw error;
    for (const n of criados || []) docIds.push({ docId: n.id, reconId: n.reconciliation_case_id });
    out.casos = (criados || []).length;
  }

  // ---- conciliação de referência (tabela privada) dos casos que ainda não a têm ----
  const { data: privDoc } = await db.from("documentation_v2_privado").select("case_id").eq("room_id", docRoomId);
  const temPriv = new Set((privDoc || []).map((p: any) => p.case_id));
  const { data: privRecon } = await db.from("reconciliation_v2_privado").select("case_id, prescricao, gabarito").eq("room_id", reconRoomId);
  const porCasoRecon = new Map<string, any>(((privRecon as any[]) || []).map((p) => [p.case_id, p]));
  const linhas = docIds.filter((d) => !temPriv.has(d.docId)).map((d) => {
    const pv = porCasoRecon.get(d.reconId);
    const referencia = pv ? derivarReferencia(Array.isArray(pv.prescricao) ? pv.prescricao : [], Array.isArray(pv.gabarito?.discrepancias) ? pv.gabarito.discrepancias : []) : [];
    return { case_id: d.docId, room_id: docRoomId, referencia, gabarito: { discrepancias: pv?.gabarito?.discrepancias || [] } };
  });
  if (linhas.length) {
    const { error } = await db.from("documentation_v2_privado").insert(linhas);
    if (error) throw error;
  }
  return out;
}
