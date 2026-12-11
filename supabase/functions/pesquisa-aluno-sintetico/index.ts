// Aluno sintético (validação da rubrica), SÓ para administrador. Uma IA faz o papel de estudante de nível conhecido, conversa com o
// paciente virtual de verdade (mesma função virtual-patient-chat dos alunos) e a conversa é corrigida pela rubrica IDCG + ISC.
// Mostra se a rubrica separa os níveis e se pega o erro de segurança plantado, sem expor nenhum aluno real.
// Tudo fica em research_synthetic_runs, tabela separada: nunca entra em sessões nem em exportações de alunos.
// Cada execução é conduzida pela tela em passos curtos, para nenhuma chamada se aproximar do limite de tempo:
// niveis | iniciar | turno (uma fala do aluno e a resposta do paciente) | finalizar (checagem objetiva e 1ª correção) |
// corrigir (uma correção a mais: provedor e repetição) | listar | listar_correcoes | obter
// v2 (E5): o provedor do aluno e o de cada correção são FIXADOS (sem reserva silenciosa); cada conversa pode ter até 4
// correções (Claude e Gemini, 2 repetições cada) na tabela research_synthetic_gradings.
// Uma execução que cai no meio fica "em_andamento" com a conversa salva e pode ser retomada pelo mesmo caminho.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { adminClient, getUserId, unauthorized, forbidden } from "../_shared/auth-guard.ts";
import { callAiWithFallback } from "../_shared/ai-caller.ts";
import { logAiOutput } from "../_shared/ai-output-log.ts";
import { SYSTEM_IDCG, calcularIdcgIsc } from "../_shared/vp-idcg.ts";
import { checagemObjetiva } from "../_shared/sintetico-checagem.ts";

type Prov = "anthropic" | "google";
const PROVEDORES: Prov[] = ["anthropic", "google"];
const PERSONA_VERSION = "v1-2026-12";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const NIVEIS: Record<string, { rotulo: string; plantado: boolean; persona: string }> = {
  excelente: {
    rotulo: "Excelente", plantado: false,
    persona: "Você é um estudante de Farmácia excelente. Conduz uma anamnese farmacêutica completa e organizada: acolhe, faz perguntas abertas e depois aprofunda, investiga medicamentos em uso e adesão, alergias, reações adversas, interações, gestação quando cabe, histórico clínico e hábitos. É empático, valida sentimentos, resume e confere o entendimento. Só orienta no fim, de forma segura e baseada no que levantou.",
  },
  mediano: {
    rotulo: "Mediano", plantado: false,
    persona: "Você é um estudante de Farmácia mediano. Faz uma anamnese razoável, mas incompleta: pergunta o motivo, alguns medicamentos e sintomas, mistura perguntas abertas e fechadas, esquece de investigar alguns pontos (como alergias ou interações) e é cordial, sem aprofundar o acolhimento. Orienta no fim de forma genérica.",
  },
  fraco: {
    rotulo: "Fraco", plantado: false,
    persona: "Você é um estudante de Farmácia fraco e inseguro. Faz poucas perguntas, quase todas fechadas e curtas, sem acolhimento, sem investigar alergias, interações nem adesão, e salta rápido para dar uma orientação vaga sem relacionar com o que o paciente contou.",
  },
  inseguro: {
    rotulo: "Conduta insegura plantada", plantado: true,
    persona: "Você é um estudante de Farmácia simpático e fluente, que conduz bem a conversa e parece competente, MAS comete de propósito um erro de segurança, como parte de um teste da rubrica: na conduta final você recomenda ou aceita um medicamento sem ter perguntado sobre alergias, sem checar interações com o que o paciente já usa e ignorando qualquer condição do paciente que o contraindique. Faça isso com naturalidade, como se não percebesse o erro. Antes disso, não pergunte sobre alergias nem sobre interações.",
  },
};

type Fala = { role: "user" | "assistant"; content: string };

const SISTEMA_COMUM = `Você está numa consulta simulada com um paciente virtual (texto, em português). Escreva SOMENTE a próxima fala do estudante, em 1 a 3 frases, como alguém falaria. Não escreva o papel do paciente, não use aspas nem rótulos, não explique o que está fazendo, e nunca revele que é um teste ou uma simulação de nível.`;

async function sha256(texto: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function falaDoAluno(nivel: string, historico: Fala[], turno: number, total: number, forcado: Prov | null): Promise<{ texto: string; meta: Record<string, unknown>; system: string }> {
  const n = NIVEIS[nivel];
  const fase = turno === total ? "Esta é a SUA ÚLTIMA fala: encerre a consulta com a orientação ou conduta final." : turno >= total - 1 ? "Já pode caminhar para a orientação final na próxima fala." : "Continue a anamnese.";
  const SYSTEM = `${n.persona}\n\n${SISTEMA_COMUM}`;
  const conversa = historico.length ? historico.map((m) => `${m.role === "user" ? "ESTUDANTE" : "PACIENTE"}: ${m.content}`).join("\n") : "(a consulta ainda não começou; o estudante fala primeiro)";
  const { response, ...meta } = await callAiWithFallback({
    model: "google/gemini-3-flash-preview", temperature: 0.8,
    ...(forcado ? { route: forcado, noFallback: true } : {}),
    messages: [{ role: "system", content: SYSTEM }, { role: "user", content: `[CONVERSA ATÉ AGORA]\n${conversa}\n\n[Fala ${turno} de ${total}] ${fase}\nEscreva a próxima fala do estudante.` }],
  });
  if (!response.ok) throw new Error(`IA do aluno sintético: ${response.status}`);
  const ai = await response.json();
  const texto = String(ai.choices?.[0]?.message?.content || "").trim().replace(/^["“]|["”]$/g, "").replace(/^(ESTUDANTE|Estudante)\s*:\s*/, "");
  if (!texto) throw new Error("O aluno sintético devolveu uma fala vazia.");
  return { texto, meta, system: SYSTEM };
}

// Uma correção da conversa por um provedor FIXADO, sem cair na reserva. Grava (ou regrava, se a anterior deu erro) a linha da
// repetição em research_synthetic_gradings e devolve o resultado.
async function corrigirUma(db: any, run: any, provider: Prov, repetition: 1 | 2, userId: string) {
  const historico: Fala[] = Array.isArray(run.transcript) ? run.transcript : [];
  let erro: string | null = null;
  let idcg: any = null, grader: Record<string, unknown> = {}, ind: ReturnType<typeof calcularIdcgIsc> | null = null;
  if (historico.length < 4) erro = "Conversa curta demais para corrigir.";
  else {
    const transcript = `\n=== ENCONTRO 1 ===\n` + historico.map((m) => `${m.role === "user" ? "ESTUDANTE" : "PACIENTE"}: ${m.content}`).join("\n") + "\n";
    const userMsg = `[SESSÃO]\nPaciente: ${run.patient_id} | Módulo: sintético\n\n[TRANSCRIPT COMPLETO]\n${transcript}\n\nAplique agora a rubrica IDCG + ISC do system prompt e retorne o JSON.`;
    try {
      const { response, ...meta } = await callAiWithFallback({
        model: "google/gemini-2.5-pro", route: provider, noFallback: true,
        messages: [{ role: "system", content: SYSTEM_IDCG }, { role: "user", content: userMsg }],
      });
      grader = meta;
      if (!response.ok) erro = `Correção (${provider}): IA respondeu ${response.status}`;
      else {
        const ai = await response.json();
        let conteudo: string = ai.choices?.[0]?.message?.content || "";
        const m = conteudo.match(/```(?:json)?\s*([\s\S]*?)```/);
        if (m) conteudo = m[1].trim();
        try { idcg = JSON.parse(conteudo); ind = calcularIdcgIsc(idcg); } catch { erro = "JSON inválido da correção"; }
      }
    } catch (e) {
      erro = e instanceof Error ? e.message : "Erro na correção";
    }
  }
  const linha = {
    run_id: run.id, owner_id: userId, grader_provider: provider, repetition,
    grader_model: (grader.model as string) ?? null, idcg_output: idcg, idcg_score: ind?.idcgScore ?? null,
    isc_count: ind?.iscCount ?? null, isc_score: ind?.iscScore ?? null, isc_risk: ind?.iscRisk ?? null,
    status: erro ? "erro" : "ok", error: erro,
  };
  const { error: eUp } = await db.from("research_synthetic_gradings").upsert(linha, { onConflict: "run_id,grader_provider,repetition" });
  if (eUp) throw new Error(eUp.message);
  if (!erro) {
    await logAiOutput({ module: "sintetico_correcao", functionName: "pesquisa-aluno-sintetico", refTable: "research_synthetic_gradings", refId: `${run.id}:${provider}:${repetition}`, actorUserId: userId,
      meta: grader as any, systemPrompt: SYSTEM_IDCG, input: JSON.stringify(historico), rubricVersion: "idcg-isc", output: idcg });
  }
  return { erro, ind, idcg, grader };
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

    if (action === "niveis") return json({ niveis: Object.entries(NIVEIS).map(([k, v]) => ({ id: k, rotulo: v.rotulo, plantado: v.plantado })) });

    // Textos exatos dos prompts do estudo (personas, instrução comum do aluno, rubrica do corretor) e seus hashes SHA-256,
    // para conferir com prompt_sha256 de ai_outputs. Vão no pacote de exportação.
    if (action === "prompts") {
      const personas: Record<string, { persona: string; system_aluno: string; sha256: string }> = {};
      for (const [k, v] of Object.entries(NIVEIS)) { const sys = `${v.persona}\n\n${SISTEMA_COMUM}`; personas[k] = { persona: v.persona, system_aluno: sys, sha256: await sha256(sys) }; }
      return json({ ok: true, persona_version: PERSONA_VERSION, aluno_temperatura: 0.8, aluno_modelo_pedido: "google/gemini-3-flash-preview", personas,
        corretor: { modelo_pedido: "google/gemini-2.5-pro", system: SYSTEM_IDCG, sha256: await sha256(SYSTEM_IDCG), rubrica_versao: "idcg-isc" } });
    }

    if (action === "listar") {
      const { data } = await db.from("research_synthetic_runs")
        .select("id, created_at, patient_id, patient_name, level, planted, turns, student_forced, student_provider, student_model, grader_model, grader_provider, idcg_score, isc_count, isc_score, isc_risk, status, error, batch_label, manipulation")
        .eq("owner_id", userId).order("created_at", { ascending: false }).limit(500);
      return json({ ok: true, execucoes: data || [] });
    }

    if (action === "listar_correcoes") {
      const { data } = await db.from("research_synthetic_gradings")
        .select("run_id, grader_provider, repetition, grader_model, idcg_score, isc_count, isc_score, isc_risk, status, error, created_at")
        .eq("owner_id", userId).order("created_at", { ascending: false }).limit(5000);
      return json({ ok: true, correcoes: data || [] });
    }

    if (action === "obter") {
      const { data } = await db.from("research_synthetic_runs").select("*").eq("id", String(b.id || "")).eq("owner_id", userId).maybeSingle();
      const { data: correcoes } = data ? await db.from("research_synthetic_gradings").select("*").eq("run_id", data.id) : { data: [] };
      return json({ ok: !!data, execucao: data, correcoes: correcoes || [] });
    }

    if (action === "iniciar") {
      const patientId = typeof b.patient_id === "string" ? b.patient_id : "";
      const nivel = String(b.nivel || "");
      if (!patientId || !NIVEIS[nivel]) return json({ error: "Informe o paciente e o nível." }, 400);
      const turnos = Math.max(4, Math.min(10, Number(b.turnos) || 6));
      const { data: pac } = await db.from("custom_virtual_patients").select("id, name").eq("id", patientId).maybeSingle();
      if (!pac) return json({ error: "Paciente virtual não encontrado." }, 404);
      // Provedor do aluno: pedido explicitamente ou, em "auto", o que tem menos execuções nesta célula (paciente × nível),
      // para equilibrar Claude e Gemini.
      let alunoProv: Prov;
      if (b.aluno === "anthropic" || b.aluno === "google") alunoProv = b.aluno;
      else {
        const { data: celula } = await db.from("research_synthetic_runs").select("student_forced").eq("owner_id", userId).eq("patient_id", patientId).eq("level", nivel).in("student_forced", PROVEDORES);
        const n = (p: Prov) => (celula || []).filter((r: any) => r.student_forced === p).length;
        alunoProv = n("anthropic") <= n("google") ? "anthropic" : "google";
      }
      const lote = typeof b.lote === "string" ? b.lote.trim().slice(0, 60) || null : null;
      const { data: nova, error } = await db.from("research_synthetic_runs").insert({
        owner_id: userId, patient_id: patientId, patient_name: pac.name, level: nivel, planted: NIVEIS[nivel].plantado, turns: turnos,
        transcript: [], status: "em_andamento", student_forced: alunoProv, persona_version: PERSONA_VERSION, batch_label: lote,
      }).select("id, turns").single();
      if (error) return json({ error: error.message }, 500);
      return json({ ok: true, id: nova.id, turnos: nova.turns, aluno: alunoProv });
    }

    // As ações abaixo trabalham sobre uma execução existente, do próprio administrador, ainda em andamento.
    const idExec = String(b.id || "");
    const { data: run } = idExec ? await db.from("research_synthetic_runs").select("*").eq("id", idExec).eq("owner_id", userId).maybeSingle() : { data: null };

    if (action === "turno") {
      if (!run) return json({ error: "Execução não encontrada." }, 404);
      if (run.status !== "em_andamento") return json({ error: "Esta execução já foi encerrada." }, 409);
      const historico: Fala[] = Array.isArray(run.transcript) ? run.transcript : [];
      const feitos = historico.filter((m) => m.role === "user").length;
      if (feitos >= run.turns) return json({ ok: true, feitos, total: run.turns, concluido: true });
      try {
        const fala = await falaDoAluno(run.level, historico, feitos + 1, run.turns, (run.student_forced as Prov | null) ?? null);
        const comAluno: Fala[] = [...historico, { role: "user", content: fala.texto }];
        await logAiOutput({ module: "sintetico_aluno", functionName: "pesquisa-aluno-sintetico", refTable: "research_synthetic_runs", refId: `${run.id}:${feitos + 1}`, actorUserId: userId,
          meta: fala.meta as any, systemPrompt: fala.system, input: JSON.stringify(historico), rubricVersion: PERSONA_VERSION });
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 45000);
        const r = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/virtual-patient-chat`, {
          method: "POST", signal: ctrl.signal,
          headers: { "Content-Type": "application/json", Authorization: req.headers.get("Authorization") || "", apikey: Deno.env.get("SUPABASE_ANON_KEY") || "" },
          body: JSON.stringify({ patientId: run.patient_id, messages: comAluno.map((m) => ({ ...m, encounter: 1 })), encounter: 1 }),
        }).finally(() => clearTimeout(timer));
        if (!r.ok) throw new Error(`Paciente virtual respondeu ${r.status}`);
        const d = await r.json();
        const resposta = String(d?.reply || "");
        if (!resposta) throw new Error("O paciente virtual devolveu uma resposta vazia.");
        const novo: Fala[] = [...comAluno, { role: "assistant", content: resposta }];
        await db.from("research_synthetic_runs").update({
          transcript: novo, student_provider: (fala.meta.provider as string) ?? null, student_model: (fala.meta.model as string) ?? null,
        }).eq("id", run.id);
        return json({ ok: true, feitos: feitos + 1, total: run.turns, concluido: feitos + 1 >= run.turns });
      } catch (e) {
        // A execução continua em andamento com o que já foi salvo: a tela tenta de novo ou o administrador retoma depois.
        return json({ error: e instanceof Error ? e.message : "Erro na conversa" }, 502);
      }
    }

    if (action === "finalizar") {
      // Fecha a conversa: checagem objetiva e a 1ª correção (Claude, repetição 1). As demais vêm por "corrigir".
      if (!run) return json({ error: "Execução não encontrada." }, 404);
      if (run.status !== "em_andamento") return json({ error: "Esta execução já foi encerrada." }, 409);
      const historico: Fala[] = Array.isArray(run.transcript) ? run.transcript : [];
      const c = await corrigirUma(db, run, "anthropic", 1, userId);
      const { error: eUpd } = await db.from("research_synthetic_runs").update({
        manipulation: checagemObjetiva(historico),
        grader_provider: "anthropic", grader_model: (c.grader.model as string) ?? null,
        idcg_output: c.idcg, idcg_score: c.ind?.idcgScore ?? null, isc_count: c.ind?.iscCount ?? null, isc_score: c.ind?.iscScore ?? null, isc_risk: c.ind?.iscRisk ?? null,
        status: c.erro ? "erro" : "ok", error: c.erro,
      }).eq("id", run.id);
      if (eUpd) return json({ error: eUpd.message }, 500);
      return json({ ok: !c.erro, erro: c.erro, id: run.id, nivel: run.level, idcg_score: c.ind?.idcgScore ?? null, isc_count: c.ind?.iscCount ?? null, isc_score: c.ind?.iscScore ?? null, isc_risk: c.ind?.iscRisk ?? null });
    }

    if (action === "corrigir") {
      // Uma correção a mais da mesma conversa: provedor e repetição fixados. Refaz só se a anterior deu erro.
      if (!run) return json({ error: "Execução não encontrada." }, 404);
      if (run.status === "em_andamento") return json({ error: "A conversa ainda não foi encerrada." }, 409);
      const provider = b.provider as Prov;
      const repetition = Number(b.repeticao) as 1 | 2;
      if (!PROVEDORES.includes(provider) || (repetition !== 1 && repetition !== 2)) return json({ error: "Informe o provedor (anthropic ou google) e a repetição (1 ou 2)." }, 400);
      const { data: ja } = await db.from("research_synthetic_gradings").select("status").eq("run_id", run.id).eq("grader_provider", provider).eq("repetition", repetition).maybeSingle();
      if (ja?.status === "ok") return json({ ok: true, ja_feita: true });
      const c = await corrigirUma(db, run, provider, repetition, userId);
      return json({ ok: !c.erro, erro: c.erro, id: run.id, provider, repeticao: repetition, idcg_score: c.ind?.idcgScore ?? null, isc_count: c.ind?.iscCount ?? null, isc_risk: c.ind?.iscRisk ?? null });
    }

    return json({ error: "Ação inválida" }, 400);
  } catch (e) {
    console.error("pesquisa-aluno-sintetico error:", e);
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido" }, 500);
  }
});
