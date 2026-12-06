// Pesquisa educacional, lado do ADMINISTRADOR: projetos, turmas e módulos, termo versionado e situação dos aceites.
// Só administrador (has_role admin). Ações:
//  listar | obter | criar | atualizar
//  turmas_disponiveis | turma_vincular | turma_desvincular
//  termo_modelo | termo_salvar | termo_publicar
//  verificar_chave   confere se RESEARCH_HMAC_KEY está cadastrado (nunca devolve a chave)
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { adminClient, getUserId, unauthorized, forbidden } from "../_shared/auth-guard.ts";
import { chaveConfigurada, pseudonimo } from "../_shared/pseudonimo.ts";
import { decisaoDoAluno, normEmail, termoVigente } from "../_shared/research-project.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MODULOS = ["vp", "juri", "soap", "recon", "doc", "osce", "prova"];
const clip = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");

const MODELO_TERMO = `TERMO DE CONSENTIMENTO LIVRE E ESCLARECIDO

Projeto: [TÍTULO DO PROJETO]
Pesquisador responsável: [NOME, INSTITUIÇÃO, CONTATO]
Parecer do Comitê de Ética em Pesquisa: [NÚMERO DO PARECER]

1. Convite. Você está sendo convidado(a) a participar de uma pesquisa que usa os registros das atividades feitas neste sistema ([MÓDULOS]) para estudar [OBJETIVO EM UMA FRASE].

2. O que será usado. Suas respostas, mensagens e produções nas atividades, as notas e os comentários dados pela inteligência artificial e pelo professor, e o horário das ações. Não será usado nada que você não tenha feito dentro das atividades.

3. Como seus dados são protegidos. Seu nome e e-mail não aparecem nos dados da pesquisa: eles são trocados por um código. Para a correção por inteligência artificial, os textos são enviados a serviços externos (Anthropic e Google) sem seu nome nem e-mail. Resultados serão publicados de forma agregada, sem identificar ninguém.

4. Participação voluntária. Participar não muda sua nota, sua frequência nem sua relação com o professor. Você faz as atividades do mesmo jeito se recusar. Em atividades de grupo, se qualquer integrante recusar, os dados daquela atividade do grupo não entram na pesquisa.

5. Retirada do consentimento. Você pode mudar de ideia a qualquer momento, pela tela de participação do sistema. Seus dados deixam de ser usados nas análises a partir daí. Resultados já publicados de forma agregada não podem ser desfeitos.

6. Riscos e benefícios. O risco principal é a quebra de sigilo, reduzido pelo uso do código no lugar do nome. Não há pagamento. O benefício é melhorar a forma como o sistema avalia e ensina.

7. Guarda dos dados. Os dados ficam armazenados por [PRAZO] e depois são apagados ou anonimizados.

8. Dúvidas. Procure o pesquisador responsável no contato acima ou o Comitê de Ética em Pesquisa [CONTATO DO CEP].

Ao escolher "Aceito", você declara que leu e concorda em participar.`;

// deno-lint-ignore no-explicit-any
type Db = any;

async function resumo(db: Db, projectId: string) {
  const termo = await termoVigente(db, projectId);
  const { data: vinc } = await db.from("research_project_classes").select("class_id").eq("project_id", projectId);
  const classIds = (vinc || []).map((v: any) => v.class_id);
  const alunos: { name: string; email: string; class_id: string; decisao: string }[] = [];
  if (classIds.length) {
    const { data: est } = await db.from("class_students").select("class_id, student_name, student_email").in("class_id", classIds);
    const vistos = new Set<string>();
    for (const s of est || []) {
      const email = normEmail(s.student_email);
      if (!email || vistos.has(email)) continue;
      vistos.add(email);
      const d = await decisaoDoAluno(db, projectId, email);
      alunos.push({ name: s.student_name || "", email, class_id: s.class_id, decisao: d.decisao });
    }
  }
  const cont: Record<string, number> = { aceito: 0, recusado: 0, revogado: 0, pendente: 0 };
  for (const a of alunos) cont[a.decisao] = (cont[a.decisao] || 0) + 1;
  return { termo_vigente: termo ? { id: termo.id, version: termo.version } : null, contagem: cont, alunos };
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const userId = await getUserId(req);
    if (!userId) return unauthorized(corsHeaders);
    const db = adminClient();
    const { data: ehAdmin } = await db.rpc("has_role", { _user_id: userId, _role: "admin" });
    if (ehAdmin !== true) return forbidden(corsHeaders);

    const b = await req.json().catch(() => ({}));
    const action = String(b.action || "");
    const projectId = typeof b.project_id === "string" && UUID.test(b.project_id) ? b.project_id : null;
    const exigeProjeto = !["listar", "criar", "turmas_disponiveis", "termo_modelo", "verificar_chave"].includes(action);
    if (exigeProjeto && !projectId) return json({ error: "project_id inválido" }, 400);

    if (action === "termo_modelo") return json({ modelo: MODELO_TERMO });

    if (action === "verificar_chave") {
      const c = chaveConfigurada();
      let exemplo: string | null = null;
      if (c.ok) exemplo = await pseudonimo("00000000-0000-0000-0000-000000000000", "teste@exemplo.com");
      return json({ ...c, exemplo });
    }

    if (action === "listar") {
      const { data: projs } = await db.from("research_projects").select("*").order("created_at", { ascending: false });
      const out = [];
      for (const p of projs || []) {
        const r = await resumo(db, p.id);
        const { count } = await db.from("research_project_classes").select("id", { count: "exact", head: true }).eq("project_id", p.id);
        out.push({ ...p, turmas: count || 0, termo_vigente: r.termo_vigente, contagem: r.contagem });
      }
      return json({ projetos: out });
    }

    if (action === "criar") {
      const title = clip(b.title, 200);
      if (!title) return json({ error: "Informe o título do projeto" }, 400);
      const { data, error } = await db.from("research_projects")
        .insert({ owner_id: userId, title, description: clip(b.description, 2000) || null }).select("*").single();
      if (error) return json({ error: error.message }, 500);
      return json({ projeto: data });
    }

    if (action === "turmas_disponiveis") {
      const { data } = await db.from("classes").select("id, name, user_id").order("name").limit(500);
      return json({ turmas: data || [], modulos: MODULOS });
    }

    // A partir daqui o projeto precisa existir
    const { data: proj } = await db.from("research_projects").select("*").eq("id", projectId).maybeSingle();
    if (!proj) return json({ error: "Projeto não encontrado" }, 404);

    if (action === "obter") {
      const { data: turmas } = await db.from("research_project_classes").select("id, class_id, modules, condition_label").eq("project_id", projectId);
      const ids = (turmas || []).map((t: any) => t.class_id);
      const { data: nomes } = ids.length ? await db.from("classes").select("id, name").in("id", ids) : { data: [] };
      const nome = new Map((nomes || []).map((c: any) => [c.id, c.name]));
      const { data: termos } = await db.from("research_terms").select("id, version, body, created_at, published_at").eq("project_id", projectId).order("version", { ascending: false });
      return json({
        projeto: proj,
        turmas: (turmas || []).map((t: any) => ({ ...t, class_name: nome.get(t.class_id) || "" })),
        termos: termos || [],
        ...(await resumo(db, projectId!)),
      });
    }

    if (action === "atualizar") {
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (b.title !== undefined) { const t = clip(b.title, 200); if (!t) return json({ error: "Título vazio" }, 400); patch.title = t; }
      if (b.description !== undefined) patch.description = clip(b.description, 2000) || null;
      if (b.cep_number !== undefined) patch.cep_number = clip(b.cep_number, 80) || null;
      if (b.cep_approved_at !== undefined) {
        const d = clip(b.cep_approved_at, 10);
        if (d && !/^\d{4}-\d{2}-\d{2}$/.test(d)) return json({ error: "Data de aprovação inválida (use AAAA-MM-DD)" }, 400);
        // A data da aprovação decide quais atividades entram no projeto: depois de ativo não pode mudar.
        if (proj.status !== "rascunho" && d !== (proj.cep_approved_at || "")) return json({ error: "A data de aprovação não pode mudar depois que o projeto foi ativado." }, 409);
        patch.cep_approved_at = d || null;
      }
      if (b.status !== undefined) {
        const novo = String(b.status);
        if (!["rascunho", "ativo", "encerrado"].includes(novo)) return json({ error: "Situação inválida" }, 400);
        if (novo === "rascunho" && proj.status !== "rascunho") return json({ error: "Projeto ativado não volta a rascunho." }, 409);
        if (novo === "ativo" && proj.status === "rascunho") {
          const cep = (patch.cep_number ?? proj.cep_number) as string | null;
          const data = (patch.cep_approved_at ?? proj.cep_approved_at) as string | null;
          const faltas: string[] = [];
          if (!cep) faltas.push("número do parecer do CEP");
          if (!data) faltas.push("data de aprovação");
          const { data: vinc } = await db.from("research_project_classes").select("modules").eq("project_id", projectId);
          if (!(vinc || []).some((v: any) => (v.modules || []).length > 0)) faltas.push("ao menos uma turma com módulo");
          if (!(await termoVigente(db, projectId!))) faltas.push("termo publicado");
          const chave = chaveConfigurada();
          if (!chave.ok) faltas.push("segredo RESEARCH_HMAC_KEY");
          if (faltas.length) return json({ error: `Para ativar falta: ${faltas.join(", ")}.` }, 409);
        }
        patch.status = novo;
      }
      const { data, error } = await db.from("research_projects").update(patch).eq("id", projectId).select("*").single();
      if (error) return json({ error: error.message }, 500);
      return json({ projeto: data });
    }

    if (action === "turma_vincular") {
      const classId = typeof b.class_id === "string" && UUID.test(b.class_id) ? b.class_id : null;
      if (!classId) return json({ error: "class_id inválido" }, 400);
      const modules = [...new Set((Array.isArray(b.modules) ? b.modules : []).map(String).filter((m: string) => MODULOS.includes(m)))] as string[];
      if (proj.status === "encerrado") return json({ error: "Projeto encerrado" }, 409);
      const { data: ja } = await db.from("research_project_classes").select("modules").eq("project_id", projectId).eq("class_id", classId).maybeSingle();
      // Com o projeto ativo os alunos já aceitaram um termo que descreve os módulos: não dá para incluir turma nem módulo novo.
      if (proj.status === "ativo") {
        const antes = new Set<string>(ja?.modules || []);
        if (!ja || modules.some((m) => !antes.has(m))) return json({ error: "Projeto ativo: não é possível incluir turma ou módulo novo. Publique um novo projeto ou termo." }, 409);
      }
      const { data: cls } = await db.from("classes").select("id").eq("id", classId).maybeSingle();
      if (!cls) return json({ error: "Turma não encontrada" }, 404);
      const { error } = await db.from("research_project_classes")
        .upsert({ project_id: projectId, class_id: classId, modules, condition_label: clip(b.condition_label, 120) || null }, { onConflict: "project_id,class_id" });
      if (error) return json({ error: error.message }, 500);
      return json({ ok: true });
    }

    if (action === "turma_desvincular") {
      const classId = typeof b.class_id === "string" && UUID.test(b.class_id) ? b.class_id : null;
      if (!classId) return json({ error: "class_id inválido" }, 400);
      await db.from("research_project_classes").delete().eq("project_id", projectId).eq("class_id", classId);
      return json({ ok: true });
    }

    if (action === "termo_salvar") {
      const body = clip(b.body, 20000);
      if (body.length < 50) return json({ error: "O termo está curto demais." }, 400);
      if (proj.status === "encerrado") return json({ error: "Projeto encerrado" }, 409);
      const { data: rasc } = await db.from("research_terms").select("id").eq("project_id", projectId).is("published_at", null).maybeSingle();
      if (rasc) {
        const { error } = await db.from("research_terms").update({ body }).eq("id", rasc.id);
        if (error) return json({ error: error.message }, 500);
        return json({ ok: true, term_id: rasc.id });
      }
      const { data: ult } = await db.from("research_terms").select("version").eq("project_id", projectId).order("version", { ascending: false }).limit(1).maybeSingle();
      const { data, error } = await db.from("research_terms").insert({ project_id: projectId, version: (ult?.version || 0) + 1, body }).select("id, version").single();
      if (error) return json({ error: error.message }, 500);
      return json({ ok: true, term_id: data.id, version: data.version });
    }

    if (action === "termo_publicar") {
      if (proj.status === "encerrado") return json({ error: "Projeto encerrado" }, 409);
      const { data: rasc } = await db.from("research_terms").select("id, version").eq("project_id", projectId).is("published_at", null).maybeSingle();
      if (!rasc) return json({ error: "Não há rascunho de termo para publicar." }, 409);
      const { error } = await db.from("research_terms").update({ published_at: new Date().toISOString() }).eq("id", rasc.id);
      if (error) return json({ error: error.message }, 500);
      return json({ ok: true, version: rasc.version });
    }

    return json({ error: "Ação inválida" }, 400);
  } catch (e) {
    console.error("pesquisa-admin error:", e);
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido" }, 500);
  }
});
