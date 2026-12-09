// Corretor por link pessoal (segunda professora), lote 4. Sem login: o token do link é a credencial (só o hash fica no banco).
// Ações: fila | item | gravar. Mostra só respostas dissertativas da SUBAMOSTRA COMUM de quem aceitou o termo, sem nome e sem nota
// nenhuma (nem da IA nem do docente), e grava só em research_correcoes (papel "segundo"). Nunca altera a nota real da prova.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { adminClient } from "../_shared/auth-guard.ts";
import { elegivelNoProjeto, normEmail, projetoColetando, termoVigente } from "../_shared/research-project.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const um = <T>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? v[0] ?? null : v ?? null);

// deno-lint-ignore no-explicit-any
type Db = any;

async function sha256Hex(texto: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function referencia(cj: Record<string, any>) {
  const out: { label: string; value: string }[] = [];
  if (typeof cj.expected_answer === "string" && cj.expected_answer.trim()) out.push({ label: "Resposta esperada", value: cj.expected_answer.trim() });
  if (typeof cj.answer_key === "string" && cj.answer_key.trim()) out.push({ label: "Espelho de correção", value: cj.answer_key.trim() });
  if (typeof cj.grading_criteria === "string" && cj.grading_criteria.trim()) out.push({ label: "Critérios de correção", value: cj.grading_criteria.trim() });
  return out;
}

/** Itens da subamostra comum elegíveis: dissertativa respondida, autor com aceite vigente. Em ordem estável. */
async function itensElegiveis(db: Db, projectId: string) {
  const termo = await termoVigente(db, projectId);
  if (!termo) return [];
  const { data: aceites } = await db.from("research_consents").select("student_email, decision, revoked_at").eq("project_id", projectId).eq("term_id", termo.id);
  const aceitou = new Set<string>((aceites || []).filter((c: any) => c.decision === "aceito" && !c.revoked_at).map((c: any) => normEmail(c.student_email)));
  if (!aceitou.size) return [];

  const { data: sorts } = await db.from("research_sorteios").select("id, ref_id, created_at")
    .eq("project_id", projectId).eq("module", "prova").eq("ref_table", "student_answers").eq("origem", "subamostra").order("created_at").limit(2000);
  if (!sorts?.length) return [];
  const { data: respostas } = await db.from("student_answers")
    .select("id, session_id, answer_text, max_points, question_bank(type, content_json)").in("id", sorts.map((s: any) => s.ref_id));
  const porId = new Map<string, any>((respostas || []).map((r: any) => [r.id, r]));
  const sessIds = [...new Set<string>((respostas || []).map((r: any) => r.session_id))];
  const { data: sess } = sessIds.length ? await db.from("exam_sessions").select("id, student_email").in("id", sessIds) : { data: [] };
  const emailDa = new Map<string, string>((sess || []).map((s: any) => [s.id, normEmail(s.student_email)]));

  const itens: { sorteio_id: string; resposta: any }[] = [];
  for (const s of sorts) {
    const r = porId.get(s.ref_id);
    if (!r || um(r.question_bank)?.type !== "open_ended" || !String(r.answer_text || "").trim()) continue;
    if (!aceitou.has(emailDa.get(r.session_id) || "")) continue;
    itens.push({ sorteio_id: s.id, resposta: r });
  }
  return itens;
}

// ---- Cadeia (SOAP, Reconciliação, Documentação) -------------------------------------------------------------------------
type ModCad = "soap" | "recon" | "doc";
const MODULOS_CAD: ModCad[] = ["soap", "recon", "doc"];
const REF_CAD: Record<ModCad, string> = { soap: "soap_responses", recon: "reconciliation_responses", doc: "documentation_v2_respostas" };
const IA_CAD: Record<ModCad, string> = { soap: "soap_v2", recon: "recon_v2", doc: "doc_v2" };
const PART_CAD: Record<"recon" | "doc", string> = { recon: "reconciliation_participants", doc: "documentation_participants" };
const NOME_CAD: Record<ModCad, string> = { soap: "SOAP", recon: "Reconciliação", doc: "Documentação" };

/**
 * Respostas da cadeia na subamostra comum que podem ir à segunda corretora: autor (ou a dupla inteira) aceitou o termo,
 * a atividade é posterior à aprovação do CEP e o texto de contexto que a IA recebeu foi guardado (é ele que a corretora lê).
 */
async function itensCadeia(db: Db, projectId: string) {
  const { data: sorts } = await db.from("research_sorteios").select("id, ref_id, module, class_id, created_at")
    .eq("project_id", projectId).in("module", MODULOS_CAD).eq("origem", "subamostra").order("created_at").limit(1500);
  if (!sorts?.length) return [];
  const itens: { sorteio_id: string; modulo: ModCad; ref_id: string }[] = [];
  for (const modulo of MODULOS_CAD) {
    const ss = sorts.filter((s: any) => s.module === modulo);
    if (!ss.length) continue;
    const ids = ss.map((s: any) => s.ref_id);
    const { data: resps } = await db.from(REF_CAD[modulo])
      .select(modulo === "soap" ? "id, room_id, participant_id, submitted_at" : "id, room_id, pair_index, submitted_at").in("id", ids);
    const porId = new Map<string, any>((resps || []).map((r: any) => [r.id, r]));
    const { data: comCtx } = await db.from("ai_outputs").select("ref_id").eq("module", IA_CAD[modulo]).in("ref_id", ids).not("output->>_contexto", "is", null);
    const temCtx = new Set<string>((comCtx || []).map((c: any) => c.ref_id));

    const emailsDe = new Map<string, string[]>();
    if (modulo === "soap") {
      const { data: ps } = await db.from("soap_participants").select("id, student_email").in("id", [...new Set<string>((resps || []).map((r: any) => r.participant_id))]);
      const e = new Map<string, string>((ps || []).map((p: any) => [p.id, normEmail(p.student_email)]));
      for (const r of resps || []) emailsDe.set(r.id, [e.get(r.participant_id) || ""].filter(Boolean));
    } else {
      const { data: ps } = await db.from(PART_CAD[modulo]).select("room_id, pair_index, student_email").in("room_id", [...new Set<string>((resps || []).map((r: any) => r.room_id))]);
      for (const r of resps || []) emailsDe.set(r.id, (ps || []).filter((p: any) => p.room_id === r.room_id && p.pair_index === r.pair_index).map((p: any) => normEmail(p.student_email)).filter(Boolean));
    }

    for (const s of ss) {
      const r = porId.get(s.ref_id);
      const emails = emailsDe.get(s.ref_id) || [];
      if (!r || !temCtx.has(s.ref_id) || !emails.length || !s.class_id) continue;
      const v = await elegivelNoProjeto(db, { projectId, classId: s.class_id, modulo, email: emails[0], atividadeEm: r.submitted_at || s.created_at, grupoEmails: emails });
      if (v.ok) itens.push({ sorteio_id: s.id, modulo, ref_id: s.ref_id });
    }
  }
  return itens;
}

/** Nota de 0 a 10 a partir das pontuações 0–4 por critério, pela mesma regra da sugestão da IA (peso x nota/4, critério N/A fora). */
function notaDosCriterios(criterios: any[], respostas: Record<string, number | "__na__">): number {
  let ganho = 0, maxTotal = 0, maxAplicavel = 0;
  for (const c of criterios) {
    const peso = Number(c.peso) || 0;
    maxTotal += peso;
    const n = respostas[String(c.id)];
    if (n === undefined || n === "__na__") continue;
    maxAplicavel += peso;
    ganho += (peso * Number(n)) / 4;
  }
  return maxAplicavel > 0 ? Math.round((ganho / maxAplicavel) * maxTotal * 100) / 100 : 0;
}

const AMOSTRA_FEEDBACK = 30; // por turma

/**
 * Rodadas da anamnese com feedback da IA sorteado, elegíveis para avaliação cega: o aluno-profissional aceitou o termo
 * e há texto bruto registrado. A amostra é aleatória e igual para todos os avaliadores (ordem por hash da semente do experimento),
 * até 30 por turma; o que o avaliador já avaliou continua na lista.
 */
async function itensFeedback(db: Db, projectId: string, corretorId: string) {
  const termo = await termoVigente(db, projectId);
  if (!termo) return [];
  const { data: aceites } = await db.from("research_consents").select("student_email, decision, revoked_at").eq("project_id", projectId).eq("term_id", termo.id);
  const aceitou = new Set<string>((aceites || []).filter((c: any) => c.decision === "aceito" && !c.revoked_at).map((c: any) => normEmail(c.student_email)));
  if (!aceitou.size) return [];

  const { data: sorts } = await db.from("research_sorteios").select("id, ref_id, class_id, experiment_id")
    .eq("project_id", projectId).eq("module", "anamnese").eq("ref_table", "simulation_rounds").limit(3000);
  if (!sorts?.length) return [];
  const { data: exps } = await db.from("research_experiments").select("id, seed").in("id", [...new Set<string>(sorts.map((s: any) => s.experiment_id))]);
  const semente = new Map<string, string>((exps || []).map((e: any) => [e.id, e.seed]));
  const rodadas = sorts.map((s: any) => s.ref_id);

  const { data: atrib } = await db.from("simulation_round_assignments").select("round_id, participant_id").eq("assigned_role", "professional").in("round_id", rodadas);
  const partIds = [...new Set<string>((atrib || []).map((a: any) => a.participant_id))];
  const { data: parts } = partIds.length ? await db.from("simulation_participants").select("id, student_email").in("id", partIds) : { data: [] };
  const emailPart = new Map<string, string>((parts || []).map((p: any) => [p.id, normEmail(p.student_email)]));
  const emailRodada = new Map<string, string>((atrib || []).map((a: any) => [a.round_id, emailPart.get(a.participant_id) || ""]));

  const { data: saidas } = await db.from("ai_outputs").select("ref_id, output, created_at")
    .eq("module", "anamnese_feedback").eq("ref_table", "simulation_rounds").in("ref_id", rodadas).order("created_at", { ascending: false });
  const texto = new Map<string, any>();
  for (const s of saidas || []) if (!texto.has(s.ref_id)) texto.set(s.ref_id, s.output);

  const elegiveis: { sorteio_id: string; class_id: string; chave: string; saida: any }[] = [];
  for (const s of sorts) {
    const saida = texto.get(s.ref_id);
    if (!saida?.feedback || !aceitou.has(emailRodada.get(s.ref_id) || "")) continue;
    elegiveis.push({ sorteio_id: s.id, class_id: s.class_id || "", chave: await sha256Hex(`${semente.get(s.experiment_id) || ""}:amostra:${s.ref_id}`), saida });
  }
  const { data: feitas } = await db.from("research_avaliacoes_feedback").select("sorteio_id").eq("corretor_id", corretorId);
  const jaFeitas = new Set<string>((feitas || []).map((f: any) => f.sorteio_id));

  const porTurma = new Map<string, typeof elegiveis>();
  for (const e of elegiveis) (porTurma.get(e.class_id) || porTurma.set(e.class_id, []).get(e.class_id)!).push(e);
  const escolhidos: typeof elegiveis = [];
  for (const lista of porTurma.values()) {
    lista.sort((a, b) => (a.chave < b.chave ? -1 : 1));
    escolhidos.push(...lista.filter((e, i) => i < AMOSTRA_FEEDBACK || jaFeitas.has(e.sorteio_id)));
  }
  escolhidos.sort((a, b) => (a.chave < b.chave ? -1 : 1));
  return escolhidos.map((e) => ({ ...e, feita: jaFeitas.has(e.sorteio_id) }));
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const db = adminClient();
    const b = await req.json().catch(() => ({}));
    const token = typeof b.token === "string" ? b.token.trim() : "";
    if (token.length < 20 || token.length > 200) return json({ error: "Link inválido." }, 401);
    const { data: cor } = await db.from("research_corretores").select("id, project_id, revoked_at, aceite_em").eq("token_hash", await sha256Hex(token)).maybeSingle();
    if (!cor || cor.revoked_at) return json({ error: "Link inválido ou revogado." }, 401);
    const { data: proj } = await db.from("research_projects").select("id, status, cep_number, cep_approved_at").eq("id", cor.project_id).maybeSingle();
    if (!projetoColetando(proj)) return json({ error: "O projeto não está coletando dados." }, 409);
    await db.from("research_corretores").update({ last_used_at: new Date().toISOString() }).eq("id", cor.id);

    const action = String(b.action || "");

    // ---- Aceite do termo: nada é liberado antes dele ------------------------------------------------------------------
    if (action === "estado") return json({ aceito: !!cor.aceite_em });
    if (action === "aceitar") {
      if (!cor.aceite_em) await db.from("research_corretores").update({ aceite_em: new Date().toISOString() }).eq("id", cor.id).is("aceite_em", null);
      return json({ ok: true });
    }
    if (!cor.aceite_em) return json({ error: "É preciso aceitar o termo antes de começar.", aceite_pendente: true }, 403);

    // ---- Avaliação cega do feedback da anamnese (lote 5b) ----------------------------------------------------------
    if (action === "fila_feedback" || action === "item_feedback" || action === "gravar_feedback") {
      const fb = await itensFeedback(db, cor.project_id, cor.id);
      if (action === "fila_feedback") return json({ itens: fb.map((i, n) => ({ id: i.sorteio_id, numero: n + 1, feita: i.feita })) });
      const sid = typeof b.sorteio_id === "string" && UUID.test(b.sorteio_id) ? b.sorteio_id : null;
      const it = sid ? fb.find((i) => i.sorteio_id === sid) : null;
      if (!it) return json({ error: "Feedback não disponível para avaliação." }, 404);
      if (action === "item_feedback") {
        const e = it.saida._entrada || {};
        return json({
          numero: fb.indexOf(it) + 1,
          pontos_fortes: String(e.pontos_fortes || ""),
          oportunidades: String(e.oportunidades || ""),
          destaques: Array.isArray(e.destaques) ? e.destaques.slice(0, 20) : [],
          roteiro: String(e.roteiro || ""),
          texto: String(it.saida.feedback),
          feita: it.feita,
        });
      }
      if (it.feita) return json({ error: "Você já avaliou este feedback." }, 409);
      const nota = (v: unknown) => { const n = Number(v); return Number.isInteger(n) && n >= 1 && n <= 5 ? n : null; };
      const f = nota(b.fidelidade), a = nota(b.ausencias), t = nota(b.tom);
      const inv = ["nenhuma", "leve", "grave"].includes(String(b.invencao)) ? String(b.invencao) : null;
      if (f === null || a === null || t === null || inv === null) return json({ error: "Responda todas as perguntas." }, 400);
      const { error } = await db.from("research_avaliacoes_feedback").insert({
        project_id: cor.project_id, sorteio_id: it.sorteio_id, corretor_id: cor.id,
        fidelidade: f, ausencias: a, invencao: inv, tom: t,
        comentario: typeof b.comentario === "string" ? b.comentario.trim().slice(0, 2000) || null : null,
      });
      if (error) return json({ error: error.message }, 409);
      return json({ ok: true });
    }

    // ---- Correção às cegas da cadeia (lote 7) ------------------------------------------------------------------------
    if (action === "fila_cadeia" || action === "item_cadeia" || action === "gravar_cadeia") {
      const cad = await itensCadeia(db, cor.project_id);
      const ids = cad.map((i) => i.sorteio_id);
      const { data: feitasRows } = ids.length ? await db.from("research_correcoes").select("sorteio_id, confirmed_at").eq("role", "segundo").in("sorteio_id", ids) : { data: [] };
      const feitas = new Set<string>((feitasRows || []).filter((c: any) => c.confirmed_at).map((c: any) => c.sorteio_id));
      if (action === "fila_cadeia") return json({ itens: cad.map((i, n) => ({ id: i.sorteio_id, numero: n + 1, feita: feitas.has(i.sorteio_id), rotulo: NOME_CAD[i.modulo] })) });

      const sid = typeof b.sorteio_id === "string" && UUID.test(b.sorteio_id) ? b.sorteio_id : null;
      const it = sid ? cad.find((i) => i.sorteio_id === sid) : null;
      if (!it) return json({ error: "Documento não disponível para correção." }, 404);
      const { data: saida } = await db.from("ai_outputs").select("rubric, contexto:output->>_contexto").eq("module", IA_CAD[it.modulo]).eq("ref_id", it.ref_id)
        .not("output->>_contexto", "is", null).order("created_at", { ascending: false }).limit(1).maybeSingle();
      const criterios: any[] = Array.isArray(saida?.rubric) ? saida.rubric : [];
      if (!saida?.contexto || !criterios.length) return json({ error: "Documento não disponível para correção." }, 404);
      const { data: ex } = await db.from("research_correcoes").select("id, confirmed_at").eq("sorteio_id", it.sorteio_id).eq("role", "segundo").maybeSingle();

      if (action === "item_cadeia") {
        if (!ex) await db.from("research_correcoes").insert({ sorteio_id: it.sorteio_id, role: "segundo", corretor_id: cor.id, opened_at: new Date().toISOString() });
        return json({
          numero: cad.indexOf(it) + 1,
          rotulo: NOME_CAD[it.modulo],
          contexto: String(saida.contexto),
          criterios: criterios.map((c: any) => ({ id: String(c.id), criterio: String(c.criterio || c.label || c.id), ancoras: String(c.ancoras || ""), peso: Number(c.peso) || 0, allow_na: !!c.allow_na })),
          feita: !!ex?.confirmed_at,
        });
      }

      if (ex?.confirmed_at) return json({ error: "Este documento já foi corrigido por você." }, 409);
      const recebidas = b.respostas && typeof b.respostas === "object" && !Array.isArray(b.respostas) ? b.respostas as Record<string, unknown> : {};
      const respostas: Record<string, number | "__na__"> = {};
      for (const c of criterios) {
        const v = recebidas[String(c.id)];
        if (v === "__na__" && c.allow_na) { respostas[String(c.id)] = "__na__"; continue; }
        const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
        if (typeof n !== "number" || !Number.isInteger(n) || n < 0 || n > 4) return json({ error: "Pontue todos os critérios (0 a 4)." }, 400);
        respostas[String(c.id)] = n;
      }
      const nota = notaDosCriterios(criterios, respostas);
      const agora = new Date().toISOString();
      const dados = { nota_final: nota, confirmed_at: agora, detalhe_final: respostas, corretor_id: cor.id };
      if (ex) {
        const { error } = await db.from("research_correcoes").update(dados).eq("id", ex.id);
        if (error) return json({ error: error.message }, 409);
      } else {
        const { error } = await db.from("research_correcoes").insert({ sorteio_id: it.sorteio_id, role: "segundo", opened_at: agora, ...dados });
        if (error) return json({ error: error.message }, 409);
      }
      return json({ ok: true });
    }

    const itens = await itensElegiveis(db, cor.project_id);

    if (action === "fila") {
      const ids = itens.map((i) => i.sorteio_id);
      const { data } = ids.length ? await db.from("research_correcoes").select("sorteio_id, confirmed_at").eq("role", "segundo").in("sorteio_id", ids) : { data: [] };
      const f = new Set<string>((data || []).filter((c: any) => c.confirmed_at).map((c: any) => c.sorteio_id));
      return json({ itens: itens.map((i, n) => ({ id: i.sorteio_id, numero: n + 1, feita: f.has(i.sorteio_id) })) });
    }

    const sorteioId = typeof b.sorteio_id === "string" && UUID.test(b.sorteio_id) ? b.sorteio_id : null;
    const item = sorteioId ? itens.find((i) => i.sorteio_id === sorteioId) : null;
    if (!item) return json({ error: "Resposta não disponível para correção." }, 404);
    const r = item.resposta;
    const cj = (um(r.question_bank)?.content_json || {}) as Record<string, any>;
    const max = Number(r.max_points) || 1;

    const { data: existente } = await db.from("research_correcoes").select("id, confirmed_at").eq("sorteio_id", item.sorteio_id).eq("role", "segundo").maybeSingle();

    if (action === "item") {
      if (!existente) {
        await db.from("research_correcoes").insert({ sorteio_id: item.sorteio_id, role: "segundo", corretor_id: cor.id, opened_at: new Date().toISOString() });
      }
      return json({
        numero: itens.indexOf(item) + 1,
        enunciado: String(cj.question_text || cj.statement || cj.title || "Questão"),
        referencia: referencia(cj),
        resposta: String(r.answer_text || ""),
        max_points: max,
        feita: !!existente?.confirmed_at,
      });
    }

    if (action === "gravar") {
      if (existente?.confirmed_at) return json({ error: "Esta resposta já foi corrigida por você." }, 409);
      const n = Number(String(b.nota ?? "").replace(",", "."));
      if (String(b.nota ?? "").trim() === "" || !Number.isFinite(n) || n < 0 || n > max + 1e-9) return json({ error: `A nota vai de 0 a ${max}.` }, 400);
      const nota = Math.round(n * 100) / 100;
      const agora = new Date().toISOString();
      if (existente) {
        const { error } = await db.from("research_correcoes").update({ nota_final: nota, confirmed_at: agora, corretor_id: cor.id }).eq("id", existente.id);
        if (error) return json({ error: error.message }, 409);
      } else {
        const { error } = await db.from("research_correcoes")
          .insert({ sorteio_id: item.sorteio_id, role: "segundo", corretor_id: cor.id, opened_at: agora, nota_final: nota, confirmed_at: agora });
        if (error) return json({ error: error.message }, 409);
      }
      return json({ ok: true });
    }

    return json({ error: "Ação inválida" }, 400);
  } catch (e) {
    console.error("pesquisa-corretor error:", e);
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido" }, 500);
  }
});
