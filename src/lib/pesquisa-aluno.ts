import { supabase } from "@/integrations/supabase/client";

export interface InstrumentoDevido {
  instrument_id: string;
  moment: "pre" | "pos";
  title: string;
  instructions: string | null;
  items: { id: string; text: string }[];
  scale_min: number;
  scale_max: number;
  scale_labels: Record<string, string> | null;
}

export interface ProjetoConsent {
  instrumentos: InstrumentoDevido[];
  project_id: string;
  title: string;
  description: string | null;
  cep_number: string | null;
  termo: { id: string; version: number; body: string };
  decisao: "aceito" | "recusado" | "pendente" | "revogado";
}

/**
 * Chamada à função pesquisa-aluno (termo de consentimento por projeto de pesquisa).
 * Usa a mesma credencial da sala do Paciente Virtual: PIN + e-mail guardados na sessão do navegador.
 * Devolve o corpo da função (pode ter ok:false e um motivo); lança erro se a sessão do navegador expirou ou a função falhar.
 */
export async function pesquisaAluno(cvpId: string, body: Record<string, unknown>): Promise<any> {
  let email = "";
  let pin = "";
  try {
    email = (sessionStorage.getItem("vp_email") || "").trim().toLowerCase();
    pin = (sessionStorage.getItem("vp_pin") || "").trim();
  } catch { /* sem armazenamento */ }
  if (!email || !pin) throw new Error("sessao_expirada");
  const { data, error } = await supabase.functions.invoke("pesquisa-aluno", { body: { cvp_id: cvpId, pin, email, ...body } });
  if (error) throw new Error(error.message || "erro");
  if (data?.error) throw new Error(data.error);
  return data;
}

/** Credencial de um módulo (PIN da sala + e-mail). No Paciente Virtual também vai o id da sala (cvpId). */
// Na prova não há PIN de sala: a credencial é a sessão da prova do aluno (sessionId) e o e-mail dela.
export interface CredencialPesquisa { modulo: "vp" | "anamnese" | "soap" | "recon" | "doc" | "juri" | "prova" | "vinheta"; pin: string; email: string; cvpId?: string; sessionId?: string }

/** Mesma chamada, com a credencial de qualquer módulo. */
export async function pesquisaAlunoCred(cred: CredencialPesquisa, body: Record<string, unknown>): Promise<any> {
  const { data, error } = await supabase.functions.invoke("pesquisa-aluno", {
    body: { modulo: cred.modulo, pin: cred.pin, email: cred.email, cvp_id: cred.cvpId, session_id: cred.sessionId, ...body },
  });
  if (error) throw new Error(error.message || "erro");
  if (data?.error) throw new Error(data.error);
  return data;
}

export type ChamarPesquisa = (body: Record<string, unknown>) => Promise<any>;
