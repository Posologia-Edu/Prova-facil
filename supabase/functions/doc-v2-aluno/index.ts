// Documentação v2, lado do ALUNO. O aluno se identifica com o PIN da sala e o próprio e-mail.
// Ações:
//  - "estado": devolve o caso da dupla (dossiê derivado da Reconciliação v2), a conciliação de referência (a base do trabalho:
//              o que o paciente deve usar depois da transição) e, se já enviada, as respostas.
//  - "enviar": grava e trava as respostas da dupla (os quatro documentos) e marca a dupla como concluída.
// O gabarito (documentation_v2_privado.gabarito) NUNCA sai daqui. A conciliação de referência é entrada do aluno, não gabarito.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { adminClient, forbidden } from "../_shared/auth-guard.ts";
import { registrarEvento } from "../_shared/pesquisa-evento.ts";
import { STATUS_LEITURA, acharAluno, salaAceitaEnvio, MSG_SALA_ENCERRADA } from "../_shared/aluno-sala.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const DOCUMENTOS = ["encaminhamento", "intervencao", "cartao", "plano"];

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const { action, access_code, email, respostas } = await req.json();
    if (!["estado", "enviar"].includes(action)) return json({ error: "Ação inválida" }, 400);
    if (typeof access_code !== "string" || access_code.trim().length < 4 || typeof email !== "string" || !email.trim()) return json({ error: "Dados incompletos" }, 400);

    const db = adminClient();
    const { data: sala } = await db.from("documentation_rooms")
      .select("id, title, status, schema_version, base_conciliacao, tempo_sugerido_min, usa_paciente, documentos_extra, reconciliation_room_id")
      .eq("access_code", access_code.trim().toLowerCase()).is("deleted_at", null).in("status", STATUS_LEITURA).maybeSingle();
    if (!sala || sala.schema_version !== 2) return forbidden(corsHeaders);

    const { data: todos } = await db.from("documentation_participants")
      .select("id, student_name, student_email, pair_index, pair_position, status, paciente_reserva, caso_reserva_id, reconciliation_participant_id").eq("room_id", sala.id).eq("participant_role", "student");
    const alvo = email.trim().toLowerCase();
    const eu: any = acharAluno(todos as any[], alvo);
    if (!eu) return forbidden(corsHeaders);
    if (eu.pair_index < 0) return json({ error: "Você ainda não está em uma dupla. Avise o professor." }, 409);
    // Sala encerrada: dá para ler (estado), não para enviar.
    if (action === "enviar" && !salaAceitaEnvio(sala)) return json({ error: MSG_SALA_ENCERRADA }, 409);

    const parceiroRow = eu.pair_position !== "S" ? (todos || []).find((p: any) => p.id !== eu.id && p.pair_index === eu.pair_index) : null;

    const { data: casos } = await db.from("documentation_clinical_cases")
      .select("id, title, caso_json, position, reconciliation_case_id").eq("room_id", sala.id).order("position", { ascending: true });
    const lista = (casos || []).filter((c: any) => c.caso_json);
    if (!lista.length) return json({ error: "A sala não tem caso v2 cadastrado." }, 409);

    const { data: resp } = await db.from("documentation_v2_respostas")
      .select("id, clinical_case_id, respostas, submitted_at, aconselhamento_concluido_at").eq("room_id", sala.id).eq("pair_index", eu.pair_index).maybeSingle();
    // Qual é o caso da dupla, em ordem:
    //  1) o gravado na resposta (não muda no meio do caminho);
    //  2) o paciente reserva que o professor escolheu (aluno que faltou à Reconciliação);
    //  3) o MESMO paciente que a dupla trabalhou na Reconciliação (o caso gravado na resposta de lá);
    //  4) rodízio pelo índice da dupla.
    let origemCaso: "resposta" | "reserva" | "reconciliacao" | "rodizio" = "rodizio";
    let caso: any = resp?.clinical_case_id ? lista.find((c: any) => c.id === resp.clinical_case_id) : null;
    if (caso) origemCaso = "resposta";
    if (!caso && eu.caso_reserva_id) { caso = lista.find((c: any) => c.id === eu.caso_reserva_id) || null; if (caso) origemCaso = "reserva"; }
    if (!caso && !eu.paciente_reserva && eu.reconciliation_participant_id && sala.reconciliation_room_id) {
      const { data: rp } = await db.from("reconciliation_participants").select("pair_index").eq("id", eu.reconciliation_participant_id).maybeSingle();
      if (rp && rp.pair_index >= 0) {
        const { data: rr } = await db.from("reconciliation_responses").select("clinical_case_id")
          .eq("room_id", sala.reconciliation_room_id).eq("pair_index", rp.pair_index).maybeSingle();
        if (rr?.clinical_case_id) { caso = lista.find((c: any) => c.reconciliation_case_id === rr.clinical_case_id) || null; if (caso) origemCaso = "reconciliacao"; }
      }
    }
    if (!caso) caso = lista[eu.pair_index % lista.length];

    // Fixa o caso no PRIMEIRO acesso: a dupla vê um paciente e o envio grava esse mesmo paciente, mesmo que o professor
    // importe ou apague casos, ou a Reconciliação da dupla mude, no meio do trabalho. A linha nasce sem envio (submitted_at nulo).
    if (!resp && action === "estado" && salaAceitaEnvio(sala)) {
      const { error: errFixar } = await db.from("documentation_v2_respostas").insert({ room_id: sala.id, pair_index: eu.pair_index, clinical_case_id: caso.id });
      if (errFixar && (errFixar as any).code === "23505") {
        // O parceiro abriu ao mesmo tempo e já fixou: vale o caso dele.
        const { data: ja } = await db.from("documentation_v2_respostas").select("clinical_case_id").eq("room_id", sala.id).eq("pair_index", eu.pair_index).maybeSingle();
        const fixado = ja?.clinical_case_id ? lista.find((c: any) => c.id === ja.clinical_case_id) : null;
        if (fixado) { caso = fixado; origemCaso = "resposta"; }
      }
    }

    if (action === "estado") {
      const { data: priv } = await db.from("documentation_v2_privado").select("referencia").eq("case_id", caso.id).maybeSingle();
      return json({
        sala: { id: sala.id, titulo: sala.title, tempo_sugerido_min: sala.tempo_sugerido_min },
        participante: { id: eu.id, nome: eu.student_name, pair_index: eu.pair_index, pair_position: eu.pair_position },
        // Aluno que faltou à Reconciliação: o caso é um paciente do sistema, escolhido pelo professor.
        paciente_reserva: !!eu.paciente_reserva,
        // De onde veio o caso: "reconciliacao" = o mesmo paciente que a dupla trabalhou na Reconciliação.
        origem_caso: origemCaso,
        parceiro: parceiroRow ? { nome: parceiroRow.student_name } : null,
        caso: { id: caso.id, titulo: caso.title, caso_json: caso.caso_json },
        referencia: Array.isArray(priv?.referencia) ? priv!.referencia : [],
        enviada: !!resp?.submitted_at,
        respostas: resp?.submitted_at ? resp.respostas : null,
        // Com o paciente virtual, a atividade só termina depois do aconselhamento (conversa encerrada + checklist do observador).
        usa_paciente: !!sala.usa_paciente,
        // Documentos extras ativos na sala (a ocorrência de cada um vem em caso.caso_json.ocorrencias).
        extras: Array.isArray(sala.documentos_extra) ? sala.documentos_extra : [],
        aconselhamento_concluido: !!resp?.aconselhamento_concluido_at,
      });
    }

    // enviar
    if (resp?.submitted_at) return json({ error: "A resposta desta dupla já foi enviada." }, 409);
    if (!respostas || typeof respostas !== "object" || Array.isArray(respostas)) return json({ error: "Respostas inválidas" }, 400);
    if (JSON.stringify(respostas).length > 300_000) return json({ error: "Resposta grande demais" }, 413);
    // Guarda só os documentos conhecidos.
    const limpas: Record<string, unknown> = {};
    for (const d of DOCUMENTOS) if (d in respostas) limpas[d] = respostas[d];
    // Documentos extras: só os que a sala ativou, e cada um como objeto.
    if (respostas.extras && typeof respostas.extras === "object" && !Array.isArray(respostas.extras)) {
      const ativos: string[] = Array.isArray(sala.documentos_extra) ? sala.documentos_extra : [];
      const extras: Record<string, unknown> = {};
      for (const id of ativos) {
        const v = (respostas.extras as Record<string, unknown>)[id];
        if (v && typeof v === "object" && !Array.isArray(v)) extras[id] = v;
      }
      limpas.extras = extras;
    }

    const agora = new Date().toISOString();
    if (resp) {
      const { error } = await db.from("documentation_v2_respostas").update({ respostas: limpas, submitted_at: agora, updated_at: agora, clinical_case_id: caso.id }).eq("id", resp.id);
      if (error) return json({ error: error.message }, 500);
    } else {
      const { error } = await db.from("documentation_v2_respostas").insert({
        room_id: sala.id, pair_index: eu.pair_index, clinical_case_id: caso.id, respostas: limpas, submitted_at: agora,
      });
      if (error) return json({ error: error.message }, 500);
    }
    // Com o paciente virtual, a dupla só fica "concluída" quando o aconselhamento terminar (função doc-v2-paciente).
    if (!sala.usa_paciente) await db.from("documentation_participants").update({ status: "done" }).eq("room_id", sala.id).eq("pair_index", eu.pair_index);
    await registrarEvento(db, {
      modulo: "doc", salaId: sala.id, email: alvo, evento: "enviar", refType: "documentation_room", refId: sala.id, tamanho: JSON.stringify(limpas).length,
      grupoEmails: (todos as any[]).filter((p: any) => p.pair_index === eu.pair_index && p.pair_index >= 0).map((p: any) => p.student_email),
    });
    return json({ ok: true });
  } catch (e) {
    console.error("doc-v2-aluno error:", e);
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido" }, 500);
  }
});
