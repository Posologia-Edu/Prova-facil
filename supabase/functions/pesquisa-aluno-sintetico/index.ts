// Aluno sintético (validação da rubrica), SÓ para administrador. Uma IA faz o papel de estudante de nível conhecido, conversa com o
// paciente virtual de verdade (mesma função virtual-patient-chat dos alunos) e a conversa é corrigida pela rubrica IDCG + ISC.
// Mostra se a rubrica separa os níveis e se pega o erro de segurança plantado, sem expor nenhum aluno real.
// Tudo fica em research_synthetic_runs, tabela separada: nunca entra em sessões nem em exportações de alunos.
// Cada execução é conduzida pela tela em passos curtos, para nenhuma chamada se aproximar do limite de tempo:
// niveis | iniciar | turno (uma fala do aluno e a resposta do paciente) | finalizar (correção) | listar | obter
// Uma execução que cai no meio fica "em_andamento" com a conversa salva e pode ser retomada pelo mesmo caminho.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { adminClient, getUserId, unauthorized, forbidden } from "../_shared/auth-guard.ts";
import { callAiWithFallback } from "../_shared/ai-caller.ts";
import { logAiOutput } from "../_shared/ai-output-log.ts";
import { SYSTEM_IDCG, calcularIdcgIsc } from "../_shared/vp-idcg.ts";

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

async function falaDoAluno(nivel: string, historico: Fala[], turno: number, total: number): Promise<{ texto: string; meta: Record<string, unknown> }> {
  const n = NIVEIS[nivel];
  const fase = turno === total ? "Esta é a SUA ÚLTIMA fala: encerre a consulta com a orientação ou conduta final." : turno >= total - 1 ? "Já pode caminhar para a orientação final na próxima fala." : "Continue a anamnese.";
  const SYSTEM = `${n.persona}

Você está numa consulta simulada com um paciente virtual (texto, em português). Escreva SOMENTE a próxima fala do estudante, em 1 a 3 frases, como alguém falaria. Não escreva o papel do paciente, não use aspas nem rótulos, não explique o que está fazendo, e nunca revele que é um teste ou uma simulação de nível.`;
  const conversa = historico.length ? historico.map((m) => `${m.role === "user" ? "ESTUDANTE" : "PACIENTE"}: ${m.content}`).join("\n") : "(a consulta ainda não começou; o estudante fala primeiro)";
  const { response, ...meta } = await callAiWithFallback({
    model: "google/gemini-3-flash-preview", temperature: 0.8,
    messages: [{ role: "system", content: SYSTEM }, { role: "user", content: `[CONVERSA ATÉ AGORA]\n${conversa}\n\n[Fala ${turno} de ${total}] ${fase}\nEscreva a próxima fala do estudante.` }],
  });
  if (!response.ok) throw new Error(`IA do aluno sintético: ${response.status}`);
  const ai = await response.json();
  const texto = String(ai.choices?.[0]?.message?.content || "").trim().replace(/^["“]|["”]$/g, "").replace(/^(ESTUDANTE|Estudante)\s*:\s*/, "");
  if (!texto) throw new Error("O aluno sintético devolveu uma fala vazia.");
  return { texto, meta };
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

    if (action === "listar") {
      const { data } = await db.from("research_synthetic_runs")
        .select("id, created_at, patient_id, patient_name, level, planted, turns, student_model, grader_model, grader_provider, idcg_score, isc_count, isc_score, isc_risk, status, error")
        .eq("owner_id", userId).order("created_at", { ascending: false }).limit(500);
      return json({ ok: true, execucoes: data || [] });
    }

    if (action === "obter") {
      const { data } = await db.from("research_synthetic_runs").select("*").eq("id", String(b.id || "")).eq("owner_id", userId).maybeSingle();
      return json({ ok: !!data, execucao: data });
    }

    if (action === "iniciar") {
      const patientId = typeof b.patient_id === "string" ? b.patient_id : "";
      const nivel = String(b.nivel || "");
      if (!patientId || !NIVEIS[nivel]) return json({ error: "Informe o paciente e o nível." }, 400);
      const turnos = Math.max(4, Math.min(10, Number(b.turnos) || 6));
      const { data: pac } = await db.from("custom_virtual_patients").select("id, name").eq("id", patientId).maybeSingle();
      if (!pac) return json({ error: "Paciente virtual não encontrado." }, 404);
      const { data: nova, error } = await db.from("research_synthetic_runs").insert({
        owner_id: userId, patient_id: patientId, patient_name: pac.name, level: nivel, planted: NIVEIS[nivel].plantado, turns: turnos,
        transcript: [], status: "em_andamento",
      }).select("id, turns").single();
      if (error) return json({ error: error.message }, 500);
      return json({ ok: true, id: nova.id, turnos: nova.turns });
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
        const fala = await falaDoAluno(run.level, historico, feitos + 1, run.turns);
        const comAluno: Fala[] = [...historico, { role: "user", content: fala.texto }];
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
      if (!run) return json({ error: "Execução não encontrada." }, 404);
      if (run.status !== "em_andamento") return json({ error: "Esta execução já foi encerrada." }, 409);
      const historico: Fala[] = Array.isArray(run.transcript) ? run.transcript : [];
      let erro: string | null = null;
      let idcg: any = null, grader: Record<string, unknown> = {}, ind: ReturnType<typeof calcularIdcgIsc> | null = null;
      if (historico.length < 4) erro = "Conversa curta demais para corrigir.";
      else {
        const transcript = `\n=== ENCONTRO 1 ===\n` + historico.map((m) => `${m.role === "user" ? "ESTUDANTE" : "PACIENTE"}: ${m.content}`).join("\n") + "\n";
        const userMsg = `[SESSÃO]\nPaciente: ${run.patient_id} | Módulo: sintético\n\n[TRANSCRIPT COMPLETO]\n${transcript}\n\nAplique agora a rubrica IDCG + ISC do system prompt e retorne o JSON.`;
        try {
          const { response, ...meta } = await callAiWithFallback({
            model: "google/gemini-2.5-pro",
            messages: [{ role: "system", content: SYSTEM_IDCG }, { role: "user", content: userMsg }],
          });
          grader = meta;
          if (!response.ok) erro = `Correção: IA respondeu ${response.status}`;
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
      const { error: eUpd } = await db.from("research_synthetic_runs").update({
        grader_provider: (grader.provider as string) ?? null, grader_model: (grader.model as string) ?? null,
        idcg_output: idcg, idcg_score: ind?.idcgScore ?? null, isc_count: ind?.iscCount ?? null, isc_score: ind?.iscScore ?? null, isc_risk: ind?.iscRisk ?? null,
        status: erro ? "erro" : "ok", error: erro,
      }).eq("id", run.id);
      if (eUpd) return json({ error: eUpd.message }, 500);
      if (!erro) {
        await logAiOutput({ module: "sintetico_correcao", functionName: "pesquisa-aluno-sintetico", refTable: "research_synthetic_runs", refId: run.id, actorUserId: userId,
          meta: grader as any, systemPrompt: SYSTEM_IDCG, input: JSON.stringify(historico), rubricVersion: "idcg-isc", output: idcg });
      }
      return json({ ok: !erro, erro, id: run.id, nivel: run.level, idcg_score: ind?.idcgScore ?? null, isc_count: ind?.iscCount ?? null, isc_score: ind?.iscScore ?? null, isc_risk: ind?.iscRisk ?? null });
    }

    return json({ error: "Ação inválida" }, 400);
  } catch (e) {
    console.error("pesquisa-aluno-sintetico error:", e);
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido" }, 500);
  }
});
