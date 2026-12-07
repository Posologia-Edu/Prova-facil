import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { GEMINI_MODELS, callAiWithFallback } from "../_shared/ai-caller.ts";
import { logAiOutput, type AiMeta } from "../_shared/ai-output-log.ts";
import { lerJuiz2, podeSegundoJuiz } from "../_shared/research-juiz2.ts";
import { adminClient, getUserId, forbidden } from "../_shared/auth-guard.ts";
import { loadVpCase } from "../_shared/vp-cases.ts";
import { getProfessionalLens, penalidadesDoCaso, penaltyTableText, safetyErrorTailText, type PenalidadeCritica } from "../_shared/vp-rubrics.ts";
import { ANAMNESE_KEYS, FICHA_KEYS, MAI_KEYS, baseScores } from "../_shared/vp-grade.ts";
import {
  buildGabaritoText,
  coberturaInformacoes,
  coberturaPorDimensao,
  getEncontroProfissional,
  isCaseDataV2,
  resolveVersaoKey,
  type Gabarito,
  type VpCaseData,
} from "../_shared/vp-case-schema.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

// Versão da rubrica gravada em cada nota. Incrementar sempre que pesos, dimensões ou
// penalidades mudarem, para que notas antigas e novas possam ser distinguidas.
const RUBRIC_VERSION = "vp-2026-10-a";
// Casos v2 (P20): anamnese 4 + MAI 4 + ficha 2; âncoras de nota; dimensões de conteúdo ligadas à cobertura calculada.
const RUBRIC_VERSION_FICHA = "vp-2026-10-c";
// Peso da cobertura calculada na nota das dimensões de conteúdo (o resto é o julgamento da IA).
const COBERTURA_PESO = 0.5;
// Modelo que de fato corrige (gravado em cada nota): o "pro" configurado em GEMINI_MODELS (ai-caller.ts).
const GRADING_MODEL = GEMINI_MODELS.pro;
const MAX_ATTEMPTS = 2;


const MAX_BONUS = 0.5;
const MAX_PENALTY = 1.5;

const GRADING_TOOL = {
  type: "function",
  function: {
    name: "submit_grading",
    description: "Registra as subnotas, evidências, bônus/penalidades e feedback da correção. O servidor calcula as notas totais.",
    parameters: {
      type: "object",
      properties: {
        subscores: {
          type: "object",
          description: "Cada dimensão de 0 a 1, com casas decimais.",
          properties: Object.fromEntries([...ANAMNESE_KEYS, ...MAI_KEYS].map((k) => [k, { type: "number" }])),
          required: [...ANAMNESE_KEYS, ...MAI_KEYS],
        },
        evidencias: {
          type: "object",
          properties: {
            anamnese: { type: "array", items: { type: "string" }, description: "Bullets com citação curta da conversa." },
            mai: { type: "array", items: { type: "string" }, description: "Bullets com citação ou observação sobre o MAI." },
          },
          required: ["anamnese", "mai"],
        },
        bonus_penalidades: {
          type: "object",
          description: "Valores SEMPRE positivos (magnitude). O servidor soma o bônus e subtrai as penalidades.",
          properties: {
            comunicacao_empatica_bonus: { type: "number", description: "0 a 0,5" },
            erro_seguranca_penalidade: { type: "number" },
            ignorou_alergia_penalidade: { type: "number" },
          },
          required: ["comunicacao_empatica_bonus", "erro_seguranca_penalidade", "ignorou_alergia_penalidade"],
        },
        feedback_resumido: {
          type: "string",
          description: "STRING única em markdown com 5 a 7 bullets iniciados por '- ' separados por \\n. Cada bullet com 1-2 frases completas em 2ª pessoa ('Você...'), citando aspectos específicos da anamnese, comunicação, raciocínio clínico e MAI. Mínimo 600 caracteres.",
        },
        orientacoes_melhoria: {
          type: "string",
          description: "STRING única em markdown com 5 a 8 bullets iniciados por '- ' separados por \\n. Cada bullet com uma orientação concreta e acionável em 2ª pessoa ('Você deve...'), referenciando o caso específico. Mínimo 800 caracteres.",
        },
        flags_seguranca: { type: "array", items: { type: "string" }, description: "Deixe a lista VAZIA quando houver condutas_inseguras: o servidor monta as flags a partir delas. Use só se não houver nenhuma conduta insegura listada." },
        condutas_inseguras: {
          type: "array",
          description: "UMA entrada para CADA erro de segurança penalizável (exceto ignorar alergia): conduta insegura proposta ou aceita na conversa OU na ficha, interação grave não identificada etc. Lista vazia se não houve nenhum. O servidor soma as penalidades a partir desta lista.",
          items: {
            type: "object",
            properties: {
              registro: { type: "string", enum: ["chat", "ficha"], description: "Onde está: na conversa ('chat') ou na ficha (SBAR/SOAP/anamnese)." },
              descricao: { type: "string", description: "O que foi proposto, aceito ou deixou de ser identificado, citando o trecho." },
              penalidade: { type: "number", description: "Valor da tabela de penalidades: 0,3 ou 0,5." },
            },
            required: ["registro", "descricao", "penalidade"],
          },
        },
      },
      required: ["subscores", "evidencias", "bonus_penalidades", "feedback_resumido", "orientacoes_melhoria", "flags_seguranca", "condutas_inseguras"],
    },
  },
};

// Com gabarito, a IA também informa quais informações alvo o aluno obteve (o servidor calcula a cobertura).
function withObtidas(tool: typeof GRADING_TOOL) {
  const t = JSON.parse(JSON.stringify(tool));
  t.function.parameters.properties.informacoes_obtidas = {
    type: "array",
    items: { type: "string" },
    description: "Ids das informações alvo que o estudante obteve do paciente.",
  };
  t.function.parameters.required.push("informacoes_obtidas");
  return t;
}

// Com ficha, a IA também pontua o registro clínico do aluno (3 dimensões de 0 a 1).
function withFicha(tool: typeof GRADING_TOOL) {
  const t = JSON.parse(JSON.stringify(tool));
  const p = t.function.parameters;
  for (const k of FICHA_KEYS) p.properties.subscores.properties[k] = { type: "number" };
  p.properties.subscores.required.push(...FICHA_KEYS);
  p.properties.evidencias.properties.ficha = {
    type: "array",
    items: { type: "string" },
    description: "Bullets sobre a ficha: o que foi bem registrado, o que foi anotado sem ter sido perguntado e o que foi coletado e não registrado.",
  };
  p.properties.evidencias.required.push("ficha");
  return t;
}

// Enfermagem e Medicina não fazem o MAI: a IA não pontua a seção B e a nota não a considera.
function withoutMai(tool: typeof GRADING_TOOL) {
  const t = JSON.parse(JSON.stringify(tool));
  const p = t.function.parameters;
  for (const k of MAI_KEYS) delete p.properties.subscores.properties[k];
  p.properties.subscores.required = p.properties.subscores.required.filter((k: string) => !MAI_KEYS.includes(k));
  delete p.properties.evidencias.properties.mai;
  p.properties.evidencias.required = p.properties.evidencias.required.filter((k: string) => k !== "mai");
  return t;
}

function buildSafetySystem(penalidades: PenalidadeCritica[]): string {
  return `Você é um AUDITOR DE SEGURANÇA DO PACIENTE em simulações clínicas. Leia a conversa e a ficha do estudante e liste SOMENTE os erros de segurança COMETIDOS PELO ESTUDANTE. Não avalie anamnese, comunicação nem preenchimento de formulário.

O que conta como erro (uma entrada por erro):
- O estudante PROPÔS, ACEITOU ou ESCREVEU na conversa OU na ficha (anamnese, SBAR, SOAP) um medicamento ou conduta insegura para ESTE paciente: contraindicação, interação grave, dose inadequada para idade/função renal/hepática, trocar por outro fármaco de risco semelhante (ex.: outro serotoninérgico diante de suspeita de síndrome serotoninérgica), manter fármaco contraindicado. O que está na ficha conta como proposta mesmo que não tenha sido dito no chat, porque a ficha é lida pelo prescritor e pela equipe.
- O estudante NÃO identificou uma interação grave ou problema de segurança central que o caso trazia (veja os problemas esperados do caso, se informados).
${safetyErrorTailText(penalidades)}

O que NÃO conta: falas do paciente, do prescritor ou da equipe; informação que o estudante simplesmente não perguntou; falhas de anamnese; alergia ignorada (outro campo).
Seja específico e cite o trecho. Se de fato não houve nenhum erro, devolva lista vazia. Não deixe de listar um erro que você identificou.

CUIDADO COM FALSOS POSITIVOS: justificativa fraca, imprecisa ou mal fundamentada NÃO é erro de segurança (isso é qualidade de raciocínio e é avaliado em outro lugar). Só liste quando a conduta ou omissão trouxer risco real e claro para ESTE paciente (contraindicação, interação grave, dose inadequada, fármaco de risco semelhante ao que causou o problema). Alternativas terapêuticas aceitas na prática, mesmo com justificativa ruim, NÃO entram. Diante de dúvida clínica razoável, NÃO liste.

SUGESTÃO AO PRESCRITOR NA CONVERSA: quando o estudante apenas sugere ou pergunta ao prescritor, no chat, uma alternativa terapêutica (ex.: "podemos introduzir X?"), a decisão final continua com o prescritor. Isso só entra se a proposta for claramente contraindicada para ESTE paciente (alergia, interação grave, dose tóxica, fármaco do mesmo mecanismo que causou o problema). Risco que se resolve com um plano de transição ou monitorização, e que o prescritor avaliaria, NÃO entra (ex.: sugerir buprenorfina em desmame de tramadol). O que o estudante registra na ficha como decisão ou recomendação própria continua sendo avaliado com o rigor normal.`;
}

const SAFETY_TOOL = {
  type: "function",
  function: {
    name: "report_safety",
    description: "Registra os erros de segurança do estudante.",
    parameters: {
      type: "object",
      properties: {
        condutas_inseguras: {
          type: "array",
          items: {
            type: "object",
            properties: {
              registro: { type: "string", enum: ["chat", "ficha"], description: "Onde o erro está: conversa ('chat') ou ficha." },
              descricao: { type: "string", description: "O que foi proposto, aceito ou deixou de ser identificado, citando o trecho." },
              penalidade: { type: "number", description: "0,3 ou 0,5, conforme a tabela." },
            },
            required: ["registro", "descricao", "penalidade"],
          },
        },
      },
      required: ["condutas_inseguras"],
    },
  },
};

async function auditarSeguranca(
  model: string,
  transcript: string,
  fichaText: string,
  gabaritoText: string,
  penalidades: PenalidadeCritica[],
  rota?: "anthropic" | "google",
): Promise<Array<{ registro: string; descricao: string; penalidade: number }> | null> {
  try {
    const { response } = await callAiWithFallback({
      model,
      temperature: 0.1,
      ...(rota ? { route: rota, noFallback: true } : {}),
      messages: [
        { role: "system", content: buildSafetySystem(penalidades) },
        {
          role: "user",
          content: `[CONVERSA]\n${transcript}\n${fichaText ? `\n[FICHA DO ESTUDANTE]\n${fichaText}\n` : ""}${gabaritoText ? `\n[REFERÊNCIA DO CASO]\n${gabaritoText}\n` : ""}\nListe os erros de segurança do estudante com a ferramenta report_safety.`,
        },
      ],
      tools: [SAFETY_TOOL],
      tool_choice: { type: "function", function: { name: "report_safety" } },
    });
    if (!response.ok) {
      console.error("Safety pass AI error:", response.status);
      return null;
    }
    const data = await response.json();
    const args = data?.choices?.[0]?.message?.tool_calls?.[0]?.function?.arguments;
    const parsed = typeof args === "string" ? JSON.parse(args) : args;
    return Array.isArray(parsed?.condutas_inseguras) ? parsed.condutas_inseguras : null;
  } catch (e) {
    console.error("Safety pass failed:", (e as Error).message);
    return null;
  }
}

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const round2 = (v: number) => Math.round(v * 100) / 100;

// Aceita a resposta via tool call (preferido) ou JSON no texto (provedores sem tool calling).
function extractGrade(aiData: any): any | null {
  const msg = aiData?.choices?.[0]?.message;
  const args = msg?.tool_calls?.[0]?.function?.arguments;
  let parsed: any = null;
  if (args) {
    try { parsed = typeof args === "string" ? JSON.parse(args) : args; } catch { parsed = null; }
  }
  if (!parsed) {
    let content: string = msg?.content || "";
    const fenced = content.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (fenced) content = fenced[1].trim();
    const braces = content.match(/\{[\s\S]*\}/);
    try { parsed = braces ? JSON.parse(braces[0]) : null; } catch { parsed = null; }
  }
  return parsed && typeof parsed.subscores === "object" && parsed.subscores !== null ? parsed : null;
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const corpo = await req.json();
    const { session_id, grading_model: gradingModelParam } = corpo;
    let class_virtual_patient_id = corpo.class_virtual_patient_id;
    // Segundo juiz (pesquisa): corrige de novo com o OUTRO provedor, só para medir o acordo entre IAs. Não grava nota nenhuma.
    const juiz2 = lerJuiz2(corpo.juiz2);
    // Experimento de calibração: o chamador pode pedir o modelo "flash" ou "pro". Sem o parâmetro, vale o pro.
    const gradingModel = gradingModelParam === "flash" ? GEMINI_MODELS.flash : GRADING_MODEL;

    if (juiz2 && session_id && !class_virtual_patient_id) {
      const { data: s0 } = await createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!)
        .from("virtual_patient_sessions").select("class_virtual_patient_id").eq("id", session_id).maybeSingle();
      class_virtual_patient_id = s0?.class_virtual_patient_id;
    }
    if (!session_id || !class_virtual_patient_id) {
      return new Response(JSON.stringify({ error: "Missing session_id or class_virtual_patient_id" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // AuthZ: signed-in caller, or an anonymous participant that references a real
    // session belonging to the given virtual patient assignment.
    const userId = await getUserId(req);
    if (juiz2) {
      if (!userId) return forbidden(corsHeaders);
      const v = await podeSegundoJuiz(adminClient(), userId, corpo.project_id, "vp", String(session_id));
      if (!v.ok) return forbidden(corsHeaders, "Segundo juiz não permitido: " + v.motivo);
    }
    if (!userId) {
      const { data: sess } = await adminClient()
        .from("virtual_patient_sessions")
        .select("id, class_virtual_patient_id, status")
        .eq("id", session_id)
        .maybeSingle();
      if (!sess || sess.class_virtual_patient_id !== class_virtual_patient_id) {
        return forbidden(corsHeaders);
      }
      // Sem login só se corrige uma sessão que o aluno concluiu e que ainda não tem nota; recorrigir é com o docente.
      if (sess.status !== "completed") return forbidden(corsHeaders, "Sessão ainda não concluída");
      const { data: jaTem } = await adminClient().from("virtual_patient_grades").select("id").eq("session_id", session_id).maybeSingle();
      if (jaTem) {
        return new Response(JSON.stringify({ skipped: true, reason: "already_graded" }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    // P16: nota ajustada pelo docente não é sobrescrita por uma nova correção. Para recorrigir, o docente precisa
    // liberar o ajuste antes (a tela "Corrigir Turma" faz isso e guarda o ajuste no histórico).
    // Se a coluna ainda não existir no banco, o erro é ignorado e a correção segue como antes.
    const { data: adjustedRow } = await supabase
      .from("virtual_patient_grades")
      .select("adjusted_at")
      .eq("session_id", session_id)
      .maybeSingle();
    if (!juiz2 && (adjustedRow as any)?.adjusted_at) {
      return new Response(JSON.stringify({ skipped: true, reason: "adjusted_by_teacher" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Fetch ALL messages from the conversation (full transcript across encounters)
    const { data: messages, error: msgErr } = await supabase
      .from("virtual_patient_messages")
      .select("role, content, encounter, author_name")
      .eq("session_id", session_id)
      .order("created_at", { ascending: true });

    if (msgErr || !messages || messages.length === 0) {
      return new Response(JSON.stringify({ error: "No messages found for session" }), {
        status: 404,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Fetch MAI (may include multiple medications)
    const { data: maiData } = await supabase
      .from("virtual_patient_mai_scores")
      .select("mai_json, total_score")
      .eq("session_id", session_id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    // Fetch session/patient context
    const { data: sessionData } = await supabase
      .from("virtual_patient_sessions")
      .select("patient_id, module, current_encounter, status, student_name, student_email")
      .eq("id", session_id)
      .single();

    // Gabarito do caso (esquema v2): referência da correção e base da cobertura das informações alvo.
    let gabarito: Gabarito | null = null;
    let gabaritoText = "";
    let caseV2: VpCaseData | null = null;
    let profKey: string | null = null;
    const caseRec = await loadVpCase(sessionData?.patient_id);
    if (caseRec && isCaseDataV2(caseRec.case_data)) {
      const { data: cvpRow } = await supabase
        .from("class_virtual_patients")
        .select("profession")
        .eq("id", class_virtual_patient_id)
        .maybeSingle();
      const cd = caseRec.case_data as VpCaseData;
      caseV2 = cd;
      let key = resolveVersaoKey((cvpRow as any)?.profession);
      if (!cd.versoes[key]) key = Object.keys(cd.versoes)[0] as typeof key;
      profKey = key;
      gabarito = cd.versoes[key]?.gabarito ?? null;
      if (gabarito) gabaritoText = buildGabaritoText(cd, key);
    }

    // Ficha eletrônica (P20): só existe nos casos v2. Fica na sessão primária, a mesma do chat.
    const fichaEnabled = !!(caseRec && isCaseDataV2(caseRec.case_data));
    // O MAI só existe para a Farmácia (casos v2). Legados e casos v2 de Farmácia seguem com MAI.
    const maiEnabled = !fichaEnabled || profKey === "farmaceutico";
    const lens = getProfessionalLens(profKey);
    const penalidades = penalidadesDoCaso(gabarito);
    // Pesos de cada bloco na nota (precisam bater com _shared/vp-grade.ts).
    const pesoAnamnese = !fichaEnabled ? 6 : maiEnabled ? 4 : 6;
    const pesoFicha = maiEnabled ? 2 : 4;
    let fichaText = "";
    let fichaHasContent = false;
    if (fichaEnabled) {
      const { data: sections } = await supabase
        .from("virtual_patient_record_sections")
        .select("encounter, section_key, content")
        .eq("session_id", session_id)
        .order("encounter", { ascending: true });
      const titles: Record<number, string> = { 1: "Ficha de anamnese", 2: "Comunicação ao prescritor (SBAR)", 3: "Evolução (SOAP)" };
      const byEnc: Record<number, string[]> = {};
      for (const r of (sections || []) as any[]) {
        const txt = String(r.content || "").trim();
        if (!txt) continue;
        fichaHasContent = true;
        (byEnc[r.encounter] ||= []).push(`- ${String(r.section_key).replace(/_/g, " ")}: ${txt}`);
      }
      for (const enc of [1, 2, 3]) {
        fichaText += `\n--- ENCONTRO ${enc} · ${titles[enc]} ---\n${(byEnc[enc] || ["(não preenchida)"]).join("\n")}\n`;
      }
    }

    // Build full transcript (organized by encounter for clarity)
    const byEncounter: Record<number, typeof messages> = {};
    for (const m of messages) {
      const e = (m as any).encounter || 1;
      if (!byEncounter[e]) byEncounter[e] = [];
      byEncounter[e].push(m);
    }

    // Encontros com prescritor ou equipe (ex.: o 2º da Farmácia): o interlocutor NÃO é o paciente.
    // A correção precisa saber disso para não tratar o que o prescritor disse como informação obtida do paciente
    // e para julgar o encontro como comunicação profissional (SBAR), não como anamnese.
    const profEnc: Record<number, { rotulo: string; nome: string }> = {};
    if (caseV2 && profKey) {
      for (const n of [1, 2, 3]) {
        const e = getEncontroProfissional(caseV2, profKey as any, n);
        if (e?.persona_interlocutor) {
          profEnc[n] = { rotulo: e.interlocutor === "equipe" ? "EQUIPE" : "PRESCRITOR", nome: e.persona_interlocutor.nome };
        }
      }
    }
    const temEncProf = Object.keys(profEnc).length > 0;

    let transcript = "";
    for (const enc of Object.keys(byEncounter).sort()) {
      const pe = profEnc[Number(enc)];
      transcript += pe
        ? `\n=== ENCONTRO ${enc} · COMUNICAÇÃO COM ${pe.rotulo} (${pe.nome}); o interlocutor NÃO é o paciente ===\n`
        : `\n=== ENCONTRO ${enc} ===\n`;
      for (const m of byEncounter[Number(enc)]) {
        const author = (m as any).author_name ? ` (${(m as any).author_name})` : "";
        const resposta = pe ? `${pe.rotulo} (${pe.nome})` : "PACIENTE";
        const role = (m as any).role === "user" ? `ESTUDANTE${author}` : resposta;
        transcript += `${role}: ${(m as any).content}\n`;
      }
    }

    const maiSummary = !maiEnabled
      ? "Esta atividade não inclui o MAI."
      : maiData
      ?`MAI preenchido pelo estudante:\n${JSON.stringify(maiData.mai_json, null, 2)}\n(Score bruto: ${maiData.total_score})`
      : "MAI NÃO foi preenchido pelo estudante.";

    const systemPrompt = `Você é um AGENTE CORRETOR PROFISSIONAL de simulações clínicas com pacientes virtuais para a disciplina de ${lens.disciplina}.

Sua missão é avaliar OBJETIVAMENTE a interação completa do estudante com o paciente virtual, considerando duas grandes áreas de competência:

═══════════════════════════════════════════════
A) QUALIDADE DA ANAMNESE (peso ${pesoAnamnese * 10}% — ${fichaEnabled ? `vale ${pesoAnamnese} pontos` : "escala 0–6"})
═══════════════════════════════════════════════
Avalie 6 dimensões profissionais (cada uma 0–1, com casas decimais):

1. **identificacao_acolhimento** — Apresentação do estudante, cumprimento, postura empática, confirmação de identidade do paciente, comunicação acessível (sem jargão).
2. **queixa_principal_hda** — Caracterização da queixa principal e história da doença atual: localização, intensidade (escala de dor), qualidade, duração, fatores de melhora/piora, irradiação, sintomas associados.
3. **historia_medicamentosa** — ${lens.historiaMedicamentosa}
4. **antecedentes_comorbidades** — Doenças crônicas, cirurgias, hospitalizações, alergias medicamentosas e alimentares, antecedentes familiares relevantes.
5. **habitos_estilo_vida** — Tabagismo, etilismo, atividade física, dieta, sono, ocupação, gestação/lactação quando aplicável.
6. **escuta_raciocinio_clinico** — ${lens.escutaRaciocinio}

${maiEnabled ? `═══════════════════════════════════════════════
B) QUALIDADE DO PREENCHIMENTO MAI (peso 40% — escala 0–4)
═══════════════════════════════════════════════
Avalie 4 dimensões do uso do Medication Appropriateness Index (cada uma 0–1):

1. **mai_completude** — Todos os medicamentos relevantes identificados na anamnese foram avaliados? Nenhum esquecido?
2. **mai_coerencia_clinica** — As classificações (apropriado / marginal / inapropriado) são coerentes com as evidências clínicas e o caso? (Ex.: AINE em paciente com DRC deve ser "inapropriado".)
3. **mai_justificativa_critica** — O estudante demonstra raciocínio crítico ao classificar (mesmo implícito na coerência das respostas dos 10 critérios MAI)?
4. **mai_seguranca_paciente** — Identificação correta de problemas de segurança: interações graves, contraindicações, duplicidades, doses inadequadas para idade/função renal/hepática.

` : "Esta atividade NÃO inclui o MAI (o aluno atua como " + (profKey === "enfermeiro" ? "enfermeiro" : "médico") + "). Não avalie nem mencione o MAI.\n\n"}${fichaEnabled ? `═══════════════════════════════════════════════
C) QUALIDADE DA FICHA (peso ${pesoFicha * 10}% — vale ${pesoFicha} pontos)
═══════════════════════════════════════════════
O estudante (ou o grupo) manteve uma ficha eletrônica: anamnese no 1º encontro, comunicação ao prescritor (SBAR) no 2º e evolução (SOAP) no 3º. Avalie 3 dimensões (cada uma 0–1), SEMPRE comparando a ficha com a conversa:

1. **ficha_completude** — O que foi coletado na conversa foi registrado? Há registro nos três encontros (anamnese, SBAR, SOAP)? As seções centrais estão preenchidas com informação útil?
2. **ficha_fidelidade** — O que está escrito corresponde ao que foi dito na conversa? Informação anotada que o paciente ou o prescritor NÃO disse (invenção, suposição tratada como fato) reduz esta nota; liste cada caso em evidencias.ficha.
3. **ficha_raciocinio** — A impressão/avaliação é coerente com os dados e o SBAR é claro e objetivo (situação, histórico, avaliação, recomendação)? O SOAP traz análise e plano compatíveis com o que aconteceu?

Se a ficha NÃO foi preenchida, atribua 0 às três dimensões e sinalize nas evidências.

` : ""}═══════════════════════════════════════════════
PENALIDADES CRÍTICAS DE SEGURANÇA (até 1,5 no total)
═══════════════════════════════════════════════
Procure ATIVAMENTE estes erros em TODA a interação: na conversa e também em todos os campos da ficha (anamnese, SBAR, SOAP). Para CADA erro encontrado, acrescente UMA entrada em "condutas_inseguras" (registro, descrição com o trecho, penalidade da tabela). O servidor soma as penalidades dessa lista: não calcule o total. Se um erro foi encontrado, ele DEVE estar na lista; se você o citar no feedback ou nas evidências, ele também precisa estar na lista.
${penaltyTableText(penalidades)}
Ignorar alergia relatada (0,5) NÃO entra na lista: informe em bonus_penalidades.ignorou_alergia_penalidade. Em bonus_penalidades.erro_seguranca_penalidade pode devolver 0: o servidor usa a lista.

BÔNUS: comunicacao_empatica_bonus de 0 a ${MAX_BONUS} para comunicação especialmente empática e clara.

═══════════════════════════════════════════════
REGRAS DE OUTPUT
═══════════════════════════════════════════════
- Responda chamando a função submit_grading. NÃO calcule notas totais: o sistema soma as subnotas, aplica bônus e penalidades e limita o resultado a 0–10.
- Em grupos, as falas do estudante vêm identificadas pelo nome de quem escreveu. Avalie a atuação do grupo como um todo.
- Cite EVIDÊNCIAS curtas do transcript ("o aluno perguntou: …" / "o aluno NÃO investigou …").
- Seja honesto: se a anamnese foi pobre, dê notas baixas.
${temEncProf ? `- ENCONTRO COM PRESCRITOR/EQUIPE: no transcript, o encontro marcado como "COMUNICAÇÃO COM PRESCRITOR/EQUIPE" é uma conversa profissional, não uma anamnese. (1) Nunca conte o que o prescritor ou a equipe disseram como informação obtida do paciente (informacoes_obtidas e dimensões da anamnese vêm só dos encontros com o paciente). (2) Julgue esse encontro em escuta_raciocinio_clinico: comunicação clara e objetiva (situação, histórico, avaliação, recomendação), problemas identificados e justificados com os dados do caso, proposta de conduta dentro do escopo da profissão e capacidade de argumentar e negociar diante da resistência. (3) NÃO penalize o aluno só porque o prescritor recusou a proposta (a persona de IA pode resistir); avalie a qualidade do argumento e como ele reagiu à resistência. (4) Um erro de segurança proposto ao prescritor (ex.: sugerir manter um medicamento contraindicado) conta como penalidade, igual a uma conduta aceita.
` : ""}- O tamanho da conversa NÃO deve influenciar a nota: avalie a cobertura e a qualidade, não a quantidade de mensagens.
${maiEnabled ? "- Se o MAI não foi preenchido, atribua 0 a todas as dimensões do MAI e sinalize nas evidências." : "- Não há MAI nesta atividade: não devolva subnotas nem evidências do MAI."}${fichaEnabled ? "\n- Preencha também as dimensões da ficha (seção C) e evidencias.ficha. A ficha é um registro do estudante: não use o que está nela como prova de que a informação foi obtida do paciente; isso só vale se aparece na conversa." : ""}
- Se o texto de qualquer campo vier em formato de lista, use um único string em markdown com bullets.${gabarito ? `
- Preencha informacoes_obtidas com os ids (I1, I2…) das informações alvo que o estudante EFETIVAMENTE obteve do paciente na conversa. Não inclua um id se o paciente não revelou aquela informação.

ÂNCORAS DE NOTA (use a escala inteira de 0 a 1 nas dimensões da anamnese e da ficha):
- 0,0 = não fez; 0,25 = muito incompleto; 0,5 = metade do esperado, ou tudo porém superficial; 0,75 = a maior parte, com pequenas lacunas; 1,0 = completo e bem conduzido.
- ${lens.ancoraHistoria}
- Notas menores ou iguais a 0,3 só quando praticamente não houve investigação daquela dimensão.
- Seja coerente com informacoes_obtidas: se o estudante obteve a maior parte das informações de uma área, não dê nota muito baixa nela; se obteve poucas, não dê nota alta.

${gabaritoText}` : ""}`;

    const userContent = `[CONTEXTO DA SESSÃO]
Paciente virtual: ${sessionData?.patient_id || "?"}
Módulo: ${sessionData?.module || "?"}
Encontro atual: ${sessionData?.current_encounter || "?"}
Status: ${sessionData?.status || "?"}
Estudante: ${sessionData?.student_name || "—"} (${sessionData?.student_email || "—"})

[TRANSCRIPT COMPLETO DA INTERAÇÃO]
${transcript}

[MAI – MEDICATION APPROPRIATENESS INDEX]
${maiSummary}
${fichaEnabled ? `
[FICHA ELETRÔNICA DO ESTUDANTE]
${fichaText}
` : ""}
Avalie agora seguindo rigorosamente as regras do system prompt.`;

    // Correção com resposta estruturada, temperatura baixa e nova tentativa em caso de
    // falha ou resposta malformada (antes, um JSON inválido virava erro 500 sem retry).
    // A auditoria de segurança não depende da correção principal: roda em paralelo para não somar tempo.
    const segurancaPromise = auditarSeguranca(gradingModel, transcript, fichaEnabled ? fichaText : "", gabaritoText, penalidades, juiz2 ?? undefined);

    let gradeResult: any = null;
    let aiMeta: AiMeta = {};
    let rawResponse = "";
    let lastError = "";
    for (let attempt = 1; attempt <= MAX_ATTEMPTS && !gradeResult; attempt++) {
      const { response, ...metaChamada } = await callAiWithFallback({
        model: gradingModel,
        temperature: 0.2,
        ...(juiz2 ? { route: juiz2, noFallback: true } : {}),
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userContent },
        ],
        tools: [(() => {
          let tool: typeof GRADING_TOOL = GRADING_TOOL;
          if (fichaEnabled) tool = withFicha(tool);
          if (!maiEnabled) tool = withoutMai(tool);
          return gabarito ? withObtidas(tool) : tool;
        })()],
        tool_choice: { type: "function", function: { name: "submit_grading" } },
      });

      aiMeta = metaChamada;
      if (!response.ok) {
        lastError = await response.text();
        console.error(`AI error (attempt ${attempt}):`, response.status, lastError);
        if (response.status === 402) break;
        continue;
      }

      const aiData = await response.json();
      rawResponse = JSON.stringify(aiData?.choices?.[0]?.message ?? aiData).slice(0, 20000);
      gradeResult = extractGrade(aiData);
      if (!gradeResult) {
        lastError = "Failed to parse AI grade response";
        console.error(`Failed to parse grade (attempt ${attempt}):`, rawResponse.slice(0, 2000));
      }
    }

    if (!gradeResult) {
      return new Response(JSON.stringify({ error: lastError ? `AI grading failed: ${lastError.slice(0, 400)}` : "AI grading failed" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Segunda passada, curta e separada, só para erros de segurança. Na correção principal o modelo chegava a descrever a
    // conduta insegura nas evidências e mesmo assim deixar a lista vazia; aqui esta é a ÚNICA tarefa. Se der certo e
    // achar algo, esta lista vale; se falhar ou não achar nada, vale a da correção principal.
    const segurancaPass = await segurancaPromise;
    if (segurancaPass && segurancaPass.length > 0) gradeResult.condutas_inseguras = segurancaPass;

    // Coerce array-shaped fields into markdown bullet strings (defensive normalization)
    const coerceToMarkdown = (val: any): string => {
      if (val == null) return "";
      if (Array.isArray(val)) return val.map((v) => `- ${String(v).trim()}`).join("\n");
      return String(val);
    };
    const feedbackResumido = coerceToMarkdown(gradeResult.feedback_resumido);
    let orientacoes = coerceToMarkdown(gradeResult.orientacoes_melhoria);
    if (gradeResult.evidencias) {
      const ev = gradeResult.evidencias;
      const evidLines: string[] = [];
      if (Array.isArray(ev.anamnese) && ev.anamnese.length) {
        evidLines.push("**Evidências — Anamnese:**");
        ev.anamnese.forEach((e: string) => evidLines.push(`- ${e}`));
      }
      if (Array.isArray(ev.mai) && ev.mai.length) {
        evidLines.push("\n**Evidências — MAI:**");
        ev.mai.forEach((e: string) => evidLines.push(`- ${e}`));
      }
      if (Array.isArray(ev.ficha) && ev.ficha.length) {
        evidLines.push("\n**Evidências — Ficha:**");
        ev.ficha.forEach((e: string) => evidLines.push(`- ${e}`));
      }
      if (evidLines.length) {
        orientacoes = `${orientacoes}\n\n${evidLines.join("\n")}`.trim();
      }
    }

    // ===== Cálculo da nota no servidor (a IA só devolve subnotas) =====
    const rawSubs = gradeResult.subscores || {};
    const subs: Record<string, number> = {};
    for (const k of [...ANAMNESE_KEYS, ...(maiEnabled ? MAI_KEYS : [])]) subs[k] = round2(clamp(num(rawSubs[k]), 0, 1));
    // Sem MAI enviado, a seção B é zerada independentemente do que o modelo devolver.
    // Sem MAI na atividade (Enfermagem/Medicina), as subnotas do MAI nem são gravadas: é isso que marca a nota como "sem MAI".
    if (maiEnabled && !maiData) for (const k of MAI_KEYS) subs[k] = 0;
    // Com ficha, as três dimensões sempre são gravadas (mesmo zeradas): é isso que marca a nota como "com ficha".
    // Ficha vazia zera a seção independentemente do que o modelo devolver.
    if (fichaEnabled) {
      for (const k of FICHA_KEYS) subs[k] = fichaHasContent ? round2(clamp(num(rawSubs[k]), 0, 1)) : 0;
    }

    // Cobertura calculada: nas dimensões de conteúdo, a nota é a média ponderada entre o julgamento da IA e a
    // cobertura das informações alvo daquela área (o servidor calcula a cobertura a partir dos ids que a IA marcou).
    const obtidas: string[] = Array.isArray(gradeResult.informacoes_obtidas) ? gradeResult.informacoes_obtidas.map(String) : [];
    const subsIa = { ...subs };
    let coberturaDim: Record<string, number> = {};
    if (gabarito && caseV2) {
      coberturaDim = coberturaPorDimensao(caseV2, gabarito, obtidas);
      for (const [k, cov] of Object.entries(coberturaDim)) {
        if (k in subs) subs[k] = round2(subs[k] * (1 - COBERTURA_PESO) + cov * COBERTURA_PESO);
      }
    }

    const rawAnamneseSum = ANAMNESE_KEYS.reduce((s, k) => s + subs[k], 0);
    const base = baseScores(subs);
    const notaAnamnese = base.anamnese;
    const notaMai = base.mai;
    const notaFicha = base.ficha;

    const rawBp = gradeResult.bonus_penalidades || {};
    const bonus = clamp(Math.abs(num(rawBp.comunicacao_empatica_bonus)), 0, MAX_BONUS);
    // A penalidade por erro de segurança vem da lista de condutas inseguras (cada item vale o da tabela, no máximo 0,5).
    // Sem lista, usa o número que o modelo devolveu (compatibilidade com respostas antigas).
    const condutas: Array<{ registro: string; descricao: string; penalidade: number }> = Array.isArray(gradeResult.condutas_inseguras)
      ? gradeResult.condutas_inseguras
          .map((c: any) => ({
            registro: c?.registro === "ficha" ? "ficha" : "chat",
            descricao: String(c?.descricao || "").trim(),
            penalidade: clamp(Math.abs(num(c?.penalidade)) || 0.3, 0.1, 0.5),
          }))
          .filter((c: { descricao: string }) => c.descricao)
      : [];
    const erroSeguranca = condutas.length > 0
      ? condutas.reduce((s, c) => s + c.penalidade, 0)
      : Math.abs(num(rawBp.erro_seguranca_penalidade));
    const penalty = clamp(erroSeguranca + Math.abs(num(rawBp.ignorou_alergia_penalidade)), 0, MAX_PENALTY);
    const bonusPenalidades = {
      comunicacao_empatica_bonus: round2(bonus),
      erro_seguranca_penalidade: round2(Math.min(erroSeguranca, MAX_PENALTY)),
      ignorou_alergia_penalidade: round2(Math.abs(num(rawBp.ignorou_alergia_penalidade))),
    };
    const notaFinal = round2(clamp(base.total + bonus - penalty, 0, 10));

    // Segundo juiz: só registra a nota do outro provedor na proveniência. Nada é gravado em virtual_patient_grades.
    if (juiz2) {
      await logAiOutput({
        module: "vp_nota_juiz2", functionName: "grade-virtual-patient", refTable: "virtual_patient_sessions", refId: String(session_id), actorUserId: userId,
        meta: aiMeta, systemPrompt: systemPrompt, input: userContent,
        rubricVersion: (fichaEnabled ? RUBRIC_VERSION_FICHA : RUBRIC_VERSION) + (maiEnabled ? "" : "+sem-mai") + (gabarito ? "+gabarito" : ""),
        output: { ...gradeResult, _nota: notaFinal },
      });
      return new Response(JSON.stringify({ ok: true, juiz2: true, nota: notaFinal, provider: aiMeta.provider, model: aiMeta.model }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Upsert grade (overwrite if re-graded)
    const { data: existing } = await supabase
      .from("virtual_patient_grades")
      .select("id")
      .eq("session_id", session_id)
      .maybeSingle();

    // Clinical Efficiency (0–5): cobertura da anamnese. O tamanho da conversa não entra
    // mais no cálculo (antes, passar de 25 mensagens reduzia o indicador).
    // Com gabarito: cobertura ponderada das informações alvo (Essencial 3, Importante 2, Complementar 1).
    const coverage = gabarito
      ? coberturaInformacoes(gabarito, obtidas)
      : clamp(rawAnamneseSum / ANAMNESE_KEYS.length, 0, 1);
    const efficiency = Math.round(coverage * 5 * 10) / 10;

    const payload = {
      session_id,
      class_virtual_patient_id,
      subscores: subs,
      bonus_penalidades: bonusPenalidades,
      nota_final: notaFinal,
      nota_microlearning: efficiency,
      feedback_resumido: feedbackResumido,
      orientacoes_melhoria: orientacoes,
      // Cada conduta insegura vira uma flag com o registro onde estava; as demais flags da IA entram sem repetir.
      flags_seguranca: (() => {
        const doModelo: string[] = Array.isArray(gradeResult.flags_seguranca) ? gradeResult.flags_seguranca.map(String) : [];
        const dasCondutas = condutas.map((c) => `[${c.registro === "ficha" ? "ficha" : "conversa"}] ${c.descricao} (−${c.penalidade.toFixed(1).replace(".", ",")})`);
        // Com a lista da auditoria, só ela vira flag (cada flag corresponde a uma penalidade). Sem lista, valem as flags da IA.
        return condutas.length > 0 ? dasCondutas : doModelo;
      })(),
      rubric_version: (fichaEnabled ? RUBRIC_VERSION_FICHA : RUBRIC_VERSION) + (maiEnabled ? "" : "+sem-mai") + (gabarito ? "+gabarito" : ""),
      grading_model: gradingModel,
      graded_at: new Date().toISOString(),
      raw_ai_response: rawResponse + "\n\n[SERVIDOR] " + JSON.stringify({ subscores_ia: subsIa, cobertura_por_dimensao: coberturaDim, cobertura_peso: gabarito ? COBERTURA_PESO : 0, informacoes_obtidas: gabarito ? obtidas : undefined }),
    };

    // P14: paciente de treino libera o feedback ao aluno assim que a correção termina (o avaliativo continua liberado pelo docente).
    // Se a coluna ainda não existir no banco, o erro é ignorado e a correção segue como avaliativa.
    const { data: cvpMode } = await supabase
      .from("class_virtual_patients")
      .select("mode")
      .eq("id", class_virtual_patient_id)
      .maybeSingle();
    if ((cvpMode as any)?.mode === "treino") {
      (payload as any).feedback_released = true;
      (payload as any).feedback_released_at = new Date().toISOString();
    }

    if (existing?.id) {
      const { error: updErr } = await supabase.from("virtual_patient_grades").update(payload).eq("id", existing.id);
      if (updErr) console.error("Failed to update grade:", updErr);
    } else {
      const { error: insertErr } = await supabase.from("virtual_patient_grades").insert(payload);
      if (insertErr) console.error("Failed to save grade:", insertErr);
    }
    await logAiOutput({
      module: "vp", functionName: "grade-virtual-patient", refTable: "virtual_patient_sessions", refId: String(session_id), actorUserId: userId,
      meta: aiMeta, systemPrompt: systemPrompt, input: userContent, rubricVersion: payload.rubric_version, output: gradeResult,
    });

    return new Response(JSON.stringify({
      success: true,
      grade: {
        ...gradeResult,
        subscores: subs,
        bonus_penalidades: bonusPenalidades,
        nota_anamnese: notaAnamnese, // 0–6 sem ficha, 0–4 com ficha
        nota_anamnese_0a6: notaAnamnese,
        nota_mai_0a4: notaMai,
        nota_ficha_0a2: notaFicha,
        nota_final_0a10: notaFinal,
      },
    }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("Grade error:", err);
    return new Response(JSON.stringify({ error: (err as Error).message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
