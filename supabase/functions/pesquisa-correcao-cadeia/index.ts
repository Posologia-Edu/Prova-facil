// Correção da cadeia (SOAP, Reconciliação, Documentação) dentro de um EXPERIMENTO de pesquisa (lote 3).
// Só o professor dono da sala. Ações (todas por resposta):
//  abrir        diz se a resposta está em um experimento e em que braço (sorteia na primeira vez)
//  gravar_cego  braço cego: grava a pontuação por critério ANTES de ver a IA e só então revela a sugestão guardada
//  confirmar    registra a nota final (braço assistido, ou ajuste depois da revelação no braço cego)
// Fora de experimento devolve experimento:false e a tela segue o fluxo de sempre.
// A sugestão do braço cego fica só em ai_outputs (saída `_avaliacao`) até a revelação; esta função é quem a entrega.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { adminClient, getUserId, ownsRoom, unauthorized, forbidden } from "../_shared/auth-guard.ts";
import { CADEIA, situacaoCadeia, type ModuloCadeia } from "../_shared/experimento-cadeia.ts";
import { ultimaSaida } from "../_shared/research-juiz2.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const nota10 = (v: unknown): number | null => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 && n <= 10 ? Math.round(n * 100) / 100 : null;
};
/** Pontuação por critério vinda da tela: só chaves curtas e valores 0–4 ou "__na__". */
function sanitizaRespostas(v: unknown): Record<string, number | string> | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const out: Record<string, number | string> = {};
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
    if (k.length > 80) continue;
    const n = typeof x === "string" && x.trim() !== "" && x !== "__na__" ? Number(x) : x;
    if (n === "__na__") out[k] = "__na__";
    else if (typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 4) out[k] = n;
  }
  return Object.keys(out).length ? out : null;
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const userId = await getUserId(req);
    if (!userId) return unauthorized(corsHeaders);
    const db = adminClient();
    const b = await req.json().catch(() => ({}));
    const action = String(b.action || "");
    const modulo = String(b.modulo || "") as ModuloCadeia;
    const cfg = CADEIA[modulo];
    if (!cfg) return json({ error: "Módulo inválido" }, 400);
    const responseId = typeof b.response_id === "string" && UUID.test(b.response_id) ? b.response_id : null;
    if (!responseId) return json({ error: "response_id inválido" }, 400);

    const { data: resp } = await db.from(cfg.refTable).select("id, room_id, submitted_at").eq("id", responseId).maybeSingle();
    if (!resp) return json({ error: "Resposta não encontrada" }, 404);
    if (!(await ownsRoom(cfg.salaTable, resp.room_id, userId))) return forbidden(corsHeaders);

    const sit = await situacaoCadeia(db, modulo, resp, userId, action === "abrir");

    if (action === "abrir") {
      if (!sit) return json({ experimento: false });
      const { data: av } = await db.from(cfg.avTable).select("confirmada").eq("response_id", responseId).maybeSingle();
      // IA pronta e oculta? (só informa se existe, nunca o conteúdo)
      const guardada = sit.sort.arm === "cego" && !sit.corr.revealed_at ? await ultimaSaida(cfg.aiModule, responseId) : null;
      return json({
        experimento: true,
        arm: sit.sort.arm,
        revelada: !!sit.corr.revealed_at,
        confirmada: !!sit.corr.confirmed_at || !!av?.confirmada,
        nota_antes_ia: sit.corr.nota_antes_ia ?? null,
        ia_pronta: !!guardada?.output?._avaliacao,
      });
    }

    if (!sit) return json({ error: "Esta resposta não está em um experimento." }, 409);

    if (action === "gravar_cego") {
      if (sit.sort.arm !== "cego") return json({ error: "Esta resposta não está no braço cego." }, 409);
      if (sit.corr.nota_antes_ia != null) return json({ error: "A pontuação às cegas já foi gravada para esta resposta." }, 409);
      const respostas = sanitizaRespostas(b.respostas);
      const nota = nota10(b.nota);
      if (!respostas || nota === null) return json({ error: "Pontue os critérios antes de ver a IA." }, 400);
      const guardada = await ultimaSaida(cfg.aiModule, responseId);
      const av = guardada?.output?._avaliacao;
      if (!av) return json({ error: "A IA ainda não corrigiu esta resposta. Use “Corrigir com IA” (a sugestão fica oculta) e grave de novo." }, 409);
      const notaIa = nota10(guardada?.output?._nota) ?? 0;
      const comentario = typeof b.comentario === "string" ? b.comentario.slice(0, 4000) : "";

      const agora = new Date().toISOString();
      const { error: e1 } = await db.from("research_correcoes")
        .update({ nota_antes_ia: nota, nota_antes_em: agora, revealed_at: agora, detalhe_antes: respostas }).eq("id", sit.corr.id);
      if (e1) return json({ error: e1.message }, 409);

      // A tela passa a ter a sugestão da IA ao lado da pontuação do docente (que continua valendo até ele confirmar).
      const dados = { ...av, ai_respostas: av.respostas, ai_comentario: av.comentario, respostas, comentario: comentario || undefined, confirmado: false };
      const linha: Record<string, unknown> = { response_id: responseId, room_id: resp.room_id, dados, confirmada: false, liberada: false, updated_at: agora };
      if (!cfg.temAiScore) linha.nota = nota;
      const { error: e2 } = await db.from(cfg.avTable).upsert(linha, { onConflict: "response_id" });
      if (e2) return json({ error: e2.message }, 500);
      if (cfg.temAiScore) {
        await db.from(cfg.refTable).update({ ai_score: notaIa, ai_feedback_json: { rubric_version: cfg.aiModule } }).eq("id", responseId);
      }
      return json({ ok: true, avaliacao: dados, nota_ia: notaIa });
    }

    if (action === "confirmar") {
      if (sit.sort.arm === "cego" && !sit.corr.revealed_at) return json({ error: "No braço cego, grave primeiro a sua pontuação às cegas." }, 409);
      const nota = nota10(b.nota);
      if (nota === null) return json({ error: "Nota inválida." }, 400);
      const respostas = sanitizaRespostas(b.respostas);
      const { error } = await db.from("research_correcoes").update({
        nota_final: nota, confirmed_at: sit.corr.confirmed_at || new Date().toISOString(), detalhe_final: respostas,
      }).eq("id", sit.corr.id);
      if (error) return json({ error: error.message }, 409);
      return json({ ok: true });
    }

    return json({ error: "Ação inválida" }, 400);
  } catch (e) {
    console.error("pesquisa-correcao-cadeia error:", e);
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido" }, 500);
  }
});
