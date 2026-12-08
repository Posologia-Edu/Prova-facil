// Experimento de correção na cadeia (SOAP, Reconciliação, Documentação): acha a turma da sala, o experimento e o sorteio.
// A unidade sorteada é a resposta (individual ou da dupla). O sorteio vale para a turma toda.
import { experimentoDaAtividade, sorteioExistente, sortearItem, type Experimento, type Sorteio } from "./experimento-correcao.ts";

// deno-lint-ignore no-explicit-any
type Db = any;

export type ModuloCadeia = "soap" | "recon" | "doc";

export const CADEIA: Record<ModuloCadeia, {
  refTable: string; salaTable: string; vinculo: string; avTable: string; aiModule: string; fn: string; temAiScore: boolean;
}> = {
  soap: { refTable: "soap_responses", salaTable: "soap_rooms", vinculo: "simulation_soap", avTable: "soap_v2_avaliacoes", aiModule: "soap_v2", fn: "grade-soap-v2", temAiScore: true },
  recon: { refTable: "reconciliation_responses", salaTable: "reconciliation_rooms", vinculo: "simulation_reconciliation", avTable: "reconciliation_v2_avaliacoes", aiModule: "recon_v2", fn: "grade-recon-v2", temAiScore: true },
  doc: { refTable: "documentation_v2_respostas", salaTable: "documentation_rooms", vinculo: "simulation_documentation", avTable: "documentation_v2_avaliacoes", aiModule: "doc_v2", fn: "grade-doc-v2", temAiScore: false },
};

export interface SituacaoCadeia { exp: Experimento; sort: Sorteio; corr: any }

/**
 * Situação da resposta no experimento, ou null se ela está fora (sem projeto, sem turma, anterior ao parecer ou já confirmada
 * antes do experimento). Com `criar`, sorteia o braço e abre o registro da correção na primeira vez.
 */
export async function situacaoCadeia(
  db: Db, modulo: ModuloCadeia, resp: { id: string; room_id: string; submitted_at: string | null }, userId: string, criar: boolean,
): Promise<SituacaoCadeia | null> {
  const cfg = CADEIA[modulo];
  const { data: links } = await db.from("class_activity_links").select("class_id").eq("activity_type", cfg.vinculo).eq("activity_id", resp.room_id);
  const classId: string | null = links?.[0]?.class_id || null;
  if (!classId) return null;
  const exp = await experimentoDaAtividade(db, { classId, modulo, kind: "correcao", atividadeEm: resp.submitted_at || new Date().toISOString() });
  if (!exp) return null;

  let sort = await sorteioExistente(db, exp, cfg.refTable, resp.id);
  if (!sort) {
    if (!criar) return null;
    // Já confirmada fora do experimento (antes de o projeto valer): fica no fluxo antigo.
    const { data: av } = await db.from(cfg.avTable).select("confirmada").eq("response_id", resp.id).maybeSingle();
    if (av?.confirmada) return null;
    sort = await sortearItem(db, exp, { refTable: cfg.refTable, refId: resp.id, classId, stratum: `${userId}:${classId}` });
  }
  let { data: corr } = await db.from("research_correcoes").select("*").eq("sorteio_id", sort.id).eq("role", "principal").maybeSingle();
  if (!corr && criar) {
    const { data: nova } = await db.from("research_correcoes")
      .insert({ sorteio_id: sort.id, role: "principal", grader_user_id: userId, opened_at: new Date().toISOString() }).select("*").maybeSingle();
    corr = nova || (await db.from("research_correcoes").select("*").eq("sorteio_id", sort.id).eq("role", "principal").maybeSingle()).data;
  } else if (corr && !corr.opened_at && criar) {
    await db.from("research_correcoes").update({ opened_at: new Date().toISOString() }).eq("id", corr.id);
  }
  return corr ? { exp, sort, corr } : null;
}
