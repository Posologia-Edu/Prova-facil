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

// ---- Cadeia (SOAP, Reconciliação, Documentação): função pesquisa-correcao-cadeia ------------------------------------------
export type ModuloCadeia = "soap" | "recon" | "doc";

export interface CorrecaoCadeiaEstado {
  experimento: boolean;
  arm?: "cego" | "assistido";
  /** Braço cego: true depois que a pontuação às cegas foi gravada e a sugestão da IA foi mostrada. */
  revelada?: boolean;
  confirmada?: boolean;
  nota_antes_ia?: number | null;
  /** Braço cego: a IA já corrigiu (a sugestão segue oculta). */
  ia_pronta?: boolean;
}

async function chamarCadeia(body: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke("pesquisa-correcao-cadeia", { body });
  if (error) {
    let msg = error.message;
    try { const j = await (error as any).context?.json?.(); if (j?.error) msg = j.error; } catch { /* sem corpo */ }
    throw new Error(msg);
  }
  if (data?.error) throw new Error(data.error);
  return data;
}

export async function abrirCorrecaoCadeia(modulo: ModuloCadeia, responseId: string): Promise<CorrecaoCadeiaEstado> {
  return (await chamarCadeia({ action: "abrir", modulo, response_id: responseId })) as CorrecaoCadeiaEstado;
}

/** Braço cego: grava a pontuação por critério antes de ver a IA e devolve a avaliação com a sugestão da IA revelada. */
export async function gravarCegoCadeia(modulo: ModuloCadeia, responseId: string, respostas: Record<string, unknown>, nota: number, comentario: string) {
  const r = await chamarCadeia({ action: "gravar_cego", modulo, response_id: responseId, respostas, nota, comentario });
  return r as { avaliacao: any; nota_ia: number };
}

/** Registra a nota final na pesquisa (a nota em si a tela já gravou). */
export async function confirmarCadeia(modulo: ModuloCadeia, responseId: string, respostas: Record<string, unknown>, nota: number): Promise<void> {
  await chamarCadeia({ action: "confirmar", modulo, response_id: responseId, respostas, nota });
}
