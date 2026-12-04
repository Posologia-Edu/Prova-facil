import { createClient } from "https://esm.sh/@supabase/supabase-js@2.119.0";
import Anthropic from "npm:@anthropic-ai/sdk@1.14.0";

// Provedores de IA do sistema: Claude (Anthropic) como primário e Gemini (Google) como reserva.
// Quem manda é ai_provider_state.primary ('anthropic' | 'google'). Com 'google', o Claude nem é chamado.
// Com 'anthropic', cada chamada tenta o Claude e cai no Gemini se houver erro de API ou resposta inutilizável.
// Proibido: Lovable AI gateway e qualquer outro provedor (ver memória "gemini-only-no-lovable-gateway").

interface AiCallOptions {
  messages: Array<{ role: string; content: string | any[]; tool_calls?: any[]; tool_call_id?: string }>;
  model?: string;
  stream?: boolean;
  tools?: any[];
  tool_choice?: any;
  modalities?: string[];
  temperature?: number;
  /** Cancela a chamada (ex.: AbortController com prazo menor que o limite da edge function). */
  signal?: AbortSignal;
  /**
   * Validador próprio da função (só não-streaming). Recebe a resposta no formato OpenAI e devolve um motivo
   * (texto curto, ex.: "sem_nota") quando a resposta do Claude for inutilizável, ou null quando estiver boa.
   */
  validate?: (data: any) => string | null;
  /** Só para testes: "anthropic" tenta o Claude primeiro ignorando a configuração; "google" usa só o Gemini. */
  route?: "anthropic" | "google";
  /** Só para testes: com route "anthropic", não cai no Gemini; devolve o erro do Claude. */
  noFallback?: boolean;
  /** Só para testes: simula um erro do Claude ("credito", "limite", "sobrecarga", "rede"). */
  simulateClaudeError?: string;
}

interface AiUsageContext {
  userId: string;
  promptType: string;
}

type Provider = "anthropic" | "google";
type ModelRole = "pro" | "flash" | "image";

const GOOGLE_OPENAI_URL = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
const GOOGLE_NATIVE_URL = "https://generativelanguage.googleapis.com/v1beta/models";

/**
 * Modelos Gemini em uso, num só lugar. Para trocar o modelo de todo o sistema, altere aqui.
 *  - pro: raciocínio e julgamento (correção, geração de casos, revisões)
 *  - flash: conversa e tarefas leves
 *  - image: geração de imagem (API nativa do Gemini)
 * Os nomes precisam existir para a chave do Google em uso (lista: GET /v1beta/models).
 */
export const GEMINI_MODELS = {
  pro: "gemini-3.1-pro-preview",
  flash: "gemini-3.8-flash",
  image: "gemini-2.5-flash-image",
} as const;

/**
 * Modelos Claude em uso. Imagem não existe no Claude: a geração de imagem fica sempre no Gemini.
 * `effort` controla quanto o modelo raciocina (e gasta): medium para julgamento, low para conversa e tarefas leves.
 */
export const CLAUDE_MODELS = {
  pro: "claude-sonnet-5-5",
  flash: "claude-haiku-5-5",
} as const;
const CLAUDE_EFFORT: Record<"pro" | "flash", "low" | "medium"> = { pro: "medium", flash: "low" };
const CLAUDE_MAX_TOKENS = { normal: 16000, stream: 32000 };
const CLAUDE_TIMEOUT_MS = 90_000;
const CLAUDE_COOLDOWN_MS = 10 * 60 * 1000;

/** Papel do modelo pedido pelo código (ex.: "google/gemini-2.5-pro", "gemini-3.8-flash"): image, pro ou flash. */
function modelRole(requested?: string): ModelRole {
  const m = (requested || "").replace(/^(google\/|models\/)/, "").toLowerCase();
  if (m.includes("image")) return "image";
  if (m.includes("pro")) return "pro";
  return "flash";
}

/** Converte o nome pedido pelo código no modelo Gemini configurado acima. */
export function resolveGeminiModel(requested?: string): string {
  return GEMINI_MODELS[modelRole(requested)];
}

// Custo aproximado por 1M de tokens (USD). Modelo fora da tabela = custo não estimado (0).
const COST_PER_1M_TOKENS: Record<string, { input: number; output: number }> = {
  "gemini-2.5-flash": { input: 0.15, output: 0.60 },
  "claude-sonnet-5-5": { input: 2.0, output: 10.0 },
  "claude-haiku-5-5": { input: 0.10, output: 0.50 }, // vale até 100K tokens de entrada
};

function estimateCost(model: string, tokensInput: number, tokensOutput: number): number {
  const costs = COST_PER_1M_TOKENS[model];
  if (!costs) return 0;
  return (tokensInput * costs.input + tokensOutput * costs.output) / 1_000_000;
}

function extractProviderErrorMessage(raw: string | null | undefined): string | null {
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw);

    if (typeof parsed === "string") return parsed;
    if (typeof parsed?.error === "string") return parsed.error;
    if (typeof parsed?.message === "string") return parsed.message;
    if (typeof parsed?.details === "string") return parsed.details;
    if (typeof parsed?.error?.message === "string") return parsed.error.message;
    if (Array.isArray(parsed) && typeof parsed[0]?.error?.message === "string") return parsed[0].error.message;
  } catch {
    // Ignore JSON parse failures and fall back to raw text.
  }

  const trimmed = raw.trim();
  return trimmed ? trimmed.slice(0, 400) : null;
}

function serviceClient() {
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
}

async function logAiUsage(
  provider: Provider,
  model: string,
  promptType: string,
  userId: string,
  tokensInput: number,
  tokensOutput: number,
  fallbackReason?: string | null,
) {
  try {
    const supabase = serviceClient();
    const row: Record<string, unknown> = {
      user_id: userId,
      provider,
      model,
      prompt_type: promptType,
      tokens_input: tokensInput,
      tokens_output: tokensOutput,
      estimated_cost_usd: estimateCost(model, tokensInput, tokensOutput),
    };
    const { error } = await supabase.from("ai_usage_log").insert({ ...row, fallback_reason: fallbackReason ?? null });
    // Se a coluna fallback_reason ainda não existe (SQL não rodado), grava sem ela.
    if (error) await supabase.from("ai_usage_log").insert(row);
  } catch (err) {
    console.warn("Failed to log AI usage:", (err as Error).message);
  }
}

// ---------------------------------------------------------------------------------------------
// Configuração dos provedores (chaves, primário, pausa do Claude). Cache de 30 s por instância.
// ---------------------------------------------------------------------------------------------

interface ProviderConfig {
  primary: Provider;
  anthropicKey: string | null;
  googleKey: string | null;
  claudeCooldownUntil: number;
}

let configCache: { at: number; cfg: ProviderConfig } | null = null;
const CONFIG_TTL_MS = 30_000;

async function loadConfig(): Promise<ProviderConfig> {
  if (configCache && Date.now() - configCache.at < CONFIG_TTL_MS) return configCache.cfg;
  const supabase = serviceClient();
  const [keys, state] = await Promise.all([
    supabase.from("ai_api_keys").select("provider, api_key").in("provider", ["google", "anthropic"]).eq("is_active", true).neq("api_key", ""),
    supabase.from("ai_provider_state").select("key, value, until").in("key", ["primary", "anthropic_cooldown"]),
  ]);
  const keyOf = (p: string) => ((keys.data as any[]) || []).find((k) => k.provider === p)?.api_key || null;
  const stateRows = state.error ? [] : ((state.data as any[]) || []); // tabela ainda não criada = Gemini primário
  const primaryRow = stateRows.find((r) => r.key === "primary");
  const cooldownRow = stateRows.find((r) => r.key === "anthropic_cooldown");
  const cfg: ProviderConfig = {
    primary: primaryRow?.value === "anthropic" ? "anthropic" : "google",
    anthropicKey: keyOf("anthropic"),
    googleKey: keyOf("google"),
    claudeCooldownUntil: cooldownRow?.until ? new Date(cooldownRow.until).getTime() : 0,
  };
  configCache = { at: Date.now(), cfg };
  return cfg;
}

/** Pausa o Claude por alguns minutos (erro de crédito ou de chave), para não pagar um erro a cada chamada. */
async function pauseClaude(reason: string) {
  const until = new Date(Date.now() + CLAUDE_COOLDOWN_MS);
  if (configCache) configCache.cfg.claudeCooldownUntil = until.getTime();
  try {
    await serviceClient().from("ai_provider_state").upsert({ key: "anthropic_cooldown", value: reason, until: until.toISOString(), updated_at: new Date().toISOString() });
  } catch (err) {
    console.warn("Failed to pause Claude:", (err as Error).message);
  }
}

/** Estado atual do roteamento, para o autoteste e a tela de administração. Nunca devolve chaves. */
export async function getProviderStatus() {
  configCache = null;
  const cfg = await loadConfig();
  return {
    primary: cfg.primary,
    anthropic_key: !!cfg.anthropicKey,
    google_key: !!cfg.googleKey,
    claude_pausado_ate: cfg.claudeCooldownUntil > Date.now() ? new Date(cfg.claudeCooldownUntil).toISOString() : null,
  };
}

function jsonError(status: number, message: string): Response {
  return new Response(JSON.stringify({ error: message }), { status, headers: { "Content-Type": "application/json" } });
}

const NO_KEY_MESSAGE =
  "Chave do Google (Gemini) não configurada ou inativa. Cadastre uma chave ativa do provedor Google em Configurações de IA.";

const approxTokens = (messages: AiCallOptions["messages"]) =>
  Math.ceil(messages.reduce((sum, m) => sum + (typeof m.content === "string" ? m.content.length : JSON.stringify(m.content).length), 0) / 4);

// ---------------------------------------------------------------------------------------------
// Claude (API nativa da Anthropic) com tradução de/para o formato OpenAI que as funções já leem.
// ---------------------------------------------------------------------------------------------

function parseDataUrl(url: string): { media: string; data: string } | null {
  const m = /^data:([^;,]+);base64,(.*)$/s.exec(url || "");
  return m ? { media: m[1], data: m[2] } : null;
}

function nonEmpty(text: string): string {
  return text && text.trim() ? text : "(sem conteúdo)";
}

function toClaudeContent(content: string | any[]): string | any[] {
  if (typeof content === "string") return nonEmpty(content);
  const blocks = (content || []).map((part: any) => {
    if (part?.type === "text") return part.text && part.text.trim() ? { type: "text", text: part.text } : null;
    if (part?.type === "image_url") {
      const url: string = part.image_url?.url ?? part.image_url;
      const d = parseDataUrl(url);
      if (d) {
        if (d.media === "application/pdf") return { type: "document", source: { type: "base64", media_type: d.media, data: d.data } };
        return { type: "image", source: { type: "base64", media_type: d.media, data: d.data } };
      }
      return { type: "image", source: { type: "url", url } };
    }
    return { type: "text", text: JSON.stringify(part) };
  }).filter(Boolean);
  return blocks.length ? blocks : "(sem conteúdo)";
}

function buildClaudeBody(options: AiCallOptions, role: "pro" | "flash") {
  const system: string[] = [];
  const messages: any[] = [];

  for (const m of options.messages) {
    if (m.role === "system") {
      system.push(typeof m.content === "string" ? m.content : m.content.map((p: any) => p?.text ?? "").join("\n"));
    } else if (m.role === "tool") {
      messages.push({ role: "user", content: [{ type: "tool_result", tool_use_id: m.tool_call_id, content: nonEmpty(typeof m.content === "string" ? m.content : JSON.stringify(m.content)) }] });
    } else if (m.role === "assistant" && m.tool_calls?.length) {
      const blocks: any[] = [];
      if (typeof m.content === "string" && m.content.trim()) blocks.push({ type: "text", text: m.content });
      for (const tc of m.tool_calls) {
        let input: any = {};
        try { input = JSON.parse(tc.function?.arguments || "{}"); } catch { /* argumentos inválidos: segue com {} */ }
        blocks.push({ type: "tool_use", id: tc.id, name: tc.function?.name, input });
      }
      messages.push({ role: "assistant", content: blocks });
    } else {
      messages.push({ role: m.role === "assistant" ? "assistant" : "user", content: toClaudeContent(m.content) });
    }
  }
  if (!messages.length || messages[0].role !== "user") messages.unshift({ role: "user", content: "(início da conversa)" });
  // Sonnet 5.5 e Haiku 5.5 não aceitam resposta pré-preenchida: a conversa precisa terminar no usuário.
  if (messages[messages.length - 1].role === "assistant") messages.push({ role: "user", content: "Continue." });

  const body: any = {
    model: CLAUDE_MODELS[role],
    max_tokens: options.stream ? CLAUDE_MAX_TOKENS.stream : CLAUDE_MAX_TOKENS.normal,
    messages,
    output_config: { effort: CLAUDE_EFFORT[role] },
    // temperature não é enviada: esses modelos rejeitam valores diferentes do padrão.
  };

  if (options.tools?.length && options.tool_choice !== "none") {
    body.tools = options.tools.map((t: any) => ({
      name: t.function.name,
      description: t.function.description ?? "",
      input_schema: t.function.parameters ?? { type: "object", properties: {} },
    }));
    // tool_choice forçado dá erro 400 nesses modelos: usa "auto" e manda a instrução no prompt de sistema.
    const forced = options.tool_choice?.function?.name as string | undefined;
    if (forced) {
      system.push(`Responda chamando a ferramenta "${forced}", e somente ela.`);
      body.tool_choice = { type: "auto", disable_parallel_tool_use: true };
    } else if (options.tool_choice === "required") {
      system.push("Responda chamando uma das ferramentas disponíveis.");
      body.tool_choice = { type: "auto" };
    }
  }
  if (system.length) body.system = system.join("\n\n");
  return body;
}

const FINISH_REASON: Record<string, string> = { tool_use: "tool_calls", max_tokens: "length", refusal: "content_filter" };

function claudeToOpenAI(msg: any) {
  const blocks: any[] = msg.content || [];
  const text = blocks.filter((b) => b.type === "text").map((b) => b.text).join("");
  const toolCalls = blocks.filter((b) => b.type === "tool_use").map((b) => ({
    id: b.id,
    type: "function",
    function: { name: b.name, arguments: JSON.stringify(b.input ?? {}) },
  }));
  const u = msg.usage || {};
  return {
    id: msg.id,
    model: msg.model,
    choices: [{
      index: 0,
      message: { role: "assistant", content: text, ...(toolCalls.length ? { tool_calls: toolCalls } : {}) },
      finish_reason: FINISH_REASON[msg.stop_reason] || "stop",
    }],
    usage: {
      prompt_tokens: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0),
      completion_tokens: u.output_tokens ?? 0,
    },
    stop_reason: msg.stop_reason,
  };
}

/** Motivo pelo qual a resposta do Claude não serve (e o Gemini deve responder), ou null se estiver boa. */
function badResponseReason(data: any, options: AiCallOptions): string | null {
  const choice = data?.choices?.[0];
  if (!choice) return "vazia";
  if (data.stop_reason === "refusal") return "recusa";
  if (choice.finish_reason === "length") return "cortada";
  const calls: any[] = choice.message?.tool_calls || [];
  const forced = !!options.tool_choice?.function?.name || options.tool_choice === "required";
  if (forced && calls.length === 0) return "sem_ferramenta";
  if (calls.length === 0 && !(choice.message?.content || "").trim()) return "vazia";
  try {
    return options.validate?.(data) ?? null;
  } catch (err) {
    console.warn("validate() lançou erro:", (err as Error).message);
    return "validador_falhou";
  }
}

interface ClaudeFailure { reason: string; pause: boolean; fallback: boolean; status: number; message: string }

function classifyClaudeError(err: unknown): ClaudeFailure {
  const message = (err as Error)?.message || String(err);
  if (err instanceof Anthropic.APIUserAbortError) return { reason: "cancelado", pause: false, fallback: false, status: 499, message };
  if (err instanceof Anthropic.APIConnectionTimeoutError) return { reason: "timeout", pause: false, fallback: true, status: 504, message };
  if (err instanceof Anthropic.APIConnectionError) return { reason: "rede", pause: false, fallback: true, status: 502, message };
  if (err instanceof Anthropic.APIError) {
    const status = err.status ?? 0;
    const low = message.toLowerCase();
    if (status === 402 || (status === 400 && /credit balance|billing|plans & billing/.test(low))) return { reason: "credito", pause: true, fallback: true, status, message };
    if (status === 401 || status === 403) return { reason: "chave", pause: true, fallback: true, status, message };
    if (status === 429) return { reason: "limite", pause: false, fallback: true, status, message };
    if (status === 529) return { reason: "sobrecarga", pause: false, fallback: true, status, message };
    if (status === 408 || status >= 500) return { reason: `erro_${status}`, pause: false, fallback: true, status, message };
    return { reason: `pedido_invalido_${status}`, pause: false, fallback: false, status: status || 400, message };
  }
  return { reason: "erro_desconhecido", pause: false, fallback: true, status: 500, message };
}

function simulatedFailure(kind: string): ClaudeFailure {
  const map: Record<string, ClaudeFailure> = {
    credito: { reason: "credito", pause: false, fallback: true, status: 400, message: "simulado: credit balance is too low" },
    limite: { reason: "limite", pause: false, fallback: true, status: 429, message: "simulado: rate limit" },
    sobrecarga: { reason: "sobrecarga", pause: false, fallback: true, status: 529, message: "simulado: overloaded" },
    rede: { reason: "rede", pause: false, fallback: true, status: 502, message: "simulado: falha de rede" },
  };
  return map[kind] || map.rede;
}

const sse = (obj: unknown) => new TextEncoder().encode(`data: ${JSON.stringify(obj)}\n\n`);
const SSE_DONE = new TextEncoder().encode("data: [DONE]\n\n");

type ClaudeResult = { ok: true; response: Response } | { ok: false; failure: ClaudeFailure };

async function tryClaude(
  options: AiCallOptions,
  apiKey: string,
  usageContext: AiUsageContext | undefined,
  fallbackReason: null,
): Promise<ClaudeResult> {
  if (options.simulateClaudeError) return { ok: false, failure: simulatedFailure(options.simulateClaudeError) };

  const role = modelRole(options.model) === "pro" ? "pro" : "flash";
  const model = CLAUDE_MODELS[role];
  const signal = options.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(CLAUDE_TIMEOUT_MS)]) : AbortSignal.timeout(CLAUDE_TIMEOUT_MS);
  const client = new Anthropic({ apiKey, maxRetries: 0 }); // sem retentativa: o reserva é o Gemini
  const body = buildClaudeBody(options, role);

  try {
    if (!options.stream) {
      const msg = await client.messages.create(body, { signal });
      const data = claudeToOpenAI(msg);
      const bad = badResponseReason(data, options);
      if (bad) return { ok: false, failure: { reason: bad, pause: false, fallback: true, status: 502, message: `Resposta do Claude descartada: ${bad}` } };
      if (usageContext) logAiUsage("anthropic", model, usageContext.promptType, usageContext.userId, data.usage.prompt_tokens, data.usage.completion_tokens, fallbackReason);
      return { ok: true, response: new Response(JSON.stringify(data), { status: 200, headers: { "Content-Type": "application/json" } }) };
    }

    // Streaming: só dá para desviar se o Claude falhar ANTES do primeiro trecho de texto.
    const stream: any = await client.messages.create({ ...body, stream: true }, { signal });
    const iterator = stream[Symbol.asyncIterator]();
    let tokensIn = 0;
    let tokensOut = 0;
    const chunkOf = (text: string) => sse({ choices: [{ index: 0, delta: { content: text }, finish_reason: null }] });
    let first: Uint8Array | null = null;
    while (!first) {
      const { value, done } = await iterator.next();
      if (done) return { ok: false, failure: { reason: "vazia", pause: false, fallback: true, status: 502, message: "Stream do Claude terminou sem texto" } };
      if (value.type === "message_start") tokensIn = value.message?.usage?.input_tokens ?? 0;
      if (value.type === "message_delta" && value.delta?.stop_reason === "refusal") {
        return { ok: false, failure: { reason: "recusa", pause: false, fallback: true, status: 502, message: "Claude recusou" } };
      }
      if (value.type === "content_block_delta" && value.delta?.type === "text_delta" && value.delta.text) first = chunkOf(value.delta.text);
    }
    const body2 = new ReadableStream<Uint8Array>({
      start(c) { c.enqueue(first!); },
      async pull(c) {
        try {
          const { value, done } = await iterator.next();
          if (done) { finish(c); return; }
          if (value.type === "content_block_delta" && value.delta?.type === "text_delta" && value.delta.text) c.enqueue(chunkOf(value.delta.text));
          else if (value.type === "message_delta") tokensOut = value.usage?.output_tokens ?? tokensOut;
          else if (value.type === "message_stop") finish(c);
        } catch (err) {
          console.error("Claude stream interrompido:", (err as Error).message);
          finish(c);
        }
      },
      cancel() { try { stream.controller?.abort(); } catch { /* já encerrado */ } },
    });
    let closed = false;
    function finish(c: ReadableStreamDefaultController<Uint8Array>) {
      if (closed) return;
      closed = true;
      c.enqueue(sse({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] }));
      c.enqueue(SSE_DONE);
      c.close();
      if (usageContext) logAiUsage("anthropic", model, usageContext.promptType, usageContext.userId, tokensIn, tokensOut, fallbackReason);
    }
    return { ok: true, response: new Response(body2, { status: 200, headers: { "Content-Type": "text/event-stream" } }) };
  } catch (err) {
    // Com signal próprio o SDK reporta o estouro do tempo como "abortado". Se quem chamou NÃO cancelou, foi o tempo: desvia.
    if (err instanceof Anthropic.APIUserAbortError && !options.signal?.aborted) {
      return { ok: false, failure: { reason: "timeout", pause: false, fallback: true, status: 504, message: `Claude passou de ${CLAUDE_TIMEOUT_MS / 1000}s` } };
    }
    return { ok: false, failure: classifyClaudeError(err) };
  }
}

// ---------------------------------------------------------------------------------------------
// Gemini (Google), via endpoint compatível com OpenAI.
// ---------------------------------------------------------------------------------------------

async function callGemini(
  options: AiCallOptions,
  apiKey: string | null,
  usageContext: AiUsageContext | undefined,
  fallbackReason: string | null,
): Promise<Response> {
  if (!apiKey) return jsonError(503, NO_KEY_MESSAGE);

  const model = resolveGeminiModel(options.model);
  const body: any = { model, messages: options.messages };
  if (options.stream) body.stream = true;
  if (options.tools) body.tools = options.tools;
  if (options.tool_choice) body.tool_choice = options.tool_choice;
  if (options.modalities) body.modalities = options.modalities;
  if (options.temperature !== undefined) body.temperature = options.temperature;

  let response: Response;
  try {
    response = await fetch(GOOGLE_OPENAI_URL, {
      method: "POST",
      signal: options.signal,
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch (err) {
    console.error(`Gemini (${model}) request failed:`, (err as Error).message);
    return jsonError(502, `Falha de rede ao chamar o Gemini: ${(err as Error).message}`);
  }

  if (!response.ok) {
    const errBody = await response.clone().text().catch(() => "");
    console.error(`Gemini (${model}) returned ${response.status}: ${errBody.slice(0, 500)}`);
    return response;
  }

  if (usageContext) {
    if (!options.stream) {
      try {
        const data = await response.clone().json();
        logAiUsage("google", model, usageContext.promptType, usageContext.userId, data?.usage?.prompt_tokens ?? 0, data?.usage?.completion_tokens ?? 0, fallbackReason);
      } catch {
        logAiUsage("google", model, usageContext.promptType, usageContext.userId, approxTokens(options.messages), 0, fallbackReason);
      }
    } else {
      logAiUsage("google", model, usageContext.promptType, usageContext.userId, approxTokens(options.messages), 0, fallbackReason);
    }
  }
  return response;
}

/**
 * Chamada de IA. Claude primário (quando ai_provider_state.primary = 'anthropic') com Gemini de reserva.
 * Mantém o nome histórico `callAiWithFallback`; devolve também `fallbackReason` quando o Gemini respondeu no lugar do Claude.
 *
 * O Gemini assume quando o Claude: está sem crédito/chave (com pausa de 10 min), estoura limite, está sobrecarregado,
 * dá erro 5xx, timeout ou falha de rede, ou devolve resposta inutilizável (vazia, recusa, cortada, sem ferramenta
 * quando era obrigatória, ou reprovada pelo `validate` da função). Erro de pedido inválido (400 comum) NÃO desvia.
 * Em streaming, só desvia se o Claude falhar antes do primeiro trecho.
 */
export async function callAiWithFallback(
  options: AiCallOptions,
  usageContext?: AiUsageContext,
): Promise<{ response: Response; provider: Provider; fallbackReason?: string; model?: string }> {
  const cfg = await loadConfig();
  const claudeModel = CLAUDE_MODELS[modelRole(options.model) === "pro" ? "pro" : "flash"];
  const wantsClaude = options.route === "anthropic" || (options.route !== "google" && cfg.primary === "anthropic");
  const needsGemini = modelRole(options.model) === "image" || !!options.modalities?.includes("image");

  let fallbackReason: string | null = null;
  if (wantsClaude && !needsGemini) {
    const forced = options.route === "anthropic";
    if (!cfg.anthropicKey && !options.simulateClaudeError) fallbackReason = "sem_chave_claude";
    else if (!forced && cfg.claudeCooldownUntil > Date.now()) fallbackReason = "claude_em_pausa";
    else {
      const r = await tryClaude(options, cfg.anthropicKey || "", usageContext, null);
      if (r.ok) return { response: r.response, provider: "anthropic", model: claudeModel };
      console.warn(`Claude falhou (${r.failure.reason}, ${r.failure.status}): ${r.failure.message.slice(0, 300)}`);
      if (r.failure.pause && !options.route) await pauseClaude(r.failure.reason);
      if (options.noFallback || !r.failure.fallback) {
        return { response: jsonError(r.failure.status, r.failure.message), provider: "anthropic", model: claudeModel, fallbackReason: r.failure.reason };
      }
      fallbackReason = r.failure.reason;
    }
    if (options.noFallback) return { response: jsonError(503, `Claude indisponível (${fallbackReason}).`), provider: "anthropic", fallbackReason: fallbackReason! };
  }

  const response = await callGemini(options, cfg.googleKey, usageContext, fallbackReason);
  return { response, provider: "google", model: resolveGeminiModel(options.model), ...(fallbackReason ? { fallbackReason } : {}) };
}

/**
 * Geração de imagem pela API NATIVA do Gemini (o endpoint compatível com OpenAI não gera imagem).
 * O Claude não gera imagem: esta função é sempre Gemini, sem desvio.
 * A resposta é adaptada ao formato que os chamadores já leem: choices[0].message.images[0].image_url.url (data URL).
 */
export async function callAiImageWithFallback(
  options: AiCallOptions,
  usageContext?: AiUsageContext,
): Promise<{ response: Response; provider: string }> {
  const apiKey = (await loadConfig()).googleKey;
  if (!apiKey) return { response: jsonError(503, NO_KEY_MESSAGE), provider: "google" };

  const model = GEMINI_MODELS.image;
  const prompt = options.messages
    .map((m) => (typeof m.content === "string" ? m.content : JSON.stringify(m.content)))
    .join("\n\n");

  let res: Response;
  try {
    res = await fetch(`${GOOGLE_NATIVE_URL}/${model}:generateContent`, {
      method: "POST",
      signal: options.signal,
      headers: { "x-goog-api-key": apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { responseModalities: ["IMAGE", "TEXT"] },
      }),
    });
  } catch (err) {
    console.error("Gemini image request failed:", (err as Error).message);
    return { response: jsonError(502, `Falha de rede ao gerar imagem: ${(err as Error).message}`), provider: "google" };
  }

  if (!res.ok) {
    const errText = await res.clone().text().catch(() => "");
    console.error(`Gemini image (${model}) returned ${res.status}: ${errText.slice(0, 500)}`);
    // Normaliza a mensagem para os chamadores que leem { error }
    return { response: jsonError(res.status, extractProviderErrorMessage(errText) || `Erro ${res.status} ao gerar imagem`), provider: "google" };
  }

  const data = await res.json();
  const parts: any[] = data?.candidates?.[0]?.content?.parts || [];
  const images = parts
    .map((p) => p?.inlineData || p?.inline_data)
    .filter((d) => d?.data)
    .map((d) => ({ type: "image_url", image_url: { url: `data:${d.mimeType || d.mime_type || "image/png"};base64,${d.data}` } }));
  const text = parts.filter((p) => typeof p?.text === "string").map((p) => p.text).join("\n");

  if (usageContext) {
    logAiUsage("google", model, usageContext.promptType, usageContext.userId, approxTokens(options.messages), 0);
  }

  const adapted = {
    choices: [{ message: { role: "assistant", content: text, images } }],
    usage: data?.usageMetadata
      ? { prompt_tokens: data.usageMetadata.promptTokenCount ?? 0, completion_tokens: data.usageMetadata.candidatesTokenCount ?? 0 }
      : undefined,
  };
  return {
    response: new Response(JSON.stringify(adapted), { status: 200, headers: { "Content-Type": "application/json" } }),
    provider: "google",
  };
}
