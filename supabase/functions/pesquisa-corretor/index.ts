// Corretor por link pessoal (segunda professora), lote 4. Sem login: o token do link é a credencial (só o hash fica no banco).
// Ações: fila | item | gravar. Mostra só respostas dissertativas da SUBAMOSTRA COMUM de quem aceitou o termo, sem nome e sem nota
// nenhuma (nem da IA nem do docente), e grava só em research_correcoes (papel "segundo"). Nunca altera a nota real da prova.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { adminClient } from "../_shared/auth-guard.ts";
import { normEmail, projetoColetando, termoVigente } from "../_shared/research-project.ts";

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
