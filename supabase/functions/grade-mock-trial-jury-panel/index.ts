// Edge function: grade-mock-trial-jury-panel
// Avalia, via IA, o desempenho do GRUPO DE JURADOS (júri técnico) em um caso de Júri Simulado (rubrica v2).
// Critérios (pesos em _shared/mock-trial-rubrics.ts): qualidade das perguntas, ponderação equilibrada, fundamentação do veredito.
// A IA recebe o processo inteiro, o gabarito do professor, as anotações do juiz (que registram as perguntas feitas em voz alta)
// e os envios do júri, da acusação e da defesa. A nota geral é calculada aqui. A nota final do júri combina esta com a do professor.
// Persiste em mock_trial_evaluations com evaluator_type='ai_jury_panel', evaluated_role='jury'.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { forbidden, getUserId, unauthorized } from "../_shared/auth-guard.ts";
import { callAiWithFallback } from "../_shared/ai-caller.ts";
import { logAiOutput } from "../_shared/ai-output-log.ts";
import { lerJuiz2, podeSegundoJuiz } from "../_shared/research-juiz2.ts";
import { AI_JURY_CRITERIA, SCORE_BANDS, weightedCriteriaScore } from "../_shared/mock-trial-rubrics.ts";
import { DATA_NOTICE, formatResponses, rubricToPrompt, saveAiEvaluations, validateEvaluationCall } from "../_shared/mock-trial-ai.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const corpo = await req.json();
    const { session_id } = corpo;
    const juiz2 = lerJuiz2(corpo.juiz2);
    if (!session_id) {
      return new Response(JSON.stringify({ error: "session_id obrigatório" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Sem login do professor não passa, antes de qualquer consulta
    const uid = await getUserId(req);
    if (!uid) return unauthorized(corsHeaders);

    const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

    const { data: session, error: sErr } = await sb
      .from("mock_trial_sessions")
      .select("*, mock_trial_cases(*)")
      .eq("id", session_id)
      .single();
    if (sErr || !session) throw new Error("Sessão não encontrada");

    const caseRow: any = session.mock_trial_cases;
    if (!caseRow) throw new Error("Caso não encontrado");

    // Só o professor dono do júri pode pedir a avaliação (o identificador da sessão é visível ao aluno)
    const { data: dono } = await sb.from("mock_trials").select("user_id").eq("id", caseRow.mock_trial_id).maybeSingle();
    if (!dono || dono.user_id !== uid) return forbidden(corsHeaders);
    if (juiz2) {
      const v = await podeSegundoJuiz(sb, uid, corpo.project_id, "juri", String(session_id));
      if (!v.ok) return new Response(JSON.stringify({ error: `Segundo juiz não permitido: ${v.motivo}.` }), { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const { data: assignments } = await sb
      .from("mock_trial_assignments")
      .select("*")
      .eq("case_id", caseRow.id);

    const juryAssign = assignments?.find((a: any) => a.role === "jury");
    if (!juryAssign) throw new Error("Este processo não tem grupo de júri técnico distribuído.");

    const { data: groups } = await sb
      .from("mock_trial_groups")
      .select("*")
      .eq("mock_trial_id", caseRow.mock_trial_id);
    const groupName = (id: string) => {
      const g: any = (groups || []).find((x: any) => x.id === id);
      return g ? g.name || `Grupo ${g.group_number}` : "grupo";
    };

    const { data: forms } = await sb
      .from("mock_trial_forms")
      .select("*")
      .eq("mock_trial_id", caseRow.mock_trial_id);

    const { data: responses } = await sb
      .from("mock_trial_responses")
      .select("*")
      .eq("session_id", session_id);

    const responsesByRole = (role: string) => {
      const formIds = (forms || []).filter((f: any) => f.target_role === role).map((f: any) => f.id);
      return (responses || []).filter((r: any) => formIds.includes(r.form_id));
    };

    if (responsesByRole("jury").length === 0) {
      throw new Error("Nenhum jurado enviou formulário ainda.");
    }

    const text = (role: string) => formatResponses(responsesByRole(role), forms || [], groupName);

    const gabarito = [
      caseRow.learning_objectives ? `OBJETIVOS E PLACAR DE FATOS (inclui os FATOS-ÂNCORA):\n${caseRow.learning_objectives}` : "",
      caseRow.teacher_guide ? `GUIA DO PROFESSOR:\n${caseRow.teacher_guide}` : "",
    ].filter(Boolean).join("\n\n") || "(o processo não tem gabarito cadastrado)";

    const prompt = `Você é um avaliador imparcial responsável por avaliar o desempenho do JÚRI TÉCNICO em um Júri Simulado clínico-jurídico de Farmácia.
Atribua notas de 0 a 10 a cada critério abaixo. A nota geral é calculada pelo sistema com os pesos indicados: devolva só os critérios e o feedback.

${DATA_NOTICE}

RÉGUA (vale para todos os critérios): ${SCORE_BANDS.map((b) => `${b.range} ${b.name}`).join(" · ")}. Use os quatro níveis; evite concentrar todas as notas entre 7 e 8.

RUBRICA:
${rubricToPrompt(AI_JURY_CRITERIA)}

PRINCÍPIOS:
- Compare CRITICAMENTE o que o júri registrou com o que acusação e defesa entregaram e com o processo.
- O júri não é avaliado por ter "acertado" o veredito, e sim por ter decidido com base nas provas. Use o gabarito só como referência do que era decisivo ou ambíguo.
- As perguntas feitas em voz alta aparecem nas anotações do juiz e nos envios. Se o júri só registrou observações superficiais ou não registrou perguntas, a nota de "qualidade das perguntas" deve ser baixa.
- Um júri que ignora evidências fortes ou despreza contra-argumentos relevantes pontua baixo em "ponderação equilibrada".
- Justifique com 3 a 6 frases em 2ª pessoa do plural ("Vocês..."), em tom de feedback formativo, citando o que sustenta cada critério.

=== CASO ===
Título: ${caseRow.title}
Número: ${caseRow.case_number || "-"}

<processo>
${caseRow.process_content || "(sem texto)"}
</processo>

<gabarito_do_professor>
${gabarito}
</gabarito_do_professor>

<anotacoes_do_juiz>
${session.judge_notes || "(sem anotações)"}
</anotacoes_do_juiz>

<envios_do_juri_tecnico grupo="${groupName(juryAssign.group_id)}">
${text("jury")}
</envios_do_juri_tecnico>

<envios_da_acusacao>
${text("prosecution")}
</envios_da_acusacao>

<envios_da_defesa>
${text("defense")}
</envios_da_defesa>

Retorne via tool call a avaliação estruturada do júri técnico.`;

    const { response: aiResp, provider, model, fallbackReason } = await callAiWithFallback({
      model: "pro",
      ...(juiz2 ? { route: juiz2, noFallback: true } : {}),
      messages: [
        { role: "system", content: "Você avalia o desempenho do júri técnico de Júri Simulado de forma rigorosa, justa e fundamentada nas evidências apresentadas." },
        { role: "user", content: prompt },
      ],
      tools: [{
        type: "function",
        function: {
          name: "submit_jury_evaluation",
          description: "Envia a avaliação por critério do grupo de Júri Técnico.",
          parameters: {
            type: "object",
            properties: {
              criteria: {
                type: "object",
                properties: Object.fromEntries(AI_JURY_CRITERIA.map((c) => [c.id, { type: "number", minimum: 0, maximum: 10 }])),
                required: AI_JURY_CRITERIA.map((c) => c.id),
                additionalProperties: false,
              },
              feedback: { type: "string", description: "Feedback formativo em 2ª pessoa do plural." },
            },
            required: ["criteria", "feedback"],
            additionalProperties: false,
          },
        },
      }],
      tool_choice: { type: "function", function: { name: "submit_jury_evaluation" } },
      validate: (data: any) => validateEvaluationCall(data, [{ key: null, criteria: AI_JURY_CRITERIA }]),
    });

    if (!aiResp.ok) {
      const errText = await aiResp.text();
      console.error("IA error:", aiResp.status, errText);
      if (aiResp.status === 429) {
        return new Response(JSON.stringify({ error: "Limite de requisições atingido. Tente novamente em instantes." }), { status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      throw new Error(`IA: ${aiResp.status}`);
    }

    const aiData = await aiResp.json();
    const toolCall = aiData?.choices?.[0]?.message?.tool_calls?.[0];
    if (!toolCall) throw new Error("IA não retornou avaliação estruturada");
    const raw = JSON.parse(toolCall.function.arguments);

    const score = weightedCriteriaScore(raw.criteria, AI_JURY_CRITERIA);
    if (score == null) throw new Error("IA devolveu critérios inválidos");
    const criteria: Record<string, number> = {};
    for (const c of AI_JURY_CRITERIA) criteria[c.id] = Number(raw.criteria[c.id]);
    const evaluation = { score, criteria, feedback: String(raw.feedback).trim() };

    // Segundo juiz (pesquisa): só registra a nota do outro provedor, sem mexer nas avaliações do júri.
    if (juiz2) {
      await logAiOutput({
        module: "juri_painel_juiz2", functionName: "grade-mock-trial-jury-panel", refTable: "mock_trial_sessions", refId: String(session_id), actorUserId: uid,
        meta: { provider, model, fallbackReason }, systemPrompt: "Você avalia o desempenho do júri técnico de Júri Simulado de forma rigorosa, justa e fundamentada nas evidências apresentadas.", input: prompt,
        rubricVersion: "juri_tecnico", rubric: AI_JURY_CRITERIA.map((c) => ({ id: c.id, texto: c.label, peso: c.weight })), output: { ...raw, _nota: { jury: evaluation.score } },
      });
      return new Response(JSON.stringify({ ok: true, juiz2: true, nota: { jury: evaluation.score }, provider, model }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    await saveAiEvaluations(sb, [{
      session_id,
      case_id: caseRow.id,
      group_id: juryAssign.group_id,
      evaluated_role: "jury",
      evaluator_type: "ai_jury_panel",
      score: evaluation.score,
      max_score: 10,
      criteria_json: evaluation.criteria,
      feedback: evaluation.feedback,
      ai_generated: true,
      edited_by_teacher: false,
    }], { provider, model });
    await logAiOutput({
      module: "juri_painel", functionName: "grade-mock-trial-jury-panel", refTable: "mock_trial_sessions", refId: String(session_id), actorUserId: uid,
      meta: { provider, model, fallbackReason }, systemPrompt: "Você avalia o desempenho do júri técnico de Júri Simulado de forma rigorosa, justa e fundamentada nas evidências apresentadas.", input: prompt,
      // _nota guarda a nota geral que a IA deu, para o pacote de pesquisa comparar com a nota final mesmo se o docente editar.
      rubricVersion: "juri_tecnico", rubric: AI_JURY_CRITERIA.map((c) => ({ id: c.id, texto: c.label, peso: c.weight })), output: { ...raw, _nota: { jury: evaluation.score } },
    });

    return new Response(JSON.stringify({ ok: true, evaluation, provider, model }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("grade-mock-trial-jury-panel error:", e);
    return new Response(
      JSON.stringify({ error: e instanceof Error ? e.message : "Erro desconhecido" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
