// Correção de respostas dissertativas dentro de um EXPERIMENTO de pesquisa (lote 2, provas).
// Só o professor dono da prova. Ações (todas por resposta):
//  abrir        diz se a resposta faz parte de um experimento e em que braço; só devolve a nota da IA quando o braço permite
//  gravar_cego  braço cego: grava a nota ANTES de ver a IA, revela a IA em seguida e passa a nota a valer
//  confirmar    braço assistido, ou ajuste final depois da revelação no braço cego
// Fora de experimento a resposta segue o fluxo antigo (a tela grava direto) e esta função devolve experimento:false.
//
// Estados da resposta (student_answers.grading_status) criados para o experimento:
//  ai_blind   a IA já corrigiu, mas a nota fica escondida do docente até ele gravar a sua (braço cego)
//  ai_assist  a IA já corrigiu e o docente vê a nota (braço assistido), mas ela ainda não vale para o aluno
// Os dois contam como "aguardando" para o aluno; só 'reviewed' libera nota e comentário.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { adminClient, getUserId, unauthorized, forbidden } from "../_shared/auth-guard.ts";
import { experimentoDaAtividade, sorteioExistente, sortearItem } from "../_shared/experimento-correcao.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const AGUARDANDO = ["pending", "ai_blind", "ai_assist"];
const um = <T>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? v[0] ?? null : v ?? null);

// deno-lint-ignore no-explicit-any
type Db = any;

async function carregar(db: Db, answerId: string, userId: string) {
  const { data: a } = await db.from("student_answers")
    .select("id, session_id, max_points, grading_status, ai_score, ai_feedback, teacher_score, answer_text, question_bank(type)")
    .eq("id", answerId).maybeSingle();
  if (!a) return { erro: json({ error: "Resposta não encontrada" }, 404) };
  if (um(a.question_bank)?.type !== "open_ended") return { erro: json({ error: "Só respostas dissertativas entram no experimento." }, 400) };
  const { data: s } = await db.from("exam_sessions")
    .select("id, status, finished_at, exam_publications(user_id, exam_id, exams(class_id))").eq("id", a.session_id).maybeSingle();
  if (!s) return { erro: json({ error: "Sessão não encontrada" }, 404) };
  const pub = um(s.exam_publications);
  if (!pub || pub.user_id !== userId) return { erro: forbidden(corsHeaders) };
  const classId: string | null = um(pub.exams)?.class_id || null;
  return { a, s, classId };
}

/** Experimento da resposta, o sorteio e o andamento. Devolve null se a resposta está fora do experimento. */
async function situacao(db: Db, ctx: { a: any; s: any; classId: string | null }, userId: string, criar: boolean) {
  if (!ctx.classId) return null;
  const exp = await experimentoDaAtividade(db, { classId: ctx.classId, modulo: "prova", kind: "correcao", atividadeEm: ctx.s.finished_at || new Date().toISOString() });
  if (!exp) return null;
  let sort = await sorteioExistente(db, exp, "student_answers", ctx.a.id);
  if (!sort) {
    // Resposta já corrigida fora do experimento (a IA rodou antes de o projeto ser ativado): fica no fluxo antigo.
    if (!criar || !AGUARDANDO.includes(ctx.a.grading_status)) return null;
    sort = await sortearItem(db, exp, { refTable: "student_answers", refId: ctx.a.id, classId: ctx.classId, stratum: `${userId}:${ctx.classId}` });
  }
  let { data: corr } = await db.from("research_correcoes").select("*").eq("sorteio_id", sort.id).eq("role", "principal").maybeSingle();
  if (!corr) {
    const { data: nova } = await db.from("research_correcoes")
      .insert({ sorteio_id: sort.id, role: "principal", grader_user_id: userId, opened_at: new Date().toISOString() }).select("*").maybeSingle();
    corr = nova || (await db.from("research_correcoes").select("*").eq("sorteio_id", sort.id).eq("role", "principal").maybeSingle()).data;
  } else if (!corr.opened_at) {
    await db.from("research_correcoes").update({ opened_at: new Date().toISOString() }).eq("id", corr.id);
  }
  return { exp, sort, corr };
}

const resumoDaSituacao = (sit: NonNullable<Awaited<ReturnType<typeof situacao>>>, a: any) => {
  const revelada = !!sit.corr?.revealed_at;
  const veIa = sit.sort.arm === "assistido" || revelada;
  return {
    experimento: true,
    arm: sit.sort.arm,
    revelada,
    confirmada: !!sit.corr?.confirmed_at,
    nota_antes_ia: sit.corr?.nota_antes_ia ?? null,
    ai: veIa && a.ai_score != null ? { score: Number(a.ai_score), feedback: a.ai_feedback || "" } : null,
  };
};

function notaValida(v: unknown, max: number): number | null {
  const n = Number(String(v ?? "").replace(",", "."));
  if (String(v ?? "").trim() === "" || !Number.isFinite(n) || n < 0 || n > max + 1e-9) return null;
  return Math.round(n * 100) / 100;
}

/** Refaz o total da prova e, se nada mais aguarda correção, marca a prova como corrigida. */
async function fecharSessaoSePronta(db: Db, sessionId: string) {
  const { data: rows } = await db.from("student_answers")
    .select("grading_status, answer_text, teacher_score, ai_score, points_earned, max_points, question_bank(type)").eq("session_id", sessionId);
  if (!rows) return;
  const aguardando = rows.some((r: any) => um(r.question_bank)?.type === "open_ended" && String(r.answer_text || "").trim() !== "" && AGUARDANDO.includes(r.grading_status));
  const total = rows.reduce((s: number, r: any) => s + (Number(r.teacher_score ?? r.ai_score ?? r.points_earned) || 0), 0);
  const max = rows.reduce((s: number, r: any) => s + (Number(r.max_points) || 0), 0);
  const patch: Record<string, unknown> = { total_score: Number(total.toFixed(2)), max_score: Number(max.toFixed(2)) };
  const { data: sess } = await db.from("exam_sessions").select("status").eq("id", sessionId).maybeSingle();
  if (!aguardando && sess?.status === "submitted") patch.status = "graded";
  await db.from("exam_sessions").update(patch).eq("id", sessionId);
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const userId = await getUserId(req);
    if (!userId) return unauthorized(corsHeaders);
    const db = adminClient();
    const b = await req.json().catch(() => ({}));
    const action = String(b.action || "");
    const answerId = typeof b.answer_id === "string" && UUID.test(b.answer_id) ? b.answer_id : null;
    if (!answerId) return json({ error: "answer_id inválido" }, 400);

    const ctx = await carregar(db, answerId, userId);
    if ("erro" in ctx && ctx.erro) return ctx.erro;
    const c = ctx as { a: any; s: any; classId: string | null };

    if (action === "abrir") {
      const sit = await situacao(db, c, userId, true);
      if (!sit) return json({ experimento: false });
      return json(resumoDaSituacao(sit, c.a));
    }

    if (action === "gravar_cego") {
      const sit = await situacao(db, c, userId, false);
      if (!sit || sit.sort.arm !== "cego") return json({ error: "Esta resposta não está no braço cego." }, 409);
      if (sit.corr?.nota_antes_ia != null) return json({ error: "A nota às cegas já foi gravada para esta resposta." }, 409);
      const nota = notaValida(b.nota, Number(c.a.max_points) || 1);
      if (nota === null) return json({ error: "Nota inválida." }, 400);
      const feedback = typeof b.feedback === "string" ? b.feedback.slice(0, 4000) : "";

      // A nota da IA foi guardada só no registro de pesquisa; só agora ela chega à resposta e à tela.
      const { data: reg } = await db.from("ai_outputs").select("output")
        .eq("module", "prova").eq("ref_table", "student_answers").eq("ref_id", c.a.id).eq("function_name", "grade-exam")
        .order("created_at", { ascending: false }).limit(1).maybeSingle();
      const max = Number(c.a.max_points) || 1;
      const sc = Number(reg?.output?.score);
      const ai = reg && Number.isFinite(sc) ? { score: Math.min(Math.max(0, sc), max), feedback: String(reg.output?.feedback || "") } : null;

      const agora = new Date().toISOString();
      const { error: e1 } = await db.from("research_correcoes")
        .update({ nota_antes_ia: nota, nota_antes_em: agora, revealed_at: agora }).eq("id", sit.corr.id);
      if (e1) return json({ error: e1.message }, 409);
      const { error: e2 } = await db.from("student_answers").update({
        teacher_score: nota, teacher_feedback: feedback || null, grading_status: "reviewed",
        ...(ai ? { ai_score: ai.score, ai_feedback: ai.feedback } : {}),
      }).eq("id", c.a.id);
      if (e2) return json({ error: e2.message }, 500);
      await fecharSessaoSePronta(db, c.s.id);
      return json({ ok: true, ai });
    }

    if (action === "confirmar") {
      const sit = await situacao(db, c, userId, false);
      if (!sit) return json({ error: "Esta resposta não está em um experimento." }, 409);
      if (sit.sort.arm === "cego" && !sit.corr?.revealed_at) return json({ error: "No braço cego, grave primeiro a nota às cegas." }, 409);
      const nota = notaValida(b.nota, Number(c.a.max_points) || 1);
      if (nota === null) return json({ error: "Nota inválida." }, 400);
      const feedback = typeof b.feedback === "string" ? b.feedback.slice(0, 4000) : "";
      const { error: e1 } = await db.from("research_correcoes").update({ nota_final: nota, confirmed_at: new Date().toISOString() }).eq("id", sit.corr.id);
      if (e1) return json({ error: e1.message }, 409);
      const { error: e2 } = await db.from("student_answers").update({ teacher_score: nota, teacher_feedback: feedback || null, grading_status: "reviewed" }).eq("id", c.a.id);
      if (e2) return json({ error: e2.message }, 500);
      await fecharSessaoSePronta(db, c.s.id);
      return json({ ok: true });
    }

    return json({ error: "Ação inválida" }, 400);
  } catch (e) {
    console.error("pesquisa-correcao error:", e);
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido" }, 500);
  }
});
