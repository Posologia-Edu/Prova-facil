// Cliente da função pesquisa-correcao: correção de dissertativas dentro de um experimento (braço cego ou assistido).
// Fora de experimento a função responde experimento:false e a tela segue o fluxo antigo (exam-review.ts).
import { supabase } from "@/integrations/supabase/client";

export interface CorrecaoEstado {
  experimento: boolean;
  /** "cego": o professor grava a nota antes de ver a IA. "assistido": vê a IA desde o início. */
  arm?: "cego" | "assistido";
  /** No braço cego, true depois que a nota às cegas foi gravada e a IA foi mostrada. */
  revelada?: boolean;
  confirmada?: boolean;
  nota_antes_ia?: number | null;
  ai?: { score: number; feedback: string } | null;
}

async function chamar(body: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke("pesquisa-correcao", { body });
  if (error) {
    let msg = error.message;
    try { const j = await (error as any).context?.json?.(); if (j?.error) msg = j.error; } catch { /* sem corpo */ }
    throw new Error(msg);
  }
  if (data?.error) throw new Error(data.error);
  return data;
}

/** Abre a correção de uma resposta e diz se ela está em experimento. Nunca devolve a IA no braço cego antes da hora. */
export async function abrirCorrecao(answerId: string): Promise<CorrecaoEstado> {
  return (await chamar({ action: "abrir", answer_id: answerId })) as CorrecaoEstado;
}

/** Braço cego: grava a nota antes de ver a IA. A IA é revelada na resposta. */
export async function gravarNotaCega(answerId: string, nota: number, feedback: string): Promise<{ score: number; feedback: string } | null> {
  const r = await chamar({ action: "gravar_cego", answer_id: answerId, nota, feedback });
  return r.ai || null;
}

/** Braço assistido, ou ajuste final depois da revelação no braço cego. */
export async function confirmarCorrecao(answerId: string, nota: number, feedback: string): Promise<void> {
  await chamar({ action: "confirmar", answer_id: answerId, nota, feedback });
}
