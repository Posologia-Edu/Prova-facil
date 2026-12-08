import { createClient } from "https://esm.sh/@supabase/supabase-js@2.119.0";

// Registro da IA para pesquisa (tabela ai_outputs, só inclusão). Nunca derruba a correção:
// se a tabela ainda não existe ou o gravador falha, apenas avisa no log.

/** Metadados devolvidos por callAiWithFallback. */
export interface AiMeta {
  provider?: string;
  model?: string;
  fallbackReason?: string;
}

export interface AiOutputEntry {
  module: string;
  functionName: string;
  refTable?: string | null;
  refId?: string | null;
  actorUserId?: string | null;
  meta?: AiMeta;
  /** Instrução de sistema enviada; só o hash é guardado. */
  systemPrompt?: string;
  /** Texto de entrada enviado; só o hash é guardado (contém texto do aluno). */
  input?: string;
  rubricVersion?: string | null;
  /** Critérios exatos usados na correção (id, texto, peso): permite refazer a nota com a rubrica de então. */
  rubric?: unknown;
  /** Tempo da chamada à IA, em ms. */
  latencyMs?: number;
  /** Resposta do modelo, já em JSON. */
  output?: unknown;
}

async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function logAiOutput(e: AiOutputEntry): Promise<boolean> {
  try {
    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { error } = await db.from("ai_outputs").insert({
      module: e.module,
      function_name: e.functionName,
      ref_table: e.refTable ?? null,
      ref_id: e.refId ?? null,
      actor_user_id: e.actorUserId ?? null,
      provider: e.meta?.provider ?? null,
      model: e.meta?.model ?? null,
      fallback_reason: e.meta?.fallbackReason ?? null,
      prompt_sha256: e.systemPrompt ? await sha256(e.systemPrompt) : null,
      input_sha256: e.input ? await sha256(e.input) : null,
      rubric_version: e.rubricVersion ?? null,
      output: e.output ?? null,
      rubric: e.rubric ?? null,
      latency_ms: e.latencyMs ?? null,
    });
    if (error) { console.warn("ai_outputs:", error.message); return false; }
    return true;
  } catch (err) {
    console.warn("ai_outputs falhou:", (err as Error).message);
    return false;
  }
}
