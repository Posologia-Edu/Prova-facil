// Estudo E6 (Júri), vinheta ética pré/pós, lado do ADMINISTRADOR. Só has_role admin.
// São DUAS vinhetas equivalentes (A e B); cada aluno responde uma no antes e a outra no depois (ordem cruzada por hash).
// Ações:
//  obter           as vinhetas, turmas (código, liberação do "depois", prazos, lembretes), contagens e médias por turma e momento
//  salvar          cria ou edita a vinheta do slot A ou B (só sem respostas e com o projeto não encerrado)
//  turma_config    gera o código da turma (só com o projeto em rascunho), libera o "depois" e define os prazos
//  lembrete        e-mail de lembrete a quem ainda não respondeu o momento (aceite ou termo pendente; nunca a quem recusou)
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
import { FERRAMENTA_CORRETOR, RUBRICA_VINHETA, RUBRICA_VINHETA_VERSAO, SISTEMA_CORRETOR, SLOTS, montarPrompt, notaDaVinheta, validarVinheta } from "../_shared/pesquisa-vinheta.ts";
import { Resend } from "https://esm.sh/resend@4.0.0";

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

    const { data: vgsRaw } = await db.from("research_vignettes").select("*").eq("project_id", projectId).order("slot");
    const vgs: any[] = vgsRaw || [];
    const vgPorId = new Map<string, any>(vgs.map((x) => [x.id, x]));

    if (action === "obter") {
      const { data: turmas } = await db.from("research_project_classes").select("class_id, condition_label, vinheta_code, vinheta_pos_aberta, vinheta_pre_prazo, vinheta_pos_prazo").eq("project_id", projectId);
      const { data: lembs } = await db.from("research_vignette_lembretes").select("class_id, moment, student_email, sent_at").eq("project_id", projectId).limit(20000);
      const ids = (turmas || []).map((t: any) => t.class_id);
      const { data: nomes } = ids.length ? await db.from("classes").select("id, name").in("id", ids) : { data: [] };
      const nome = new Map((nomes || []).map((c: any) => [c.id, c.name]));
      // Médias das notas da IA por turma e momento (só de quem aceitou). Leitura para o pesquisador, não entra no pacote.
      const resps = vgs.length ? await respostasElegiveis(db, projectId) : [];
      const { data: notas } = vgs.length && resps.length ? await db.from("research_vignette_scores").select("response_id, scorer, score").eq("project_id", projectId) : { data: [] };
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
        vinhetas: vgs, rubrica: RUBRICA_VINHETA, rubrica_versao: RUBRICA_VINHETA_VERSAO, pct_docente: PCT_DOCENTE,
        turmas: (turmas || []).map((t: any) => ({
          class_id: t.class_id, nome: nome.get(t.class_id) || "", condicao: t.condition_label || "", codigo: t.vinheta_code, pos_aberta: t.vinheta_pos_aberta, pre_prazo: t.vinheta_pre_prazo, pos_prazo: t.vinheta_pos_prazo,
          lembretes_pre: new Set((lembs || []).filter((l: any) => l.class_id === t.class_id && l.moment === "pre").map((l: any) => l.student_email)).size,
          lembretes_pos: new Set((lembs || []).filter((l: any) => l.class_id === t.class_id && l.moment === "pos").map((l: any) => l.student_email)).size,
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
      const slot = SLOTS.find((x) => x === b.slot);
      if (!slot) return json({ error: "Informe a vinheta A ou B." }, 400);
      const atual = vgs.find((x) => x.slot === slot);
      if (atual) {
        const { count } = await db.from("research_vignette_responses").select("id", { count: "exact", head: true }).eq("vignette_id", atual.id);
        if ((count || 0) > 0) return json({ error: "A vinheta já tem respostas e não pode mais ser alterada." }, 409);
      }
      const v = validarVinheta(b);
      if (!v.ok) return json({ error: v.erro }, 400);
      const { error } = await db.from("research_vignettes").upsert({ project_id: projectId, slot, ...v.v }, { onConflict: "project_id,slot" });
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
        if (vgs.length < 2) return json({ error: "Crie as duas vinhetas (A e B) primeiro." }, 409);
        patch.vinheta_pos_aberta = b.pos_aberta;
      }
      for (const [campo, coluna] of [["pre_prazo", "vinheta_pre_prazo"], ["pos_prazo", "vinheta_pos_prazo"]] as const) {
        if (!(campo in b)) continue;
        if (b[campo] === null || b[campo] === "") { patch[coluna] = null; continue; }
        const t = new Date(String(b[campo]));
        if (Number.isNaN(t.getTime())) return json({ error: "Data de prazo inválida." }, 400);
        patch[coluna] = t.toISOString();
      }
      if (!Object.keys(patch).length) return json({ error: "Nada a alterar." }, 400);
      const { error } = await db.from("research_project_classes").update(patch).eq("project_id", projectId).eq("class_id", classId);
      if (error) return json({ error: error.code === "23505" ? "Código repetido, tente de novo." : error.message }, 500);
      return json({ ok: true });
    }

    if (!vgs.length) return json({ error: "O projeto não tem vinheta." }, 409);

    if (action === "lembrete") {
      const classId = typeof b.class_id === "string" && UUID.test(b.class_id) ? b.class_id : null;
      const momento = b.moment === "pos" ? "pos" : b.moment === "pre" ? "pre" : null;
      if (!classId || !momento) return json({ error: "Dados inválidos" }, 400);
      if (proj.status === "encerrado") return json({ error: "Projeto encerrado" }, 409);
      if (vgs.length < 2) return json({ error: "Crie as duas vinhetas (A e B) primeiro." }, 409);
      const { data: vinc } = await db.from("research_project_classes").select("vinheta_code, vinheta_pos_aberta, vinheta_pre_prazo, vinheta_pos_prazo").eq("project_id", projectId).eq("class_id", classId).maybeSingle();
      if (!vinc?.vinheta_code) return json({ error: "A turma ainda não tem código." }, 409);
      if (momento === "pos" && !vinc.vinheta_pos_aberta) return json({ error: "Libere o \"depois\" antes de avisar a turma." }, 409);
      const prazo = momento === "pre" ? vinc.vinheta_pre_prazo : vinc.vinheta_pos_prazo;
      if (!prazo) return json({ error: "Defina o prazo desta etapa antes de enviar o lembrete." }, 409);
      if (new Date(prazo).getTime() < Date.now()) return json({ error: "O prazo desta etapa já passou. Estenda a data para poder avisar." }, 409);

      const { data: roster } = await db.from("class_students").select("student_email, student_name").eq("class_id", classId).limit(2000);
      const { data: resp } = await db.from("research_vignette_responses").select("moment, student_email").eq("project_id", projectId).limit(20000);
      const fez = (m: string) => new Set((resp || []).filter((r: any) => r.moment === m).map((r: any) => norm(r.student_email)));
      const jaMomento = fez(momento), jaPre = fez("pre");
      const corte = new Date(Date.now() - 20 * 3600 * 1000).toISOString();
      const { data: recentes } = await db.from("research_vignette_lembretes").select("student_email").eq("project_id", projectId).eq("class_id", classId).eq("moment", momento).gt("sent_at", corte).limit(20000);
      const recente = new Set((recentes || []).map((r: any) => norm(r.student_email)));

      const alvos: { email: string; nome: string }[] = [];
      const cont = { ja_responderam: 0, recusaram: 0, sem_antes: 0, recentes: 0 };
      const vistos = new Set<string>();
      for (const s of roster || []) {
        const email = norm(s.student_email);
        if (!email || vistos.has(email)) continue;
        vistos.add(email);
        if (jaMomento.has(email)) { cont.ja_responderam++; continue; }
        if (momento === "pos" && !jaPre.has(email)) { cont.sem_antes++; continue; }
        const dec = (await decisaoDoAluno(db, projectId, email)).decisao;
        if (dec === "recusado" || dec === "revogado") { cont.recusaram++; continue; }
        if (recente.has(email)) { cont.recentes++; continue; }
        alvos.push({ email, nome: String(s.student_name || "") });
      }
      if (b.simular === true) return json({ ok: true, simulacao: true, enviaria: alvos.length, ...cont });

      const chave = Deno.env.get("RESEND_API_KEY");
      if (!chave) return json({ error: "RESEND_API_KEY não configurada" }, 500);
      const resend = new Resend(chave);
      const origem = typeof b.site_url === "string" && /^https?:\/\/[^\s/]+$/i.test(b.site_url) ? b.site_url : (req.headers.get("origin") || "https://examcraft-studio-45.lovable.app");
      const link = `${origem}/pesquisa-vinheta?codigo=${vinc.vinheta_code}`;
      const prazoTxt = new Date(prazo).toLocaleString("pt-BR", { timeZone: "America/Fortaleza", dateStyle: "short", timeStyle: "short" });
      const etapa = momento === "pre" ? "primeira etapa (antes do Júri)" : "segunda etapa (depois do Júri)";
      const esc = (t: unknown) => String(t ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
      let enviados = 0; const erros: string[] = [];
      for (const a of alvos) {
        try {
          const { error } = await resend.emails.send({
            from: "ProvaFácil <noreply@tbl.posologia.app>",
            to: [a.email],
            subject: `Lembrete: caso curto do Júri Simulado (${momento === "pre" ? "antes" : "depois"}), prazo ${prazoTxt}`,
            html: `<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
              <h1 style="color: #1a1a2e; font-size: 22px;">Caso curto do Júri Simulado</h1>
              <p style="color: #555; font-size: 16px; line-height: 1.6;">Olá${a.nome ? `, <strong>${esc(a.nome)}</strong>` : ""}! Falta responder a <strong>${etapa}</strong>: um caso curto com a sua decisão e uma justificativa escrita (cerca de 10 minutos). O prazo é <strong>${esc(prazoTxt)}</strong>.</p>
              <p style="color: #555; font-size: 16px; line-height: 1.6;">Você vai ler o termo da pesquisa antes de qualquer pergunta e pode recusar sem nenhum efeito na sua nota. O caso não vale nota.</p>
              <div style="text-align: center; margin: 30px 0;"><a href="${link}" style="background-color: #6366f1; color: white; padding: 14px 28px; text-decoration: none; border-radius: 8px; font-size: 16px; font-weight: bold;">Responder agora</a></div>
              <p style="color: #888; font-size: 14px;">Código da turma: <strong>${esc(vinc.vinheta_code)}</strong>. Use o mesmo e-mail em que você recebeu esta mensagem.</p>
            </div>`,
          });
          if (error) { erros.push(`${a.email}: ${JSON.stringify(error)}`); continue; }
          await db.from("research_vignette_lembretes").insert({ project_id: projectId, class_id: classId, moment: momento, student_email: a.email });
          enviados++;
        } catch (e) { erros.push(`${a.email}: ${(e as Error).message}`); }
      }
      return json({ ok: true, enviados, erros, ...cont });
    }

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
          const vigDaResposta = vgPorId.get(r.vignette_id);
          if (!vigDaResposta) throw new Error("vinheta da resposta não encontrada");
          const prompt = montarPrompt(vigDaResposta, r.decision, limpador.limpar(r.justification));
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
        .map((r: any) => { const vr = vgPorId.get(r.vignette_id); return { id: r.id, decisao: (vr?.options as { id: string; text: string }[] | undefined)?.find((o) => o.id === r.decision)?.text || r.decision, justificativa: r.justification, caso: vr ? { scenario: vr.scenario, question: vr.question, justification_prompt: vr.justification_prompt } : null, _o: Math.random() }; })
        .sort((a: any, c: any) => a._o - c._o).slice(0, 10).map(({ _o, ...x }: any) => x);
      return json({ ok: true, fila, rubrica: RUBRICA_VINHETA });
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
