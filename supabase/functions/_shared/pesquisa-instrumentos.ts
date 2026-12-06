// Instrumentos pré/pós dos projetos de pesquisa: modelos, validação das respostas, escore e detecção de atividade concluída.

// deno-lint-ignore no-explicit-any
type Db = any;

export interface Item { id: string; text: string; reverse?: boolean }
export interface Instrumento {
  id: string; key: string; title: string; instructions: string | null; items: Item[];
  scale_min: number; scale_max: number; scale_labels: Record<string, string> | null;
  module: string; moments: string[]; source: string | null; validated: boolean;
}

const SUS_ITENS = [
  "Eu acho que gostaria de usar esse sistema frequentemente.",
  "Eu achei esse sistema desnecessariamente complexo.",
  "Eu achei esse sistema fácil de usar.",
  "Eu achei que precisaria de ajuda de uma pessoa técnica para ser capaz de usar esse sistema.",
  "Eu achei que as várias funções desse sistema foram bem integradas.",
  "Eu acho que o sistema apresenta muita inconsistência.",
  "Eu imagino que a maioria das pessoas pode aprender a usar esse sistema rapidamente.",
  "Eu achei esse sistema muito pesado para usar.",
  "Eu me senti muito seguro usando o sistema.",
  "Eu precisei aprender muitas coisas antes que pudesse utilizar esse sistema.",
];

/** Biblioteca de modelos. Só a SUS vem com itens, copiados da Tabela 1 do artigo de adaptação; a NLN é um modelo vazio. */
export const MODELOS = [
  {
    key: "sus_pt_br",
    title: "Escala de Usabilidade de Sistema (SUS), versão brasileira",
    instructions: "Pense no sistema que você acabou de usar e diga o quanto concorda com cada afirmação.",
    items: SUS_ITENS.map((text, i) => ({ id: `i${i + 1}`, text, reverse: (i + 1) % 2 === 0 })),
    scale_min: 1, scale_max: 5,
    scale_labels: { "1": "Discordo totalmente", "5": "Concordo totalmente" },
    source: "Lourenço DF, Carmona EV, Lopes MHBM. Translation and Cross-Cultural Adaptation of the System Usability Scale to Brazilian Portuguese. Aquichan. 2022;22(2):e2228. doi:10.5294/aqui.2022.22.2.8",
    validated: true,
    nota: "Itens copiados da Tabela 1 do artigo (versão pré-final usada no teste de usabilidade; sem sugestão de mudança). O artigo não traz as âncoras de resposta em português: \"Discordo totalmente\" e \"Concordo totalmente\" são tradução das âncoras do original (1 e 5). Escore 0 a 100 pela regra da SUS. Validada com 100 estudantes (alfa 0,76). O artigo cita autorização do autor da SUS para a tradução; confirme as condições de uso.",
  },
  {
    key: "nln_satisfacao_autoconfianca",
    title: "Escala de Satisfação de Estudantes e Autoconfiança na Aprendizagem (NLN)",
    instructions: "",
    items: [] as Item[],
    scale_min: 1, scale_max: 5,
    scale_labels: { "1": "Discordo totalmente", "5": "Concordo totalmente" },
    source: "Almeida RGS, et al. Validation to Portuguese of the Scale of Student Satisfaction and Self-Confidence in Learning. Rev Latino-Am Enfermagem. 2015;23(6):1007-13. doi:10.1590/0104-1169.0472.2643",
    validated: true,
    nota: "Modelo vazio: cole os itens depois de obter a autorização da NLN para a escala. A validação em português foi feita com 103 enfermeiros (13 itens, dois fatores: satisfação e autoconfiança); o artigo aponta que o item 9 carregou melhor no fator satisfação.",
  },
  {
    key: "personalizada",
    title: "Escala personalizada",
    instructions: "",
    items: [] as Item[],
    scale_min: 1, scale_max: 5,
    scale_labels: { "1": "Discordo totalmente", "5": "Concordo totalmente" },
    source: "",
    validated: false,
    nota: "Instrumento do próprio projeto, sem validação. Descreva a origem dos itens em Métodos.",
  },
];

/** Valida as respostas contra o instrumento: todos os itens respondidos, inteiros dentro da escala. */
export function validarRespostas(inst: Instrumento, resp: unknown): { ok: true; answers: Record<string, number> } | { ok: false; erro: string } {
  if (!resp || typeof resp !== "object" || Array.isArray(resp)) return { ok: false, erro: "Respostas inválidas" };
  const out: Record<string, number> = {};
  for (const it of inst.items) {
    const v = Number((resp as Record<string, unknown>)[it.id]);
    if (!Number.isInteger(v) || v < inst.scale_min || v > inst.scale_max) return { ok: false, erro: "Responda todas as afirmações" };
    out[it.id] = v;
  }
  return { ok: true, answers: out };
}

/** Escore: SUS (0 a 100, regra própria) ou média dos itens com os invertidos refletidos. */
export function calcularEscore(inst: Instrumento, a: Record<string, number>): number | null {
  if (!inst.items.length) return null;
  if (inst.key === "sus_pt_br" && inst.items.length === 10 && inst.scale_min === 1 && inst.scale_max === 5) {
    let soma = 0;
    inst.items.forEach((it, i) => { soma += (i + 1) % 2 === 1 ? a[it.id] - 1 : 5 - a[it.id]; });
    return Math.round(soma * 2.5 * 100) / 100;
  }
  const vals = inst.items.map((it) => (it.reverse ? inst.scale_min + inst.scale_max - a[it.id] : a[it.id]));
  return Math.round((vals.reduce((s, v) => s + v, 0) / vals.length) * 1000) / 1000;
}

const norm = (e: unknown) => (typeof e === "string" ? e.trim().toLowerCase() : "");

/** O aluno concluiu a atividade do módulo? Decide quando o instrumento "pós" aparece. */
export async function atividadeConcluida(db: Db, modulo: string, salaId: string, email: string): Promise<boolean> {
  try {
    if (modulo === "vp") {
      const { data } = await db.from("virtual_patient_sessions").select("id").eq("class_virtual_patient_id", salaId).eq("student_email", email).eq("status", "completed").limit(1);
      return !!data?.length;
    }
    if (modulo === "juri") {
      const { data: gs } = await db.from("mock_trial_groups").select("id").eq("mock_trial_id", salaId);
      const ids = (gs || []).map((g: any) => g.id);
      if (!ids.length) return false;
      const { data } = await db.from("mock_trial_responses").select("id").in("group_id", ids).ilike("student_email", email).limit(1);
      return !!data?.length;
    }
    const PART: Record<string, string> = { anamnese: "simulation_participants", soap: "soap_participants", recon: "reconciliation_participants", doc: "documentation_participants" };
    const { data: partes } = await db.from(PART[modulo]).select("id, student_email, pair_index").eq("room_id", salaId);
    const eu = (partes || []).find((p: any) => norm(p.student_email) === email);
    if (!eu) return false;
    if (modulo === "anamnese") {
      const { data } = await db.from("simulation_responses").select("id").eq("participant_id", eu.id).not("submitted_at", "is", null).limit(1);
      return !!data?.length;
    }
    if (modulo === "soap") {
      const { data } = await db.from("soap_responses").select("id").eq("participant_id", eu.id).is("target_participant_id", null).not("submitted_at", "is", null).limit(1);
      return !!data?.length;
    }
    const tabela = modulo === "recon" ? "reconciliation_responses" : "documentation_v2_respostas";
    if (!(eu.pair_index >= 0)) return false;
    const { data } = await db.from(tabela).select("id").eq("room_id", salaId).eq("pair_index", eu.pair_index).not("submitted_at", "is", null).limit(1);
    return !!data?.length;
  } catch {
    return false;
  }
}
