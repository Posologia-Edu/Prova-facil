// Pesquisa educacional, lado do ALUNO: ver o termo dos projetos da turma, aceitar, recusar e revogar.
// O aluno se identifica com o PIN da sala do módulo e o próprio e-mail (a mesma credencial das salas). O módulo vem no
// pedido: vp (com cvp_id), anamnese, soap, recon, doc ou juri.
// Ações:
//  pendentes   projetos ativos da turma que incluem este módulo, com o termo vigente e a decisão atual do aluno
//  decidir     aceita ou recusa a versão vigente do termo de um projeto
//  revogar     retira o aceite (vale para as análises futuras)
//  instrumento_responder   responde um instrumento pré ou pós (os devidos vêm em "pendentes")
//  vinheta_responder       (só modulo "vinheta": código da turma + e-mail) responde a vinheta ética do estudo E6, antes ou depois
//  perfil_ler / perfil_salvar   covariáveis opcionais (curso, experiência, uso de IA) do aluno em um projeto
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { adminClient } from "../_shared/auth-guard.ts";
import { decisaoDoAluno, projetoColetando, termoVigente } from "../_shared/research-project.ts";
import { identificarAluno } from "../_shared/pesquisa-credencial.ts";
import { atividadeConcluida, calcularEscore, validarRespostas, type Instrumento } from "../_shared/pesquisa-instrumentos.ts";
import { ordemDoAluno } from "../_shared/pesquisa-vinheta.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EXPERIENCIA = ["nenhuma", "estagio", "atua"];
const USO_IA = ["nunca", "raramente", "as_vezes", "frequente"];

// deno-lint-ignore no-explicit-any
type Db = any;

async function projetosDoAluno(db: Db, classId: string, modulo: string, projetoDaVinheta?: string) {
  if (modulo === "vinheta") {
    // O código da turma já escolheu o projeto.
    const { data: p } = await db.from("research_projects").select("id, title, description, status, cep_number, cep_approved_at").eq("id", projetoDaVinheta || "").maybeSingle();
    return p && projetoColetando(p) ? [p] : [];
  }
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
    if (!["pendentes", "decidir", "revogar", "perfil_ler", "perfil_salvar", "instrumento_responder", "vinheta_responder"].includes(action)) return json({ error: "Ação inválida" }, 400);
    const db = adminClient();
    const eu = await identificarAluno(db, b);
    if (!eu) return json({ ok: false, motivo: "acesso" });
    const projetoVinheta = eu.modulo === "vinheta" ? eu.salaId : undefined;

    if (action === "pendentes") {
      const projs = await projetosDoAluno(db, eu.classId, eu.modulo, projetoVinheta);
      const out = [];
      for (const p of projs) {
        const d = await decisaoDoAluno(db, p.id, eu.email);
        if (!d.termo) continue; // projeto sem termo publicado não pergunta nada
        // Vinheta (estudo E6): o "antes" fica aberto; o "depois" só quando o docente libera para a turma. Uma resposta de cada.
        let vinheta: unknown = null;
        if (eu.modulo === "vinheta" && d.decisao === "aceito") {
          // Duas vinhetas equivalentes (A e B), em ordem cruzada por aluno: quem responde A no antes responde B no depois.
          const { data: vgs } = await db.from("research_vignettes").select("*").eq("project_id", p.id);
          const vA = (vgs || []).find((x: any) => x.slot === "A"), vB = (vgs || []).find((x: any) => x.slot === "B");
          if (vA && vB) {
            const { data: feitas } = await db.from("research_vignette_responses").select("moment").eq("project_id", p.id).eq("student_email", eu.email);
            const ja = new Set((feitas || []).map((f: any) => f.moment));
            const { data: vinc } = await db.from("research_project_classes").select("vinheta_pos_aberta, vinheta_pre_prazo, vinheta_pos_prazo").eq("project_id", p.id).eq("class_id", eu.classId).maybeSingle();
            const ordem = await ordemDoAluno(p.id, eu.email);
            const agora = Date.now();
            const vencido = (prazo: string | null | undefined) => !!prazo && new Date(prazo).getTime() < agora;
            let momento: "pre" | "pos" | null = !ja.has("pre") ? "pre" : (!ja.has("pos") && vinc?.vinheta_pos_aberta ? "pos" : null);
            // Prazo vencido: a etapa fecha e o aluno vê o aviso (o docente pode estender a data).
            const prazoVencido = momento === "pre" ? vencido(vinc?.vinheta_pre_prazo) : momento === "pos" ? vencido(vinc?.vinheta_pos_prazo) : false;
            const etapaVencida = prazoVencido ? momento : null;
            if (prazoVencido) momento = null;
            const prazoDe = momento === "pre" ? vinc?.vinheta_pre_prazo : momento === "pos" ? vinc?.vinheta_pos_prazo : null;
            const vg = momento ? (ordem[momento] === "A" ? vA : vB) : null;
            vinheta = {
              vignette_id: vg?.id ?? null, moment: momento, feitas: [...ja], prazo: prazoDe ?? null, prazo_vencido: etapaVencida,
              ...(vg ? { title: vg.title, scenario: vg.scenario, question: vg.question, options: vg.options, justification_prompt: vg.justification_prompt } : {}),
            };
          }
        }
        // Instrumentos devidos: só para quem aceitou. O "pós" só aparece depois de concluir a atividade do módulo.
        const devidos: unknown[] = [];
        if (d.decisao === "aceito" && eu.modulo !== "vinheta") {
          const { data: instrs } = await db.from("research_instruments").select("*").eq("project_id", p.id).eq("module", eu.modulo);
          if (instrs?.length) {
            const { data: feitas } = await db.from("research_instrument_responses").select("instrument_id, moment").eq("project_id", p.id).eq("student_email", eu.email);
            const ja = new Set((feitas || []).map((f: any) => `${f.instrument_id}:${f.moment}`));
            const concluiu = (instrs as any[]).some((i) => (i.moments || []).includes("pos")) ? await atividadeConcluida(db, eu.modulo, eu.salaId, eu.email) : false;
            for (const i of instrs as any[]) {
              for (const m of ["pre", "pos"]) {
                if (!(i.moments || []).includes(m) || ja.has(`${i.id}:${m}`)) continue;
                if (m === "pos" && !concluiu) continue;
                devidos.push({
                  instrument_id: i.id, moment: m, title: i.title, instructions: i.instructions, items: i.items,
                  scale_min: i.scale_min, scale_max: i.scale_max, scale_labels: i.scale_labels,
                });
              }
            }
          }
        }
        out.push({
          vinheta,
          instrumentos: devidos,
          project_id: p.id, title: p.title, description: p.description, cep_number: p.cep_number,
          termo: { id: d.termo.id, version: d.termo.version, body: d.termo.body }, decisao: d.decisao,
        });
      }
      return json({ ok: true, projetos: out });
    }

    const projectId = typeof b.project_id === "string" && UUID.test(b.project_id) ? b.project_id : null;
    if (!projectId) return json({ error: "project_id inválido" }, 400);
    const projs = await projetosDoAluno(db, eu.classId, eu.modulo, projetoVinheta);
    if (!projs.some((p: any) => p.id === projectId)) return json({ ok: false, motivo: "projeto" });
    const termo = await termoVigente(db, projectId);
    if (!termo) return json({ ok: false, motivo: "termo" });
    const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim().slice(0, 64) || null;

    if (action === "vinheta_responder") {
      if (eu.modulo !== "vinheta") return json({ ok: false, motivo: "acesso" });
      const atual = await decisaoDoAluno(db, projectId, eu.email);
      if (atual.decisao !== "aceito") return json({ ok: false, motivo: "sem_aceite" });
      const momento: "pre" | "pos" | null = b.moment === "pre" || b.moment === "pos" ? b.moment : null;
      if (!momento) return json({ error: "Dados inválidos" }, 400);
      // A vinheta do momento é a que a ordem cruzada reservou a este aluno; qualquer outra é recusada.
      const { data: vgs } = await db.from("research_vignettes").select("*").eq("project_id", projectId);
      const slot = (await ordemDoAluno(projectId, eu.email))[momento];
      const vg = (vgs || []).find((x: any) => x.slot === slot);
      if (!vg || b.vignette_id !== vg.id) return json({ ok: false, motivo: "vinheta" });
      const { data: vinc } = await db.from("research_project_classes").select("vinheta_pos_aberta, vinheta_pre_prazo, vinheta_pos_prazo").eq("project_id", projectId).eq("class_id", eu.classId).maybeSingle();
      if (momento === "pos" && !vinc?.vinheta_pos_aberta) return json({ ok: false, motivo: "ainda_nao" });
      const prazo = momento === "pre" ? vinc?.vinheta_pre_prazo : vinc?.vinheta_pos_prazo;
      if (prazo && new Date(prazo).getTime() < Date.now()) return json({ ok: false, motivo: "prazo" });
      if (momento === "pos") {
        const { data: ant } = await db.from("research_vignette_responses").select("id").eq("project_id", projectId).eq("moment", "pre").eq("student_email", eu.email).maybeSingle();
        if (!ant) return json({ ok: false, motivo: "ainda_nao" });
      }
      const decisao = typeof b.decision === "string" ? b.decision : "";
      if (!(vg.options as { id: string }[]).some((o) => o.id === decisao)) return json({ error: "Escolha uma das opções" }, 400);
      const justificativa = typeof b.justification === "string" ? b.justification.trim().slice(0, 4000) : "";
      if (justificativa.length < 30) return json({ error: "Escreva a justificativa (ao menos algumas frases)." }, 400);
      const { error } = await db.from("research_vignette_responses").insert({
        project_id: projectId, vignette_id: vg.id, moment: momento, student_email: eu.email, decision: decisao, justification: justificativa,
      });
      if (error) return json(error.code === "23505" ? { ok: true, ja_respondido: true } : { error: error.message }, error.code === "23505" ? 200 : 500);
      return json({ ok: true });
    }

    if (action === "instrumento_responder") {
      const atual = await decisaoDoAluno(db, projectId, eu.email);
      if (atual.decisao !== "aceito") return json({ ok: false, motivo: "sem_aceite" });
      const instId = typeof b.instrument_id === "string" && UUID.test(b.instrument_id) ? b.instrument_id : null;
      const momento = b.moment === "pre" || b.moment === "pos" ? b.moment : null;
      if (!instId || !momento) return json({ error: "Dados inválidos" }, 400);
      const { data: inst } = await db.from("research_instruments").select("*").eq("id", instId).eq("project_id", projectId).eq("module", eu.modulo).maybeSingle();
      if (!inst || !(inst.moments || []).includes(momento)) return json({ ok: false, motivo: "instrumento" });
      if (momento === "pos" && !(await atividadeConcluida(db, eu.modulo, eu.salaId, eu.email))) return json({ ok: false, motivo: "ainda_nao" });
      const v = validarRespostas(inst as Instrumento, b.answers);
      if (!v.ok) return json({ error: v.erro }, 400);
      const { error } = await db.from("research_instrument_responses").insert({
        project_id: projectId, instrument_id: instId, moment: momento, student_email: eu.email,
        answers: v.answers, score: calcularEscore(inst as Instrumento, v.answers),
      });
      if (error) return json(error.code === "23505" ? { ok: true, ja_respondido: true } : { error: error.message }, error.code === "23505" ? 200 : 500);
      return json({ ok: true });
    }

    if (action === "perfil_ler") {
      const { data } = await db.from("research_covariates").select("course, experience, ai_use").eq("project_id", projectId).eq("student_email", eu.email).maybeSingle();
      return json({ ok: true, perfil: data || { course: null, experience: null, ai_use: null } });
    }

    if (action === "perfil_salvar") {
      // Todos os campos são opcionais; só vale para quem aceitou o termo vigente.
      const atual = await decisaoDoAluno(db, projectId, eu.email);
      if (atual.decisao !== "aceito") return json({ ok: false, motivo: "sem_aceite" });
      const course = typeof b.course === "string" ? b.course.trim().slice(0, 120) || null : null;
      const experience = EXPERIENCIA.includes(b.experience) ? b.experience : null;
      const ai_use = USO_IA.includes(b.ai_use) ? b.ai_use : null;
      const { error } = await db.from("research_covariates").upsert(
        { project_id: projectId, student_email: eu.email, course, experience, ai_use, updated_at: new Date().toISOString() },
        { onConflict: "project_id,student_email" },
      );
      if (error) return json({ error: error.message }, 500);
      return json({ ok: true });
    }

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
