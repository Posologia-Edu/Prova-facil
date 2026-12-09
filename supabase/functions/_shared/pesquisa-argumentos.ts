// Unidades de texto do Júri para codificação e exportação (estudo E6): cada resposta longa de cada campo de formulário é uma unidade.
// O id da unidade é um uuid derivado (resposta + campo), estável entre execuções, e é guardado em research_codings.message_id.

// deno-lint-ignore no-explicit-any
type Db = any;

export interface UnidadeArgumento {
  unidade_id: string; response_id: string; session_id: string; group_id: string; papel: string;
  formulario: string; campo: string; texto: string; enviada_em: string;
}

const MIN_CARACTERES = 30; // respostas curtas (nome, "sim", número) não são argumentos
const CAMPOS_IGNORADOS = new Set(["__group_members__"]);

async function uuidDerivado(chave: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(chave));
  const h = Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

const comoTexto = (v: unknown): string => {
  if (typeof v === "string") return v.trim();
  if (Array.isArray(v)) return v.filter((x) => typeof x === "string").join("; ").trim();
  return "";
};

/** Unidades de texto de uma sessão do Júri (sem filtrar elegibilidade: quem chama confere com podeSegundoJuiz ou incluiAtividade). */
export async function unidadesDaSessao(db: Db, sessionId: string): Promise<UnidadeArgumento[]> {
  const { data: ses } = await db.from("mock_trial_sessions").select("id, case_id").eq("id", sessionId).maybeSingle();
  if (!ses) return [];
  const { data: caso } = await db.from("mock_trial_cases").select("mock_trial_id").eq("id", ses.case_id).maybeSingle();
  const { data: ass } = await db.from("mock_trial_assignments").select("group_id, role").eq("case_id", ses.case_id);
  const papelDoGrupo = new Map<string, string>((ass || []).map((a: any) => [a.group_id, a.role]));
  const { data: forms } = caso ? await db.from("mock_trial_forms").select("id, title, fields_json").eq("mock_trial_id", caso.mock_trial_id) : { data: [] };
  const formPorId = new Map<string, any>((forms || []).map((f: any) => [f.id, f]));
  const { data: resps } = await db.from("mock_trial_responses").select("id, form_id, group_id, response_json, created_at").eq("session_id", sessionId).order("created_at").limit(2000);

  const out: UnidadeArgumento[] = [];
  for (const r of resps || []) {
    const form = formPorId.get(r.form_id);
    const campos: any[] = Array.isArray(form?.fields_json) ? form.fields_json : [];
    const rotulo = new Map<string, string>(campos.filter((c) => c?.id).map((c) => [c.id, String(c.label || c.id)]));
    for (const [campoId, valor] of Object.entries((r.response_json || {}) as Record<string, unknown>)) {
      if (CAMPOS_IGNORADOS.has(campoId)) continue;
      const texto = comoTexto(valor);
      if (texto.length < MIN_CARACTERES) continue;
      out.push({
        unidade_id: await uuidDerivado(`${r.id}:${campoId}`), response_id: r.id, session_id: sessionId, group_id: r.group_id,
        papel: papelDoGrupo.get(r.group_id) || "", formulario: String(form?.title || ""), campo: rotulo.get(campoId) || campoId, texto, enviada_em: r.created_at,
      });
    }
  }
  return out;
}
