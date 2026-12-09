// Edge function: grade-mock-trial-jury
// Avalia, via IA, a argumentação de Acusação e Defesa de um caso de Júri Simulado (rubrica v2).
// A IA recebe: o processo INTEIRO, o gabarito do professor (objetivos com os fatos-âncora e o guia), as anotações do juiz,
// as respostas dos jurados e as respostas dos dois grupos, já com os rótulos das perguntas.
// A IA devolve só os critérios; a nota geral é calculada aqui com os pesos de _shared/mock-trial-rubrics.ts.
// Persiste em mock_trial_evaluations (evaluator_type='ai_jury') com provedor e modelo.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { forbidden, getUserId, unauthorized } from "../_shared/auth-guard.ts";
import { callAiWithFallback } from "../_shared/ai-caller.ts";
import { logAiOutput } from "../_shared/ai-output-log.ts";
import { lerJuiz2, podeSegundoJuiz } from "../_shared/research-juiz2.ts";
import { AI_ADVOCACY_CRITERIA, SCORE_BANDS, weightedCriteriaScore } from "../_shared/mock-trial-rubrics.ts";
import { DATA_NOTICE, formatResponses, rubricToPrompt, saveAiEvaluations, validateEvaluationCall } from "../_shared/mock-trial-ai.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const criteriaSchema = {
  type: "object",
  properties: Object.fromEntries(AI_ADVOCACY_CRITERIA.map((c) => [c.id, { type: "number", minimum: 0, maximum: 10 }])),
  required: AI_ADVOCACY_CRITERIA.map((c) => c.id),
  additionalProperties: false,
};

const sideSchema = {
  type: "object",
  properties: {
    criteria: criteriaSchema,
    feedback: { type: "string", description: "2 a 4 frases que justificam as notas, citando o que no processo ou nos envios sustenta cada uma." },
  },
  required: ["criteria", "feedback"],
  additionalProperties: false,
};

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

    // Sessão + caso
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

    // Atribuições e grupos
    const { data: assignments } = await sb
      .from("mock_trial_assignments")
      .select("*")
      .eq("case_id", caseRow.id);

    const { data: groups } = await sb
      .from("mock_trial_groups")
      .select("*")
      .eq("mock_trial_id", caseRow.mock_trial_id);

    const groupName = (id: string) => {
      const g: any = (groups || []).find((x: any) => x.id === id);
      return g ? g.name || `Grupo ${g.group_number}` : "grupo";
    };

    const findGroupByRole = (role: string) =>
      assignments?.find((a: any) => a.role === role);

    const prosecutionAssign = findGroupByRole("prosecution");
    const defenseAssign = findGroupByRole("defense");
    if (!prosecutionAssign || !defenseAssign) {
      throw new Error("Caso sem distribuição completa (acusação/defesa)");
    }

    // Forms + respostas dessa sessão
    const { data: forms } = await sb
      .from("mock_trial_forms")
      .select("*")
      .eq("mock_trial_id", caseRow.mock_trial_id);

    const { data: responses } = await sb
      .from("mock_trial_responses")
      .select("*")
      .eq("session_id", session_id);

    const responsesByRole = (role: string) => {
      const formIds = (forms || [])
        .filter((f: any) => f.target_role === role)
        .map((f: any) => f.id);
      return (responses || []).filter((r: any) => formIds.includes(r.form_id));
    };

    const text = (role: string) => formatResponses(responsesByRole(role), forms || [], groupName);

    const gabarito = [
      caseRow.learning_objectives ? `OBJETIVOS E PLACAR DE FATOS (inclui os FATOS-ÂNCORA):\n${caseRow.learning_objectives}` : "",
      caseRow.teacher_guide ? `GUIA DO PROFESSOR (alegações finais ocultas e pontos de atenção):\n${caseRow.teacher_guide}` : "",
    ].filter(Boolean).join("\n\n") || "(o processo não tem gabarito cadastrado: avalie a cobertura dos fatos-âncora pelo que o processo permite concluir)";

    const prompt = `Você é um avaliador imparcial de um Júri Simulado clínico-jurídico de Farmácia.
Atribua notas de 0 a 10, critério por critério, para a ACUSAÇÃO e para a DEFESA. A nota geral é calculada pelo sistema com os pesos abaixo: devolva só os critérios e o feedback.

${DATA_NOTICE}

RÉGUA (vale para todos os critérios): ${SCORE_BANDS.map((b) => `${b.range} ${b.name}`).join(" · ")}. Use os quatro níveis; evite concentrar todas as notas entre 7 e 8.

RUBRICA:
${rubricToPrompt(AI_ADVOCACY_CRITERIA)}

PRINCÍPIOS:
- Avalie o que o grupo ESCREVEU e fez no processo, não a popularidade da tese. Não existe critério de alinhamento com o júri: o júri nem sempre tem razão.
- Compare cada argumento com o processo e com o gabarito do professor. O gabarito é só referência para você: não o cite como "gabarito" no feedback.
- Se um lado não enviou nada, dê as menores notas que o registro permitir, diga isso no feedback e não invente conteúdo.
- Os dois lados são avaliados na mesma régua, na mesma chamada, para que a comparação seja justa.
- Justifique com 2 a 4 frases por lado, citando o que sustenta as notas.

=== CASO ===
Título: ${caseRow.title}
Número: ${caseRow.case_number}

<processo>
${caseRow.process_content || "(sem texto)"}
</processo>

<gabarito_do_professor>
${gabarito}
</gabarito_do_professor>

<anotacoes_do_juiz>
${session.judge_notes || "(sem anotações)"}
</anotacoes_do_juiz>

<envios_dos_jurados>
${text("jury")}
</envios_dos_jurados>

<envios_da_acusacao grupo="${groupName(prosecutionAssign.group_id)}">
${text("prosecution")}
</envios_da_acusacao>

<envios_da_defesa grupo="${groupName(defenseAssign.group_id)}">
${text("defense")}
</envios_da_defesa>

Retorne via tool call sua avaliação estruturada.`;

    const { response: aiResp, provider, model, fallbackReason } = await callAiWithFallback({
      model: "pro",
      ...(juiz2 ? { route: juiz2, noFallback: true } : {}),
      messages: [
        {
          role: "system",
          content:
            "Você avalia desempenhos de Júri Simulado clínico de forma rigorosa, justa e baseada em evidências.",
        },
        { role: "user", content: prompt },
      ],
      tools: [
        {
          type: "function",
          function: {
            name: "submit_evaluation",
            description: "Envia a avaliação por critério de Acusação e Defesa.",
            parameters: {
              type: "object",
              properties: {
                prosecution: sideSchema,
                defense: sideSchema,
                leitura_do_juri: {
                  type: "string",
                  description: "Uma a duas frases: o veredito e as respostas dos jurados foram coerentes com as provas? Informação para o professor, não entra na nota.",
                },
              },
              required: ["prosecution", "defense"],
              additionalProperties: false,
            },
          },
        },
      ],
      tool_choice: { type: "function", function: { name: "submit_evaluation" } },
      validate: (data: any) =>
        validateEvaluationCall(data, [
          { key: "prosecution", criteria: AI_ADVOCACY_CRITERIA },
          { key: "defense", criteria: AI_ADVOCACY_CRITERIA },
        ]),
    });

    if (!aiResp.ok) {
      const errText = await aiResp.text();
      console.error("IA error:", aiResp.status, errText);
      if (aiResp.status === 429) {
        return new Response(
          JSON.stringify({ error: "Limite de requisições atingido. Tente novamente em instantes." }),
          { status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      throw new Error(`IA: ${aiResp.status}`);
    }

    const aiData = await aiResp.json();
    const toolCall = aiData?.choices?.[0]?.message?.tool_calls?.[0];
    if (!toolCall) throw new Error("IA não retornou avaliação estruturada");

    const raw = JSON.parse(toolCall.function.arguments);
    const leitura = typeof raw.leitura_do_juri === "string" ? raw.leitura_do_juri.trim() : "";

    const build = (side: any) => {
      const score = weightedCriteriaScore(side.criteria, AI_ADVOCACY_CRITERIA);
      if (score == null) throw new Error("IA devolveu critérios inválidos");
      const criteria: Record<string, number> = {};
      for (const c of AI_ADVOCACY_CRITERIA) criteria[c.id] = Number(side.criteria[c.id]);
      const feedback = leitura ? `${side.feedback.trim()}\n\nLeitura do veredito do júri (não entra na nota): ${leitura}` : side.feedback.trim();
      return { score, criteria, feedback };
    };
    const prosecution = build(raw.prosecution);
    const defense = build(raw.defense);

    // Persistir
    const rows = [
      {
        session_id,
        case_id: caseRow.id,
        group_id: prosecutionAssign.group_id,
        evaluated_role: "prosecution",
        evaluator_type: "ai_jury",
        score: prosecution.score,
        max_score: 10,
        criteria_json: prosecution.criteria,
        feedback: prosecution.feedback,
        ai_generated: true,
        edited_by_teacher: false,
      },
      {
        session_id,
        case_id: caseRow.id,
        group_id: defenseAssign.group_id,
        evaluated_role: "defense",
        evaluator_type: "ai_jury",
        score: defense.score,
        max_score: 10,
        criteria_json: defense.criteria,
        feedback: defense.feedback,
        ai_generated: true,
        edited_by_teacher: false,
      },
    ];

    // Segundo juiz (pesquisa): só registra a nota do outro provedor, sem mexer nas avaliações do júri.
    if (juiz2) {
      await logAiOutput({
        module: "juri_juiz2", functionName: "grade-mock-trial-jury", refTable: "mock_trial_sessions", refId: String(session_id), actorUserId: uid,
        meta: { provider, model, fallbackReason }, systemPrompt: "Você avalia desempenhos de Júri Simulado clínico de forma rigorosa, justa e baseada em evidências.", input: prompt,
        rubricVersion: "juri_advocacia", rubric: AI_ADVOCACY_CRITERIA.map((c) => ({ id: c.id, texto: c.label, peso: c.weight })), output: { ...raw, _nota: { prosecution: prosecution.score, defense: defense.score } },
      });
      return new Response(JSON.stringify({ ok: true, juiz2: true, nota: { prosecution: prosecution.score, defense: defense.score }, provider, model }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    await saveAiEvaluations(sb, rows, { provider, model });
    await logAiOutput({
      module: "juri", functionName: "grade-mock-trial-jury", refTable: "mock_trial_sessions", refId: String(session_id), actorUserId: uid,
      meta: { provider, model, fallbackReason }, systemPrompt: "Você avalia desempenhos de Júri Simulado clínico de forma rigorosa, justa e baseada em evidências.", input: prompt,
      // _nota guarda a nota geral que a IA deu (calculada aqui), para o pacote de pesquisa comparar com a nota final mesmo se o docente editar.
      rubricVersion: "juri_advocacia", rubric: AI_ADVOCACY_CRITERIA.map((c) => ({ id: c.id, texto: c.label, peso: c.weight })), output: { ...raw, _nota: { prosecution: prosecution.score, defense: defense.score } },
    });

    return new Response(
      JSON.stringify({ ok: true, evaluation: { prosecution, defense }, provider, model }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (e) {
    console.error("grade-mock-trial-jury error:", e);
    return new Response(
      JSON.stringify({ error: e instanceof Error ? e.message : "Erro desconhecido" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
