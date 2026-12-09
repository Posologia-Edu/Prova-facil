// Estudo E6 (Júri), vinheta ética pré/pós, lado do ADMINISTRADOR. Só has_role admin.
// Ações:
//  obter           vinheta, turmas (código e liberação do "depois"), contagens e médias por turma e momento
//  salvar          cria ou edita a vinheta (só sem respostas e com o projeto não encerrado)
//  turma_config    gera o código da turma (só com o projeto em rascunho) e/ou libera o "depois" da turma
//  pontuar         IA corrige respostas ainda sem nota: modo "ia" (primeira correção) ou "ia2" (outro provedor)
//  fila_docente    respostas da subamostra cega que o docente ainda não pontuou (sem momento, turma ou nota da IA)
//  nota_docente    grava a nota do docente (0 a 10 por critério) em resposta da subamostra
// A IA só recebe o caso, a decisão e a justificativa (sem e-mail, momento ou turma), com nomes trocados por [NOME].
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { adminClient, getUserId, unauthorized, forbidden } from "../_shared/auth-guard.ts";
import { callAiWithFallback } from "../_shared/ai-caller.ts";
import { logAiOutput } from "../_shared/ai-output-log.ts";
import { decisaoDoAluno } from "../_shared/research-project.ts";
import { criarLimpador } from "../_shared/pesquisa-pseudo-export.ts";
import { FERRAMENTA_CORRETOR, RUBRICA_VINHETA, RUBRICA_VINHETA_VERSAO, SISTEMA_CORRETOR, montarPrompt, notaDaVinheta, validarVinheta } from "../_shared/pesquisa-vinheta.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const norm = (e: unknown) => (typeof e === "string" ? e.trim().toLowerCase() : "");
// deno-lint-ignore no-explicit-any
type Db = any;

const codigoNovo = () => {
  const alfabeto = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // sem 0, O, 1, I
  return Array.from(crypto.getRandomValues(new Uint8Array(8)), (x) => alfabeto[x % alfabeto.length]).join("");
};
/** Subamostra cega do docente: seleção fixa pelo id da resposta (não depende de sorteio nem de quem olha). */
const naSubamostra = (id: string, pct: number) => parseInt(id.replace(/-/g, "").slice(-6), 16) % 100 < pct;
const PCT_DOCENTE = 25;

/** Respostas elegíveis: quem tem aceite vigente e não revogou. */
async function respostasElegiveis(db: Db, projectId: string) {
  const { data: resps } = await db.from("research_vignette_responses").select("*").eq("project_id", projectId).order("submitted_at").limit(20000);
  const cache = new Map<string, boolean>();
  // deno-lint-ignore no-explicit-any
  const out: any[] = [];
  for (const r of resps || []) {
    const e = norm(r.student_email);
    if (!cache.has(e)) cache.set(e, (await decisaoDoAluno(db, projectId, e)).decisao === "aceito");
    if (cache.get(e)) out.push(r);
  }
  return out;
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const userId = await getUserId(req);
    if (!userId) return unauthorized(corsHeaders);
    const db = adminClient();
    const { data: ehAdmin } = await db.rpc("has_role", { _user_id: userId, _role: "admin" });
    if (ehAdmin !== true) return forbidden(corsHeaders);

    const b = await req.json().catch(() => ({}));
    const action = String(b.action || "");
    const projectId = typeof b.project_id === "string" && UUID.test(b.project_id) ? b.project_id : null;
    if (!projectId) return json({ error: "project_id inválido" }, 400);
    const { data: proj } = await db.from("research_projects").select("*").eq("id", projectId).maybeSingle();
    if (!proj) return json({ error: "Projeto não encontrado" }, 404);

    const { data: vg } = await db.from("research_vignettes").select("*").eq("project_id", projectId).maybeSingle();

    if (action === "obter") {
      const { data: turmas } = await db.from("research_project_classes").select("class_id, condition_label, vinheta_code, vinheta_pos_aberta").eq("project_id", projectId);
      const ids = (turmas || []).map((t: any) => t.class_id);
      const { data: nomes } = ids.length ? await db.from("classes").select("id, name").in("id", ids) : { data: [] };
      const nome = new Map((nomes || []).map((c: any) => [c.id, c.name]));
      // Médias das notas da IA por turma e momento (só de quem aceitou). Leitura para o pesquisador, não entra no pacote.
      const resps = vg ? await respostasElegiveis(db, projectId) : [];
      const { data: notas } = vg && resps.length ? await db.from("research_vignette_scores").select("response_id, scorer, score").eq("project_id", projectId) : { data: [] };
      const iaDe = new Map<string, number>(); const docDe = new Map<string, number>();
      for (const n of notas || []) { if (n.scorer === "ia") iaDe.set(n.response_id, Number(n.score)); if (n.scorer === "docente") docDe.set(n.response_id, Number(n.score)); }
      const turmaDe = new Map<string, string>();
      const { data: est } = ids.length ? await db.from("class_students").select("class_id, student_email").in("class_id", ids) : { data: [] };
      for (const s of est || []) turmaDe.set(norm(s.student_email), s.class_id);
      const agg: Record<string, { n: number; soma: number; nIa: number }> = {};
      for (const r of resps) {
        const k = `${turmaDe.get(norm(r.student_email)) || "?"}|${r.moment}`;
        const a = (agg[k] ||= { n: 0, soma: 0, nIa: 0 });
        a.n++; const v = iaDe.get(r.id); if (v != null) { a.soma += v; a.nIa++; }
      }
      const noPct = resps.filter((r: any) => naSubamostra(r.id, PCT_DOCENTE));
      return json({
        vinheta: vg, rubrica: RUBRICA_VINHETA, rubrica_versao: RUBRICA_VINHETA_VERSAO, pct_docente: PCT_DOCENTE,
        turmas: (turmas || []).map((t: any) => ({
          class_id: t.class_id, nome: nome.get(t.class_id) || "", condicao: t.condition_label || "", codigo: t.vinheta_code, pos_aberta: t.vinheta_pos_aberta,
          pre: agg[`${t.class_id}|pre`]?.n || 0, pos: agg[`${t.class_id}|pos`]?.n || 0,
          media_ia_pre: agg[`${t.class_id}|pre`]?.nIa ? Math.round((agg[`${t.class_id}|pre`].soma / agg[`${t.class_id}|pre`].nIa) * 100) / 100 : null,
          media_ia_pos: agg[`${t.class_id}|pos`]?.nIa ? Math.round((agg[`${t.class_id}|pos`].soma / agg[`${t.class_id}|pos`].nIa) * 100) / 100 : null,
        })),
        total: resps.length, com_ia: resps.filter((r: any) => iaDe.has(r.id)).length,
        subamostra: noPct.length, subamostra_feita: noPct.filter((r: any) => docDe.has(r.id)).length,
      });
    }

    if (action === "salvar") {
      if (proj.status === "encerrado") return json({ error: "Projeto encerrado" }, 409);
      if (vg) {
        const { count } = await db.from("research_vignette_responses").select("id", { count: "exact", head: true }).eq("vignette_id", vg.id);
        if ((count || 0) > 0) return json({ error: "A vinheta já tem respostas e não pode mais ser alterada." }, 409);
      }
      const v = validarVinheta(b);
      if (!v.ok) return json({ error: v.erro }, 400);
      const { error } = await db.from("research_vignettes").upsert({ project_id: projectId, ...v.v }, { onConflict: "project_id" });
      if (error) return json({ error: error.message }, 500);
      return json({ ok: true });
    }

    if (action === "turma_config") {
      if (proj.status === "encerrado") return json({ error: "Projeto encerrado" }, 409);
      const classId = typeof b.class_id === "string" && UUID.test(b.class_id) ? b.class_id : null;
      if (!classId) return json({ error: "class_id inválido" }, 400);
      const { data: vinc } = await db.from("research_project_classes").select("vinheta_code").eq("project_id", projectId).eq("class_id", classId).maybeSingle();
      if (!vinc) return json({ error: "Turma não vinculada ao projeto." }, 404);
      const patch: Record<string, unknown> = {};
      if (b.gerar_codigo === true) {
        // O termo descreve a vinheta antes de ser publicado; depois de ativo não entra turma nova na vinheta.
        if (proj.status !== "rascunho") return json({ error: "O código só pode ser gerado com o projeto em rascunho, antes de publicar o termo." }, 409);
        if (vinc.vinheta_code) return json({ error: "Esta turma já tem código." }, 409);
        patch.vinheta_code = codigoNovo();
      }
      if (typeof b.pos_aberta === "boolean") {
        if (!vg) return json({ error: "Crie a vinheta primeiro." }, 409);
        patch.vinheta_pos_aberta = b.pos_aberta;
      }
      if (!Object.keys(patch).length) return json({ error: "Nada a alterar." }, 400);
      const { error } = await db.from("research_project_classes").update(patch).eq("project_id", projectId).eq("class_id", classId);
      if (error) return json({ error: error.code === "23505" ? "Código repetido, tente de novo." : error.message }, 500);
      return json({ ok: true });
    }

    if (!vg) return json({ error: "O projeto não tem vinheta." }, 409);

    if (action === "pontuar") {
      const modo = b.modo === "ia2" ? "ia2" : "ia";
      const provedor2 = b.provedor === "google" ? "google" : "anthropic";
      const limite = Math.max(1, Math.min(40, Number(b.limite) || 20));
      const resps = await respostasElegiveis(db, projectId);
      const { data: notas } = await db.from("research_vignette_scores").select("response_id, scorer, provider").eq("project_id", projectId);
      const tem = (id: string, s: string) => (notas || []).some((n: any) => n.response_id === id && n.scorer === s);
      // O segundo juiz só corrige o que já tem a primeira nota e tem de ser de provedor diferente dela.
      // deno-lint-ignore no-explicit-any
      const alvos = resps.filter((r: any) => modo === "ia" ? !tem(r.id, "ia") : tem(r.id, "ia") && !tem(r.id, "ia2")).slice(0, limite);
      if (!alvos.length) return json({ ok: true, feitos: 0, erros: [], restantes: 0 });

      const { data: ros } = await db.from("class_students").select("student_name").limit(20000);
      // deno-lint-ignore no-explicit-any
      const limpador = criarLimpador((ros || []).map((r: any) => r.student_name || ""));
      let feitos = 0; const erros: string[] = [];
      for (const r of alvos) {
        try {
          const prompt = montarPrompt(vg, r.decision, limpador.limpar(r.justification));
          const { response, provider, model, fallbackReason } = await callAiWithFallback({
            model: "pro",
            ...(modo === "ia2" ? { route: provedor2, noFallback: true } : {}),
            messages: [{ role: "system", content: SISTEMA_CORRETOR }, { role: "user", content: prompt }],
            tools: [FERRAMENTA_CORRETOR],
            tool_choice: { type: "function", function: { name: "submit_scores" } },
            // deno-lint-ignore no-explicit-any
            validate: (data: any) => {
              try {
                const a = JSON.parse(data?.choices?.[0]?.message?.tool_calls?.[0]?.function?.arguments || "");
                return notaDaVinheta(a?.criterios) == null ? "criterios_invalidos" : null;
              } catch { return "argumentos_invalidos"; }
            },
          });
          if (!response.ok) throw new Error(`IA ${response.status}`);
          const data = await response.json();
          const args = JSON.parse(data?.choices?.[0]?.message?.tool_calls?.[0]?.function?.arguments || "{}");
          const nota = notaDaVinheta(args.criterios);
          if (nota == null) throw new Error("critérios inválidos");
          if (modo === "ia2" && (notas || []).some((n: any) => n.response_id === r.id && n.scorer === "ia" && n.provider === provider)) throw new Error("O segundo juiz caiu no mesmo provedor da primeira correção; nada foi gravado.");
          const criterios: Record<string, number> = {};
          for (const c of RUBRICA_VINHETA) criterios[c.id] = Number(args.criterios[c.id]);
          const rubrica = RUBRICA_VINHETA.map((c) => ({ id: c.id, texto: c.label, peso: c.weight }));
          const { error } = await db.from("research_vignette_scores").insert({
            project_id: projectId, response_id: r.id, scorer: modo, provider, model, criteria: criterios, score: nota, rubric: rubrica, scored_by: userId,
          });
          if (error) throw new Error(error.message);
          await logAiOutput({
            module: modo === "ia" ? "vinheta" : "vinheta_juiz2", functionName: "pesquisa-vinheta", refTable: "research_vignette_responses", refId: r.id, actorUserId: userId,
            meta: { provider, model, fallbackReason }, systemPrompt: SISTEMA_CORRETOR, input: prompt, rubricVersion: RUBRICA_VINHETA_VERSAO, rubric: rubrica,
            output: { ...args, _nota: nota },
          });
          feitos++;
        } catch (e) { erros.push((e as Error).message); }
      }
      return json({ ok: true, feitos, erros, restantes: Math.max(0, resps.filter((x: any) => modo === "ia" ? !tem(x.id, "ia") : tem(x.id, "ia") && !tem(x.id, "ia2")).length - feitos) });
    }

    if (action === "fila_docente") {
      const resps = await respostasElegiveis(db, projectId);
      const { data: notas } = await db.from("research_vignette_scores").select("response_id, scorer").eq("project_id", projectId);
      const feitas = new Set((notas || []).filter((n: any) => n.scorer === "docente").map((n: any) => n.response_id));
      // deno-lint-ignore no-explicit-any
      const fila = resps.filter((r: any) => naSubamostra(r.id, PCT_DOCENTE) && !feitas.has(r.id))
        .map((r: any) => ({ id: r.id, decisao: (vg.options as { id: string; text: string }[]).find((o) => o.id === r.decision)?.text || r.decision, justificativa: r.justification, _o: Math.random() }))
        .sort((a: any, c: any) => a._o - c._o).slice(0, 10).map(({ _o, ...x }: any) => x);
      return json({ ok: true, fila, vinheta: { scenario: vg.scenario, question: vg.question, justification_prompt: vg.justification_prompt }, rubrica: RUBRICA_VINHETA });
    }

    if (action === "nota_docente") {
      const respId = typeof b.response_id === "string" && UUID.test(b.response_id) ? b.response_id : null;
      if (!respId) return json({ error: "response_id inválido" }, 400);
      const elegiveis = await respostasElegiveis(db, projectId);
      if (!elegiveis.some((r: any) => r.id === respId && naSubamostra(r.id, PCT_DOCENTE))) return json({ error: "Esta resposta não está na subamostra do docente." }, 409);
      const nota = notaDaVinheta(b.criterios);
      if (nota == null) return json({ error: "Dê uma nota de 0 a 10 a cada critério." }, 400);
      const criterios: Record<string, number> = {};
      for (const c of RUBRICA_VINHETA) criterios[c.id] = Number(b.criterios[c.id]);
      const { error } = await db.from("research_vignette_scores").upsert({
        project_id: projectId, response_id: respId, scorer: "docente", criteria: criterios, score: nota,
        rubric: RUBRICA_VINHETA.map((c) => ({ id: c.id, texto: c.label, peso: c.weight })), scored_by: userId,
      }, { onConflict: "response_id,scorer" });
      if (error) return json({ error: error.message }, 500);
      return json({ ok: true, nota });
    }

    return json({ error: "Ação inválida" }, 400);
  } catch (e) {
    console.error("pesquisa-vinheta error:", e);
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido" }, 500);
  }
});
