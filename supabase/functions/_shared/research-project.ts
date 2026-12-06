// Regras de elegibilidade por PROJETO de pesquisa (lote 1.2). Convivem com research-access.ts, que continua valendo
// só para o painel antigo do Paciente Virtual (consentimentos anteriores não migram para projetos).

// deno-lint-ignore no-explicit-any
type Db = any;

export const normEmail = (e: unknown) => (typeof e === "string" ? e.trim().toLowerCase() : "");

export interface TermoVigente { id: string; version: number; body: string }

/** Último termo publicado do projeto, ou null se ainda não há. */
export async function termoVigente(db: Db, projectId: string): Promise<TermoVigente | null> {
  const { data } = await db.from("research_terms").select("id, version, body")
    .eq("project_id", projectId).not("published_at", "is", null).order("version", { ascending: false }).limit(1).maybeSingle();
  return data || null;
}

/** O projeto está coletando? Só 'ativo', com parecer e data de aprovação já alcançada. */
export function projetoColetando(p: { status?: string; cep_number?: string | null; cep_approved_at?: string | null } | null): boolean {
  if (!p || p.status !== "ativo" || !p.cep_number || !p.cep_approved_at) return false;
  return new Date(p.cep_approved_at + "T00:00:00") <= new Date();
}

export type Decisao = "aceito" | "recusado" | "pendente" | "revogado";

/** Decisão do aluno sobre a versão vigente do termo. */
export async function decisaoDoAluno(db: Db, projectId: string, email: string): Promise<{ decisao: Decisao; termo: TermoVigente | null }> {
  const termo = await termoVigente(db, projectId);
  if (!termo) return { decisao: "pendente", termo: null };
  const { data } = await db.from("research_consents").select("decision, revoked_at")
    .eq("project_id", projectId).eq("term_id", termo.id).eq("student_email", normEmail(email)).maybeSingle();
  if (!data) return { decisao: "pendente", termo };
  if (data.revoked_at) return { decisao: "revogado", termo };
  return { decisao: data.decision as Decisao, termo };
}

export type Elegibilidade = { ok: true } | { ok: false; motivo: string };

/**
 * Uma atividade do aluno pode entrar na análise do projeto?
 *  - projeto coletando e turma vinculada com o módulo incluído;
 *  - atividade feita a partir da data do parecer (atividadeEm);
 *  - o aluno aceitou a versão vigente e não revogou;
 *  - em atividade de grupo (grupoEmails), TODOS os integrantes aceitaram (a conversa contém as falas de todos).
 */
export async function elegivelNoProjeto(db: Db, a: {
  projectId: string; classId: string; modulo: string; email: string; atividadeEm: string; grupoEmails?: string[];
}): Promise<Elegibilidade> {
  const { data: p } = await db.from("research_projects").select("id, status, cep_number, cep_approved_at").eq("id", a.projectId).maybeSingle();
  if (!projetoColetando(p)) return { ok: false, motivo: "projeto não está coletando" };
  const { data: vinc } = await db.from("research_project_classes").select("modules").eq("project_id", a.projectId).eq("class_id", a.classId).maybeSingle();
  if (!vinc || !(vinc.modules || []).includes(a.modulo)) return { ok: false, motivo: "turma ou módulo fora do projeto" };
  if (new Date(a.atividadeEm) < new Date(p.cep_approved_at + "T00:00:00")) return { ok: false, motivo: "atividade anterior à aprovação do CEP" };

  const eu = await decisaoDoAluno(db, a.projectId, a.email);
  if (eu.decisao !== "aceito") return { ok: false, motivo: eu.decisao === "pendente" ? "aluno ainda não respondeu" : eu.decisao === "revogado" ? "aluno revogou" : "aluno recusou" };

  for (const outro of (a.grupoEmails || []).map(normEmail).filter((e) => e && e !== normEmail(a.email))) {
    const d = await decisaoDoAluno(db, a.projectId, outro);
    if (d.decisao !== "aceito") return { ok: false, motivo: d.decisao === "pendente" ? "um integrante do grupo ainda não respondeu" : "um integrante do grupo recusou ou revogou" };
  }
  return { ok: true };
}
