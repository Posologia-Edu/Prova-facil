// Escreve o feedback final de uma dupla (ou aluno) a partir da correção item a item e das anotações do professor.
// Faz o passo que o professor fazia à mão no Gemini: sintetiza a correção em um texto só, no tom do professor.
// O texto é um RASCUNHO: o professor lê, edita e só então envia. Usa o Gemini (route "google") e o guia de voz de _shared/feedback-voz.ts.
// Autorização: só o dono da sala (login).
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { callAiWithFallback } from "../_shared/ai-caller.ts";
import { logAiOutput, type AiMeta } from "../_shared/ai-output-log.ts";
import { getUserId, ownsRoom, unauthorized, forbidden } from "../_shared/auth-guard.ts";
import { conferirFeedback, sistemaFeedback } from "../_shared/feedback-voz.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

// área da tela -> tabela da sala (para conferir o dono)
const TABELAS: Record<string, string> = {
  reconciliation: "reconciliation_rooms",
  documentation: "documentation_rooms",
  soap: "soap_rooms",
  simulation: "simulation_rooms",
  nursing: "nursing_rooms",
  nutrition: "nutrition_rooms",
  dentistry: "dentistry_rooms",
  medicine: "medicine_rooms",
  physiotherapy: "physiotherapy_rooms",
  biomedicine: "biomedicine_rooms",
};
const clip = (s: unknown, n: number) => String(s ?? "").trim().slice(0, n);

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const { area, room_id, correcao_texto, nota, notas_professor, destinatario, contexto } = await req.json();
    const tabela = TABELAS[String(area)];
    if (!tabela || typeof room_id !== "string") return json({ error: "Dados incompletos" }, 400);

    const userId = await getUserId(req);
    if (!userId) return unauthorized(corsHeaders);
    if (!(await ownsRoom(tabela, room_id, userId))) return forbidden(corsHeaders);

    const correcao = clip(correcao_texto, 14000);
    const anotacoes = clip(notas_professor, 3000);
    if (!correcao && !anotacoes) return json({ error: "Não há correção nem anotações para escrever o feedback." }, 400);
    const notaNum = nota == null || nota === "" || !Number.isFinite(Number(nota)) ? null : Math.max(0, Math.min(10, Number(nota)));
    const dest: "dupla" | "aluno" = destinatario === "aluno" ? "aluno" : "dupla";

    const entrada = `[ATIVIDADE]
${clip(contexto, 300) || "Simulação realística de Farmácia Clínica"}

[NOTA FINAL, de 0 a 10; use só para dosar o tamanho e o tom, sem citá-la]
${notaNum == null ? "(não informada)" : notaNum.toFixed(2)}

[CORREÇÃO ITEM A ITEM, material de trabalho do professor]
${correcao || "(não disponível)"}

[ANOTAÇÕES DO PROFESSOR; mandam sobre a correção]
${anotacoes || "(nenhuma)"}

Escreva agora o feedback.`;

    const system = sistemaFeedback(dest);
    let texto = "";
    let problemas: string[] = [];
    // Até duas tentativas: na segunda, o modelo recebe a lista do que ficou fora do guia de voz.
    let aiMeta: AiMeta = {};
    for (let tentativa = 0; tentativa < 2; tentativa++) {
      const extra = tentativa === 0 || !texto
        ? ""
        : `\n\nO texto anterior saiu do guia de voz: ${problemas.join("; ")}. Reescreva corrigindo isso, mantendo os fatos. Texto anterior:\n${texto}`;
      let response: Response | null = null;
      for (let t429 = 0; t429 <= 2; t429++) {
        ({ response, ...aiMeta } = await callAiWithFallback(
          { model: "google/gemini-2.5-pro", route: "google", temperature: 0.9, messages: [{ role: "system", content: system }, { role: "user", content: entrada + extra }] },
          { userId, promptType: "write-dupla-feedback" },
        ));
        if (response.status !== 429 || t429 === 2) break;
        const ra = Number(response.headers.get("Retry-After"));
        await new Promise((r) => setTimeout(r, (ra > 0 ? Math.min(ra, 30) : 6 * 2 ** t429) * 1000));
      }
      if (!response || !response.ok) {
        let detalhe = "";
        try { const b = await response!.clone().json(); detalhe = String((Array.isArray(b) ? b[0] : b)?.error?.message || b?.error || b?.message || "").slice(0, 200); } catch { /* sem corpo JSON */ }
        return json({ error: `IA indisponível (${response?.status})${detalhe ? `: ${detalhe}` : ""}` }, 502);
      }
      const ai = await response.json();
      const bruto = String(ai.choices?.[0]?.message?.content || "").trim().replace(/^```[a-z]*\s*|\s*```$/g, "").replace(/^["“]|["”]$/g, "").trim();
      if (!bruto) continue;
      texto = bruto;
      problemas = conferirFeedback(texto, notaNum);
      if (problemas.length === 0) break;
    }
    if (!texto) return json({ error: "A IA devolveu um texto vazio. Tente de novo." }, 502);
    await logAiOutput({
      module: "feedback_dupla", functionName: "write-dupla-feedback", refTable: "simulation_rooms", refId: room_id ? String(room_id) : null, actorUserId: userId,
      meta: aiMeta, systemPrompt: system, input: entrada, rubricVersion: "feedback_voz_humana", output: { texto, avisos: problemas },
    });
    // Se ainda sobrou algo, devolve o texto mesmo assim, com o aviso: o professor revisa de qualquer jeito.
    return json({ feedback: texto, avisos: problemas });
  } catch (e) {
    console.error("write-dupla-feedback error:", e);
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido" }, 500);
  }
});
