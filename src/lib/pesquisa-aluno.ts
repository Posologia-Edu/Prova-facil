import { supabase } from "@/integrations/supabase/client";

export interface ProjetoConsent {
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
