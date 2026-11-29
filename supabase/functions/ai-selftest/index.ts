import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { CLAUDE_MODELS, GEMINI_MODELS, callAiWithFallback, getProviderStatus } from "../_shared/ai-caller.ts";
import { getUserId, unauthorized } from "../_shared/auth-guard.ts";

// Autoteste dos provedores de IA. Não grava nada. Nunca devolve chaves.
//  - Cada provedor (Claude e Gemini) é testado direto, por papel (pro e flash), com chamada de ferramenta forçada.
//  - Os testes de desvio mostram que, quando o Claude falha ou devolve resposta ruim, o Gemini responde no lugar.
// Responde, para cada teste: ok, provedor que respondeu, tempo, motivo do desvio e a mensagem de erro quando falha.

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const TOOL = {
  type: "function",
  function: {
    name: "ping",
    description: "Responde que está funcionando.",
    parameters: { type: "object", properties: { resposta: { type: "string" } }, required: ["resposta"] },
  },
};

const FORCED = { type: "function", function: { name: "ping" } };

async function testar(nome: string, papel: "pro" | "flash", extra: Record<string, unknown>, modelo: string) {
  const t0 = Date.now();
  try {
    const { response, provider, fallbackReason } = await callAiWithFallback({
      model: papel,
      messages: [{ role: "user", content: "Chame a função ping com resposta 'ok'." }],
      tools: [TOOL],
      tool_choice: FORCED,
      ...extra,
    });
    const ms = Date.now() - t0;
    if (!response.ok) {
      const txt = await response.text().catch(() => "");
      let msg = txt.slice(0, 300);
      try { const p = JSON.parse(txt); msg = p?.error?.message || p?.error || p?.[0]?.error?.message || msg; } catch { /* texto cru */ }
      return { nome, papel, modelo, ok: false, status: response.status, ms, provedor: provider, motivo_desvio: fallbackReason ?? null, erro: String(msg) };
    }
    const data = await response.json();
    const args = data?.choices?.[0]?.message?.tool_calls?.[0]?.function?.arguments;
    return { nome, papel, modelo, ok: true, status: 200, ms, provedor: provider, motivo_desvio: fallbackReason ?? null, chamou_ferramenta: !!args };
  } catch (e) {
    return { nome, papel, modelo, ok: false, status: 0, ms: Date.now() - t0, erro: (e as Error).message };
  }
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const userId = await getUserId(req);
  if (!userId) return unauthorized(corsHeaders);

  const status = await getProviderStatus();

  const [claudePro, claudeFlash, geminiPro, geminiFlash] = await Promise.all([
    testar("claude_direto", "pro", { route: "anthropic", noFallback: true }, CLAUDE_MODELS.pro),
    testar("claude_direto", "flash", { route: "anthropic", noFallback: true }, CLAUDE_MODELS.flash),
    testar("gemini_direto", "pro", { route: "google" }, GEMINI_MODELS.pro),
    testar("gemini_direto", "flash", { route: "google" }, GEMINI_MODELS.flash),
  ]);

  // Desvio: o provedor que responde aqui deve ser "google". Roda em sequência para não pagar tudo ao mesmo tempo.
  const desvioRespostaRuim = await testar("desvio_resposta_ruim", "flash", { route: "anthropic", validate: () => "teste_simulado" }, GEMINI_MODELS.flash);
  const desvioLimite = await testar("desvio_erro_limite", "flash", { route: "anthropic", simulateClaudeError: "limite" }, GEMINI_MODELS.flash);

  return new Response(
    JSON.stringify({
      roteamento: status,
      resultados: [claudePro, claudeFlash, geminiPro, geminiFlash],
      desvios: [desvioRespostaRuim, desvioLimite],
      imagem: GEMINI_MODELS.image,
    }),
    { headers: { ...corsHeaders, "Content-Type": "application/json" } },
  );
});
