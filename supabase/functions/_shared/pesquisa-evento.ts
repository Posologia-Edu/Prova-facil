// Log de eventos pedagógicos para os projetos de pesquisa. Nunca derruba a função que chama.
// Grava só se o aluno é elegível naquele momento: projeto coletando, turma e módulo no projeto, termo aceito
// (e, em atividade de grupo, todos os integrantes aceitaram). Nunca grava texto digitado.
import { elegivelNoProjeto, normEmail } from "./research-project.ts";
import { turmaDaSala } from "./pesquisa-credencial.ts";

// deno-lint-ignore no-explicit-any
type Db = any;

export interface EventoPesquisa {
  modulo: string;                 // vp, anamnese, soap, recon, doc, juri
  classId?: string | null;        // se já conhecida (VP)
  salaId?: string | null;         // sala do módulo, para descobrir a turma (cadeia e Júri)
  email: string;
  grupoEmails?: string[];         // atividade de grupo: todos precisam ter aceitado
  evento: string;
  refType?: string;
  refId?: string;
  tamanho?: number;               // caracteres, nunca o conteúdo
  meta?: Record<string, unknown>;
}

export async function registrarEvento(db: Db, e: EventoPesquisa): Promise<void> {
  try {
    const email = normEmail(e.email);
    if (!email) return;
    const classId = e.classId || (e.salaId ? await turmaDaSala(db, e.modulo, e.salaId, email) : null);
    if (!classId) return;
    const { data: vincs } = await db.from("research_project_classes").select("project_id, modules").eq("class_id", classId);
    const projetos = (vincs || []).filter((v: any) => (v.modules || []).includes(e.modulo)).map((v: any) => v.project_id);
    if (!projetos.length) return;
    const agora = new Date();
    for (const projectId of projetos) {
      const ok = await elegivelNoProjeto(db, {
        projectId, classId, modulo: e.modulo, email, atividadeEm: agora.toISOString(), grupoEmails: e.grupoEmails,
      });
      if (!ok.ok) continue;
      const { data: ult } = await db.from("research_events").select("at").eq("project_id", projectId).eq("student_email", email)
        .eq("module", e.modulo).order("at", { ascending: false }).limit(1).maybeSingle();
      const gap = ult ? Math.max(0, agora.getTime() - new Date(ult.at).getTime()) : null;
      await db.from("research_events").insert({
        project_id: projectId, module: e.modulo, student_email: email, ref_type: e.refType ?? null, ref_id: e.refId ?? null,
        event: e.evento, size: e.tamanho ?? null, gap_ms: gap, meta: e.meta ?? null,
      });
    }
  } catch (err) {
    console.warn("research_events:", (err as Error).message);
  }
}
