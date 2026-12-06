// Pesquisa educacional, lado do ALUNO: ver o termo dos projetos da turma, aceitar, recusar e revogar.
// O aluno se identifica com o PIN da sala e o próprio e-mail (a mesma credencial das salas do módulo). Nesta versão a
// credencial aceita é a do Paciente Virtual (cvp_id + pin); os demais módulos entram quando forem ligados ao projeto.
// Ações:
//  pendentes   projetos ativos da turma que incluem este módulo, com o termo vigente e a decisão atual do aluno
//  decidir     aceita ou recusa a versão vigente do termo de um projeto
//  revogar     retira o aceite (vale para as análises futuras)
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { adminClient } from "../_shared/auth-guard.ts";
import { decisaoDoAluno, normEmail, projetoColetando, termoVigente } from "../_shared/research-project.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// deno-lint-ignore no-explicit-any
type Db = any;

/** Confere PIN e e-mail e devolve a turma do aluno e o módulo da credencial; ou null. */
async function identificar(db: Db, b: any): Promise<{ classId: string; email: string; modulo: string } | null> {
  const email = normEmail(b.email);
  if (!email || typeof b.pin !== "string" || b.pin.trim().length < 4) return null;
  if (typeof b.cvp_id !== "string" || !UUID.test(b.cvp_id)) return null;
  const { data: cvp } = await db.from("class_virtual_patients").select("id, class_id, access_code").eq("id", b.cvp_id).maybeSingle();
  if (!cvp || String(cvp.access_code || "").trim().toLowerCase() !== b.pin.trim().toLowerCase()) return null;
  const { data: turma } = await db.from("class_students").select("student_email").eq("class_id", cvp.class_id);
  if (!(turma || []).some((s: any) => normEmail(s.student_email) === email)) return null;
  return { classId: cvp.class_id, email, modulo: "vp" };
}

async function projetosDoAluno(db: Db, classId: string, modulo: string) {
  const { data: vincs } = await db.from("research_project_classes").select("project_id, modules").eq("class_id", classId);
  const ids = (vincs || []).filter((v: any) => (v.modules || []).includes(modulo)).map((v: any) => v.project_id);
  if (!ids.length) return [];
  const { data: projs } = await db.from("research_projects").select("id, title, description, status, cep_number, cep_approved_at").in("id", ids);
  return (projs || []).filter(projetoColetando);
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const b = await req.json().catch(() => ({}));
    const action = String(b.action || "");
    if (!["pendentes", "decidir", "revogar"].includes(action)) return json({ error: "Ação inválida" }, 400);
    const db = adminClient();
    const eu = await identificar(db, b);
    if (!eu) return json({ ok: false, motivo: "acesso" });

    if (action === "pendentes") {
      const projs = await projetosDoAluno(db, eu.classId, eu.modulo);
      const out = [];
      for (const p of projs) {
        const d = await decisaoDoAluno(db, p.id, eu.email);
        if (!d.termo) continue; // projeto sem termo publicado não pergunta nada
        out.push({
          project_id: p.id, title: p.title, description: p.description, cep_number: p.cep_number,
          termo: { id: d.termo.id, version: d.termo.version, body: d.termo.body }, decisao: d.decisao,
        });
      }
      return json({ ok: true, projetos: out });
    }

    const projectId = typeof b.project_id === "string" && UUID.test(b.project_id) ? b.project_id : null;
    if (!projectId) return json({ error: "project_id inválido" }, 400);
    const projs = await projetosDoAluno(db, eu.classId, eu.modulo);
    if (!projs.some((p: any) => p.id === projectId)) return json({ ok: false, motivo: "projeto" });
    const termo = await termoVigente(db, projectId);
    if (!termo) return json({ ok: false, motivo: "termo" });
    const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim().slice(0, 64) || null;

    if (action === "decidir") {
      const decisao = b.decisao === "aceito" ? "aceito" : b.decisao === "recusado" ? "recusado" : null;
      if (!decisao) return json({ error: "Decisão inválida" }, 400);
      // O aluno precisa estar respondendo à versão vigente: se o termo mudou enquanto ele lia, refaz a leitura.
      if (b.term_id !== termo.id) return json({ ok: false, motivo: "termo_mudou" });
      const { error } = await db.from("research_consents").upsert(
        { project_id: projectId, term_id: termo.id, student_email: eu.email, decision: decisao, decided_at: new Date().toISOString(), decided_ip: ip, revoked_at: null },
        { onConflict: "project_id,term_id,student_email" },
      );
      if (error) return json({ error: error.message }, 500);
      await db.from("research_consent_events").insert({ project_id: projectId, term_id: termo.id, student_email: eu.email, event: decisao, ip });
      return json({ ok: true, decisao });
    }

    // revogar
    const atual = await decisaoDoAluno(db, projectId, eu.email);
    if (atual.decisao !== "aceito") return json({ ok: false, motivo: "sem_aceite" });
    const { error } = await db.from("research_consents").update({ revoked_at: new Date().toISOString() })
      .eq("project_id", projectId).eq("term_id", termo.id).eq("student_email", eu.email);
    if (error) return json({ error: error.message }, 500);
    await db.from("research_consent_events").insert({ project_id: projectId, term_id: termo.id, student_email: eu.email, event: "revogado", ip });
    return json({ ok: true, decisao: "revogado" });
  } catch (e) {
    console.error("pesquisa-aluno error:", e);
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido" }, 500);
  }
});
