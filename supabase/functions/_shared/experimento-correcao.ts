// Experimentos de correção e de feedback: acha o experimento de uma atividade e sorteia o braço de cada item.
// O sorteio vale para a turma toda (para não revelar quem aceitou o termo); só os dados de quem aceitou entram na
// pesquisa, e isso é decidido na exportação, não aqui.
import { projetoColetando } from "./research-project.ts";
import { bracoDaPosicao, naSubamostra } from "./experimento-sorteio.ts";

// deno-lint-ignore no-explicit-any
type Db = any;

export interface Experimento {
  id: string; project_id: string; module: string; kind: "correcao" | "feedback";
  arms: string[]; block_size: number; subsample_pct: number; seed: string;
}

export interface Sorteio { id: string; arm: string; origem: "sorteio" | "subamostra"; seq: number | null; novo: boolean }

/**
 * Experimento que vale para esta atividade: projeto ativo, com parecer, turma vinculada ao módulo,
 * atividade a partir da data de aprovação e experimento configurado para o módulo e o tipo.
 */
export async function experimentoDaAtividade(db: Db, a: { classId: string; modulo: string; kind: "correcao" | "feedback"; atividadeEm: string }): Promise<Experimento | null> {
  const { data: vincs } = await db.from("research_project_classes").select("project_id, modules").eq("class_id", a.classId);
  const projIds = (vincs || []).filter((v: any) => (v.modules || []).includes(a.modulo)).map((v: any) => v.project_id);
  if (!projIds.length) return null;
  const { data: projs } = await db.from("research_projects").select("id, status, cep_number, cep_approved_at").in("id", projIds);
  for (const p of projs || []) {
    if (!projetoColetando(p)) continue;
    if (new Date(a.atividadeEm) < new Date(p.cep_approved_at + "T00:00:00")) continue;
    const { data: exp } = await db.from("research_experiments").select("*").eq("project_id", p.id).eq("module", a.modulo).eq("kind", a.kind).maybeSingle();
    if (exp) return exp as Experimento;
  }
  return null;
}

/** O sorteio já feito para o item, se houver. */
export async function sorteioExistente(db: Db, exp: Experimento, refTable: string, refId: string): Promise<Sorteio | null> {
  const { data } = await db.from("research_sorteios").select("id, arm, origem, seq")
    .eq("experiment_id", exp.id).eq("ref_table", refTable).eq("ref_id", refId).maybeSingle();
  return data ? { ...data, novo: false } : null;
}

/**
 * Sorteia (ou devolve o sorteio já feito) o braço de um item. Idempotente: o mesmo item sempre volta com o mesmo braço.
 * `stratum` separa as sequências (correção: docente + turma; feedback: turma). Tenta de novo se duas chamadas
 * disputarem a mesma posição.
 */
export async function sortearItem(db: Db, exp: Experimento, a: { refTable: string; refId: string; classId: string | null; stratum: string }): Promise<Sorteio> {
  const ja = await sorteioExistente(db, exp, a.refTable, a.refId);
  if (ja) return ja;

  const base = { experiment_id: exp.id, project_id: exp.project_id, module: exp.module, ref_table: a.refTable, ref_id: a.refId, class_id: a.classId, stratum: a.stratum };

  // Subamostra comum: só na correção. Vai sempre para o braço cego e não ocupa posição de bloco.
  if (exp.kind === "correcao" && exp.arms.includes("cego") && await naSubamostra(exp.seed, a.refId, exp.subsample_pct)) {
    const { data, error } = await db.from("research_sorteios").insert({ ...base, seq: null, arm: "cego", origem: "subamostra" }).select("id, arm, origem, seq").single();
    if (!error) return { ...data, novo: true };
    const dup = await sorteioExistente(db, exp, a.refTable, a.refId);
    if (dup) return dup;
    throw new Error(error.message);
  }

  for (let tentativa = 0; tentativa < 8; tentativa++) {
    const { data: ult } = await db.from("research_sorteios").select("seq").eq("experiment_id", exp.id).eq("stratum", a.stratum)
      .not("seq", "is", null).order("seq", { ascending: false }).limit(1).maybeSingle();
    const seq = (ult?.seq || 0) + 1;
    const arm = await bracoDaPosicao(exp.seed, a.stratum, seq, exp.arms, exp.block_size);
    const { data, error } = await db.from("research_sorteios").insert({ ...base, seq, arm, origem: "sorteio" }).select("id, arm, origem, seq").single();
    if (!error) return { ...data, novo: true };
    const dup = await sorteioExistente(db, exp, a.refTable, a.refId);
    if (dup) return dup;
    // conflito de posição com outra chamada: tenta a próxima
  }
  throw new Error("Não foi possível sortear o item. Tente de novo.");
}
