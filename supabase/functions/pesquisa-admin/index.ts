// Pesquisa educacional, lado do ADMINISTRADOR: projetos, turmas e módulos, termo versionado e situação dos aceites.
// Só administrador (has_role admin). Ações:
//  listar | obter | criar | atualizar | excluir (só projeto que nunca teve resposta de aluno)
//  turmas_disponiveis | turma_vincular | turma_desvincular
//  termo_modelo | termo_salvar | termo_publicar
//  experimento_salvar | experimento_remover   (só projeto em rascunho: a configuração congela ao ativar)
//  verificar_chave   confere se RESEARCH_HMAC_KEY está cadastrado (nunca devolve a chave)
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { adminClient, getUserId, unauthorized, forbidden } from "../_shared/auth-guard.ts";
import { chaveConfigurada, pseudonimo } from "../_shared/pseudonimo.ts";
import { decisaoDoAluno, normEmail, termoVigente } from "../_shared/research-project.ts";
import { MODELOS } from "../_shared/pesquisa-instrumentos.ts";
import { MODULOS_PESQUISA } from "../_shared/pesquisa-credencial.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MODULOS = ["vp", "anamnese", "soap", "recon", "doc", "juri", "osce", "prova"];
const clip = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");

// Experimentos: correção (docente vê a IA ou não) nas provas e na cadeia; feedback (qual IA escreve) na anamnese.
const EXPERIMENTO_MODULOS: Record<string, { kind: "correcao" | "feedback"; arms: string[] }> = {
  prova: { kind: "correcao", arms: ["cego", "assistido"] },
  soap: { kind: "correcao", arms: ["cego", "assistido"] },
  recon: { kind: "correcao", arms: ["cego", "assistido"] },
  doc: { kind: "correcao", arms: ["cego", "assistido"] },
  anamnese: { kind: "feedback", arms: ["anthropic", "google"] },
};
const hexAleatorio = (bytes: number) => Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (x) => x.toString(16).padStart(2, "0")).join("");

const MODELO_TERMO = `TERMO DE CONSENTIMENTO LIVRE E ESCLARECIDO – TCLE
(Para maiores de 18 anos)

Esclarecimentos

Este é um convite para você participar da pesquisa: [TÍTULO DA PESQUISA], que tem como pesquisador responsável [NOME DO PESQUISADOR RESPONSÁVEL].

Esta pesquisa pretende [OBJETIVO EM UMA FRASE].

O motivo que nos leva a fazer este estudo é [JUSTIFICATIVA EM UM PARÁGRAFO CURTO]. Não há método alternativo que dispense o uso dos registros das atividades para responder a essa pergunta.

Caso decida participar, você continuará fazendo as atividades da disciplina neste sistema ([MÓDULOS]) do mesmo jeito que faria se recusasse. Nenhuma tarefa extra é exigida, nenhum questionário é aplicado por causa da pesquisa (exceto [QUESTIONÁRIO DE PERCEPÇÃO, SE HOUVER: quantos, finalidade e tempo]) e não há gravação de voz, imagem nem coleta de material biológico. Serão usados apenas os registros do que você mesmo fez dentro das atividades: suas respostas, mensagens e produções, as notas e os comentários dados pela inteligência artificial e pelo professor, e o horário das ações. Para comparar formas de corrigir e dar retorno, o sistema sorteia, para a turma inteira, como cada atividade será corrigida: o professor corrige às cegas (sem ver a sugestão da inteligência artificial) ou vendo a sugestão; e, no retorno escrito, qual inteligência artificial (Claude ou Gemini) redige o comentário. O sorteio vale para todos os alunos da turma, tenham aceitado ou não, e é feito antes de o professor saber quem aceitou, para que ele não saiba quem participa. Todas as formas sorteadas seguem os critérios da disciplina. Quem recusa recebe a correção sorteada como os demais, mas os seus dados não entram na pesquisa. Em atividades de grupo, se qualquer integrante recusar, os dados daquela atividade do grupo não entram. Alguns textos seus poderão ser lidos por outros avaliadores da pesquisa (professores que corrigem ou avaliam os textos), sem nome, sem e-mail e sem a nota do sistema. Para a correção por inteligência artificial, os textos são enviados a serviços externos (Anthropic e Google) sem seu nome nem e-mail. A participação é feita pelo próprio sistema, em ambiente reservado, e o pesquisador garante a privacidade dos seus registros.

Durante a realização da pesquisa poderão ocorrer eventuais desconfortos e possíveis riscos: [DESCREVER: por exemplo, quebra de sigilo, constrangimento por ter um texto lido por outro avaliador, cansaço, mal-estar por receber uma correção diferente da de um colega]. Segundo as Resoluções 466/2012 e 510/2016, em todo projeto de pesquisa existem riscos. Esses riscos poderão ser minimizados porque seu nome e e-mail são trocados por um código nos dados da pesquisa, os avaliadores não veem sua identidade, as formas de correção seguem os mesmos critérios da disciplina e participar ou não participar não muda sua nota, sua frequência nem sua relação com o professor.

Como benefícios da pesquisa você [BENEFÍCIO DIRETO, SE HOUVER; caso contrário: não terá benefício direto, mas ajudará a melhorar a forma como o sistema avalia e ensina].

Em caso de complicações ou danos à saúde que você possa ter relacionado com a pesquisa, compete ao pesquisador responsável garantir o direito à assistência integral e gratuita, que será prestada [DIZER COMO A ASSISTÊNCIA SERÁ PRESTADA].

Durante todo o período da pesquisa você poderá tirar suas dúvidas ligando para [NOME, ENDEREÇO, E-MAIL E TELEFONE DO PESQUISADOR RESPONSÁVEL].

Você tem o direito de se recusar a participar ou retirar seu consentimento, em qualquer fase da pesquisa, sem nenhum prejuízo para você. Você pode mudar de ideia a qualquer momento, pela tela de participação do sistema; seus dados deixam de ser usados nas análises a partir daí. Resultados já publicados de forma agregada não podem ser desfeitos.

Os dados que você irá nos fornecer serão confidenciais e serão divulgados apenas em congressos ou publicações científicas, sempre de forma anônima, não havendo divulgação de nenhum dado que possa lhe identificar. Esses dados serão guardados pelo pesquisador responsável por essa pesquisa em local seguro e por um período de 5 anos.

Sua participação não terá gastos. Se houver algum gasto decorrente dela, será assumido pelo pesquisador e ressarcido a você.

Se você sofrer qualquer dano decorrente desta pesquisa, sendo ele imediato ou tardio, previsto ou não, você será indenizado.

Qualquer dúvida sobre a ética dessa pesquisa você deverá ligar para o Comitê de Ética em Pesquisa – instituição que avalia a ética das pesquisas antes que elas comecem e fornece proteção aos participantes das mesmas – da Maternidade Escola Januário Cicco, no telefone (84) 3342-5832, e-mail cep.mejc@ebserh.gov.br. Você ainda pode ir pessoalmente à sede do CEP, de segunda a sexta, das 08h00 às 11h00 e das 13h00 às 16h00, na Maternidade Escola Januário Cicco, endereço Av. Nilo Peçanha, nº 270, Anexo 02, 1º andar, Sala 069, Prédio da Gerência de Ensino e Pesquisa, Petrópolis – CEP 59.012-300 – Natal/RN.

Consentimento Livre e Esclarecido

Após ter sido esclarecido sobre os objetivos, importância e o modo como os dados serão coletados nessa pesquisa, além de conhecer os riscos, desconfortos e benefícios que ela trará para mim e ter ficado ciente de todos os meus direitos, concordo em participar da pesquisa [TÍTULO DA PESQUISA], e autorizo a divulgação das informações por mim fornecidas em congressos e/ou publicações científicas desde que nenhum dado possa me identificar. Ao escolher "Aceito", registro eletronicamente este consentimento.

Declaração do pesquisador responsável

Como pesquisador responsável pelo estudo [TÍTULO DA PESQUISA], declaro que assumo a inteira responsabilidade de cumprir fielmente os procedimentos metodologicamente e direitos que foram esclarecidos e assegurados ao participante desse estudo, assim como manter sigilo e confidencialidade sobre a identidade do mesmo. Declaro ainda estar ciente que na inobservância do compromisso ora assumido estarei infringindo as normas e diretrizes propostas pela Resolução [466/12 OU 510/16] do Conselho Nacional de Saúde – CNS, que regulamenta as pesquisas envolvendo o ser humano.

[NOME E CPF DO PESQUISADOR RESPONSÁVEL (mesmo nome inserido na Plataforma Brasil)]
Parecer do CEP: [NÚMERO DO PARECER]`;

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
    const exigeProjeto = !["listar", "criar", "turmas_disponiveis", "termo_modelo", "verificar_chave", "instrumento_modelos"].includes(action);
    if (exigeProjeto && !projectId) return json({ error: "project_id inválido" }, 400);

    if (action === "termo_modelo") return json({ modelo: MODELO_TERMO });
    if (action === "instrumento_modelos") return json({ modelos: MODELOS });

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
      const { data: instr } = await db.from("research_instruments").select("*").eq("project_id", projectId).order("created_at");
      const { data: resps } = await db.from("research_instrument_responses").select("instrument_id, moment").eq("project_id", projectId);
      const respondidos: Record<string, { pre: number; pos: number }> = {};
      for (const r of resps || []) {
        const c = (respondidos[r.instrument_id] ||= { pre: 0, pos: 0 });
        if (r.moment === "pre") c.pre++; else c.pos++;
      }
      // A semente nunca sai desta função.
      const { data: exps } = await db.from("research_experiments").select("id, module, kind, arms, block_size, subsample_pct, created_at").eq("project_id", projectId).order("created_at");
      const { data: sort } = await db.from("research_sorteios").select("experiment_id, arm").eq("project_id", projectId);
      const porExp: Record<string, Record<string, number>> = {};
      for (const s of sort || []) { const c = (porExp[s.experiment_id] ||= {}); c[s.arm] = (c[s.arm] || 0) + 1; }
      const { data: cors } = await db.from("research_corretores").select("id, label, created_at, revoked_at, last_used_at").eq("project_id", projectId).order("created_at");
      return json({
        corretores: cors || [],
        experimentos: (exps || []).map((e: any) => ({ ...e, sorteados: porExp[e.id] || {} })),
        instrumentos: (instr || []).map((i: any) => ({ ...i, respostas: respondidos[i.id] || { pre: 0, pos: 0 } })),
        projeto: proj,
        turmas: (turmas || []).map((t: any) => ({ ...t, class_name: nome.get(t.class_id) || "" })),
        termos: termos || [],
        ...(await resumo(db, projectId!)),
      });
    }

    // Exclui só projeto que nunca coletou nada: sem decisão de aluno, sem evento, sem escala respondida e sem codificação.
    // O registro de consentimento é intocável por desenho, então qualquer projeto com resposta de aluno fica.
    if (action === "excluir") {
      const comDados: [string, string][] = [
        ["research_consents", "decisões de alunos"], ["research_consent_events", "registros de consentimento"], ["research_events", "eventos de uso"],
        ["research_instrument_responses", "respostas de escalas"], ["research_codings", "codificações"],
        ["research_sorteios", "sorteios de correção"],
      ];
      for (const [tabela, rotulo] of comDados) {
        const { count } = await db.from(tabela).select("project_id", { count: "exact", head: true }).eq("project_id", projectId);
        if ((count || 0) > 0) return json({ error: `Este projeto não pode ser excluído: tem ${rotulo}. Encerre o projeto em vez de excluir.` }, 409);
      }
      const { error } = await db.from("research_projects").delete().eq("id", projectId);
      if (error) return json({ error: error.message }, 500);
      return json({ ok: true });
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
          const { data: exps } = await db.from("research_experiments").select("module").eq("project_id", projectId);
          for (const e of exps || []) {
            if (!(vinc || []).some((v: any) => (v.modules || []).includes(e.module))) faltas.push(`turma com o módulo ${e.module} (há experimento configurado para ele)`);
          }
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

    if (action === "instrumento_salvar") {
      if (proj.status === "encerrado") return json({ error: "Projeto encerrado" }, 409);
      const key = clip(b.key, 60).replace(/[^a-z0-9_]/gi, "_").toLowerCase();
      const title = clip(b.title, 200);
      if (!key || !title) return json({ error: "Informe o título do instrumento" }, 400);
      const modulo = String(b.module || "");
      if (!(MODULOS_PESQUISA as readonly string[]).includes(modulo)) return json({ error: "Módulo inválido para instrumento" }, 400);
      const moments = [...new Set((Array.isArray(b.moments) ? b.moments : []).map(String).filter((m: string) => m === "pre" || m === "pos"))] as string[];
      if (!moments.length) return json({ error: "Escolha ao menos um momento (antes ou depois)" }, 400);
      const smin = Number(b.scale_min), smax = Number(b.scale_max);
      if (!Number.isInteger(smin) || !Number.isInteger(smax) || smin < 0 || smax > 10 || smax - smin < 1) return json({ error: "Escala inválida" }, 400);
      const brutos = Array.isArray(b.items) ? b.items : [];
      const items = brutos.map((it: any) => ({ text: clip(it?.text, 400), reverse: it?.reverse === true })).filter((it: any) => it.text)
        .slice(0, 60).map((it: any, i: number) => ({ id: `i${i + 1}`, text: it.text, reverse: it.reverse }));
      if (!items.length) return json({ error: "Inclua ao menos uma afirmação" }, 400);
      const labels: Record<string, string> = {};
      if (b.scale_labels && typeof b.scale_labels === "object") {
        for (const [k, v] of Object.entries(b.scale_labels as Record<string, unknown>)) if (typeof v === "string" && v.trim()) labels[String(k)] = v.trim().slice(0, 60);
      }
      // "validada" só vale para escala de biblioteca com a quantidade de itens do original; qualquer outra coisa é instrumento do projeto.
      const modelo = MODELOS.find((m) => m.key === key);
      const esperado = key === "sus_pt_br" ? 10 : key === "nln_satisfacao_autoconfianca" ? 13 : -1;
      const validated = !!modelo?.validated && items.length === esperado;
      const { data: ja } = await db.from("research_instruments").select("id").eq("project_id", projectId).eq("key", key).maybeSingle();
      if (ja) {
        const { count } = await db.from("research_instrument_responses").select("id", { count: "exact", head: true }).eq("instrument_id", ja.id);
        if ((count || 0) > 0) return json({ error: "Este instrumento já tem respostas e não pode mais ser alterado." }, 409);
      }
      const linha = {
        project_id: projectId, key, title, instructions: clip(b.instructions, 1000) || null, items,
        scale_min: smin, scale_max: smax, scale_labels: labels, module: modulo, moments,
        source: clip(b.source, 600) || null, validated,
      };
      const { error } = await db.from("research_instruments").upsert(linha, { onConflict: "project_id,key" });
      if (error) return json({ error: error.message }, 500);
      return json({ ok: true, validated });
    }

    if (action === "instrumento_remover") {
      const id = typeof b.instrument_id === "string" && UUID.test(b.instrument_id) ? b.instrument_id : null;
      if (!id) return json({ error: "instrument_id inválido" }, 400);
      const { count } = await db.from("research_instrument_responses").select("id", { count: "exact", head: true }).eq("instrument_id", id);
      if ((count || 0) > 0) return json({ error: "Este instrumento já tem respostas e não pode ser removido." }, 409);
      await db.from("research_instruments").delete().eq("id", id).eq("project_id", projectId);
      return json({ ok: true });
    }

    // Experimento: o sorteio vale para a turma toda; só os dados de quem aceitou entram na pesquisa.
    // A configuração só muda com o projeto em rascunho, e o banco trava depois do primeiro sorteio.
    if (action === "experimento_salvar") {
      if (proj.status !== "rascunho") return json({ error: "A configuração do experimento só muda com o projeto em rascunho." }, 409);
      const modulo = String(b.module || "");
      const cfg = EXPERIMENTO_MODULOS[modulo];
      if (!cfg) return json({ error: "Módulo sem experimento disponível" }, 400);
      const bloco = Number(b.block_size ?? 4);
      if (!Number.isInteger(bloco) || bloco < 2 || bloco > 12 || bloco % cfg.arms.length !== 0) return json({ error: `Tamanho do bloco inválido: use um número par de 2 a 12.` }, 400);
      const sub = cfg.kind === "correcao" ? Number(b.subsample_pct ?? 0) : 0;
      if (!(sub >= 0 && sub <= 50)) return json({ error: "A subamostra comum vai de 0 a 50%." }, 400);
      const { data: ja } = await db.from("research_experiments").select("id").eq("project_id", projectId).eq("module", modulo).eq("kind", cfg.kind).maybeSingle();
      if (ja) {
        const { error } = await db.from("research_experiments").update({ block_size: bloco, subsample_pct: sub }).eq("id", ja.id);
        if (error) return json({ error: error.message }, 409);
        return json({ ok: true });
      }
      const { error } = await db.from("research_experiments")
        .insert({ project_id: projectId, module: modulo, kind: cfg.kind, arms: cfg.arms, block_size: bloco, subsample_pct: sub, seed: hexAleatorio(24) });
      if (error) return json({ error: error.message }, 500);
      return json({ ok: true });
    }

    // Corretor por link: o token aparece UMA vez, na resposta de criação; no banco fica só o hash.
    if (action === "corretor_criar") {
      const label = clip(b.label, 80);
      if (!label) return json({ error: "Dê um nome de referência ao corretor." }, 400);
      const token = hexAleatorio(24);
      const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
      const hash = Array.from(new Uint8Array(buf)).map((x) => x.toString(16).padStart(2, "0")).join("");
      const { error } = await db.from("research_corretores").insert({ project_id: projectId, label, token_hash: hash });
      if (error) return json({ error: error.message }, 500);
      return json({ ok: true, token });
    }

    if (action === "corretor_revogar") {
      const cid = typeof b.corretor_id === "string" && UUID.test(b.corretor_id) ? b.corretor_id : null;
      if (!cid) return json({ error: "corretor_id inválido" }, 400);
      const { error } = await db.from("research_corretores").update({ revoked_at: new Date().toISOString() }).eq("id", cid).eq("project_id", projectId);
      if (error) return json({ error: error.message }, 500);
      return json({ ok: true });
    }

    if (action === "experimento_remover") {
      if (proj.status !== "rascunho") return json({ error: "O experimento só pode ser removido com o projeto em rascunho." }, 409);
      const id = typeof b.experiment_id === "string" && UUID.test(b.experiment_id) ? b.experiment_id : null;
      if (!id) return json({ error: "experiment_id inválido" }, 400);
      const { error } = await db.from("research_experiments").delete().eq("id", id).eq("project_id", projectId);
      if (error) return json({ error: error.message }, 409);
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
