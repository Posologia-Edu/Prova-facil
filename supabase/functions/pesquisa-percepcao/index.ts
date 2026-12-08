// Percepção do aluno sobre o feedback da anamnese realística (estudo E6, lote 5c). Público: o aluno entra com PIN da sala + e-mail.
// Só quem foi aluno-profissional em uma rodada com feedback sorteado, e aceitou o termo vigente, é convidado. O aluno nunca
// vê qual IA escreveu. Ações: estado | responder.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { adminClient } from "../_shared/auth-guard.ts";
import { identificarAluno } from "../_shared/pesquisa-credencial.ts";
import { decisaoDoAluno, projetoColetando } from "../_shared/research-project.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const PERGUNTAS = [
  { id: "descreveu", texto: "O feedback descreveu bem o que aconteceu no meu atendimento." },
  { id: "util", texto: "O feedback apontou o que eu posso melhorar de forma concreta e útil." },
  { id: "justo", texto: "O feedback me pareceu justo." },
  { id: "motivou", texto: "O tom do feedback me motivou a continuar praticando." },
  { id: "mudaria", texto: "Vou mudar algo na minha próxima consulta por causa dele." },
];

// deno-lint-ignore no-explicit-any
type Db = any;

/** Projeto coletando com experimento de feedback e a rodada sorteada em que o aluno foi o profissional. */
async function situacao(db: Db, eu: { classId: string; email: string; salaId: string }) {
  const { data: vincs } = await db.from("research_project_classes").select("project_id, modules").eq("class_id", eu.classId);
  const projIds = (vincs || []).filter((v: any) => (v.modules || []).includes("anamnese")).map((v: any) => v.project_id);
  if (!projIds.length) return null;
  const { data: projs } = await db.from("research_projects").select("id, status, cep_number, cep_approved_at").in("id", projIds);
  for (const p of (projs || []).filter(projetoColetando)) {
    const { data: exp } = await db.from("research_experiments").select("id").eq("project_id", p.id).eq("module", "anamnese").eq("kind", "feedback").maybeSingle();
    if (!exp) continue;
    const d = await decisaoDoAluno(db, p.id, eu.email);
    if (d.decisao !== "aceito") continue;

    const { data: partes } = await db.from("simulation_participants").select("id, student_email").eq("room_id", eu.salaId);
    const meu = (partes || []).find((x: any) => String(x.student_email || "").trim().toLowerCase() === eu.email);
    if (!meu) continue;
    const { data: atrib } = await db.from("simulation_round_assignments").select("round_id").eq("participant_id", meu.id).eq("assigned_role", "professional");
    const rodadas = (atrib || []).map((a: any) => a.round_id);
    if (!rodadas.length) continue;
    const { data: sorts } = await db.from("research_sorteios").select("id, ref_id, created_at")
      .eq("experiment_id", exp.id).eq("ref_table", "simulation_rounds").in("ref_id", rodadas).order("created_at", { ascending: false });
    if (!sorts?.length) continue;
    // Só vale se a IA escreveu algum feedback para a rodada (houve texto bruto registrado).
    const { data: saidas } = await db.from("ai_outputs").select("ref_id").eq("module", "anamnese_feedback").in("ref_id", sorts.map((s: any) => s.ref_id)).limit(1);
    if (!saidas?.length) continue;
    return { projectId: p.id, sorteioId: sorts[0].id as string };
  }
  return null;
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const b = await req.json().catch(() => ({}));
    const action = String(b.action || "");
    if (!["estado", "responder"].includes(action)) return json({ error: "Ação inválida" }, 400);
    const db = adminClient();
    const eu = await identificarAluno(db, { modulo: "anamnese", pin: b.pin, email: b.email });
    if (!eu) return json({ ok: false, motivo: "acesso" });

    const sit = await situacao(db, eu);
    if (!sit) return json({ ok: true, convite: false });
    const { data: ja } = await db.from("research_percepcao_feedback").select("id").eq("project_id", sit.projectId).eq("student_email", eu.email).maybeSingle();

    if (action === "estado") return json({ ok: true, convite: true, ja_respondido: !!ja, perguntas: PERGUNTAS });

    if (ja) return json({ ok: true, ja_respondido: true });
    const nota = (v: unknown) => { const n = Number(v); return Number.isInteger(n) && n >= 1 && n <= 5 ? n : null; };
    const a = (b.answers && typeof b.answers === "object" ? b.answers : {}) as Record<string, unknown>;
    const vals = PERGUNTAS.map((p) => nota(a[p.id]));
    if (vals.some((v) => v === null)) return json({ error: "Responda todas as afirmações." }, 400);
    const linha: Record<string, unknown> = { project_id: sit.projectId, sorteio_id: sit.sorteioId, student_email: eu.email };
    PERGUNTAS.forEach((p, i) => { linha[p.id] = vals[i]; });
    linha.comentario = typeof b.comentario === "string" ? b.comentario.trim().slice(0, 2000) || null : null;
    const { error } = await db.from("research_percepcao_feedback").insert(linha);
    if (error) return json(error.code === "23505" ? { ok: true, ja_respondido: true } : { error: error.message }, error.code === "23505" ? 200 : 500);
    return json({ ok: true });
  } catch (e) {
    console.error("pesquisa-percepcao error:", e);
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido" }, 500);
  }
});
