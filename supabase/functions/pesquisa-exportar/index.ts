// Exportação de um projeto de pesquisa, SÓ para administrador. Devolve tabelas já pseudonimizadas e filtradas:
// entra apenas atividade de quem aceitou o termo vigente (sem revogar), feita a partir da data do parecer do CEP, e, em atividade
// de grupo ou dupla, só se TODOS os integrantes aceitaram. Nomes e e-mails nunca saem: viram o código P... do projeto.
// O navegador monta o ZIP (CSVs, dicionário, script R e LEIA-ME) a partir deste retorno.
// Corpo: { project_id, incluir_texto?: boolean }
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { adminClient, getUserId, unauthorized, forbidden } from "../_shared/auth-guard.ts";
import { chaveConfigurada, pseudonimo } from "../_shared/pseudonimo.ts";
import { termoVigente } from "../_shared/research-project.ts";
import { RUBRICA_VINHETA, RUBRICA_VINHETA_VERSAO, ordemDoAluno } from "../_shared/pesquisa-vinheta.ts";
import { unidadesDaSessao } from "../_shared/pesquisa-argumentos.ts";
import { addLinha, chunk, contar, criarLimpador, novaTabela, type Exclusoes, type Tabela } from "../_shared/pesquisa-pseudo-export.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const norm = (e: unknown) => (typeof e === "string" ? e.trim().toLowerCase() : "");
// deno-lint-ignore no-explicit-any
type Db = any;
const VINCULO: Record<string, string> = { anamnese: "simulation_anamnese", soap: "simulation_soap", recon: "simulation_reconciliation", doc: "simulation_documentation", juri: "mock_trial" };

/** Todas as linhas de uma tabela filtrando por uma lista de valores (em blocos, para não estourar a consulta). */
// deno-lint-ignore no-explicit-any
async function emBlocos(db: Db, tabela: string, coluna: string, valores: string[], cols = "*"): Promise<any[]> {
  // deno-lint-ignore no-explicit-any
  const out: any[] = [];
  for (const bloco of chunk(valores, 80)) {
    const { data } = await db.from(tabela).select(cols).in(coluna, bloco).limit(20000);
    out.push(...(data || []));
  }
  return out;
}

/** Nota sugerida pela IA a partir da resposta bruta e dos critérios guardados (peso x nota 0-4, sobre o que se aplica, em 0 a 10). */
// deno-lint-ignore no-explicit-any
function notaIaDeSaida(saida: any, rubrica: any): number | null {
  const crit = saida?.criterios;
  if (!crit || !Array.isArray(rubrica) || !rubrica.length) return null;
  let ganho = 0, max = 0;
  for (const c of rubrica) {
    const v = crit[String(c.id)]?.nota;
    if (v === null || v === undefined || v === "" || Number.isNaN(Number(v))) continue;
    const peso = Number(c.peso) || 0;
    max += peso; ganho += (peso * Math.max(0, Math.min(4, Number(v)))) / 4;
  }
  return max > 0 ? Math.round((ganho / max) * 10 * 100) / 100 : null;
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
    const projectId = typeof b.project_id === "string" && UUID.test(b.project_id) ? b.project_id : null;
    if (!projectId) return json({ error: "project_id inválido" }, 400);
    const incluirTexto = b.incluir_texto === true;
    const chave = chaveConfigurada();
    if (!chave.ok) return json({ error: chave.motivo }, 409);

    const { data: proj } = await db.from("research_projects").select("*").eq("id", projectId).maybeSingle();
    if (!proj) return json({ error: "Projeto não encontrado" }, 404);
    if (proj.status === "rascunho" || !proj.cep_approved_at) return json({ error: "O projeto ainda não foi ativado: não há dados de pesquisa para exportar." }, 409);
    const termo = await termoVigente(db, projectId);
    if (!termo) return json({ error: "O projeto não tem termo publicado." }, 409);
    const corte = new Date(proj.cep_approved_at + "T00:00:00");

    // ---- turmas, alunos e quem aceitou --------------------------------------------------------------------------------
    const { data: vincs } = await db.from("research_project_classes").select("class_id, modules, condition_label").eq("project_id", projectId);
    const classes = new Map<string, { modules: Set<string>; cond: string }>();
    for (const v of vincs || []) classes.set(v.class_id, { modules: new Set(v.modules || []), cond: v.condition_label || "" });
    const classIds = [...classes.keys()];
    if (!classIds.length) return json({ error: "O projeto não tem turmas vinculadas." }, 409);
    const classesDo = (modulo: string) => classIds.filter((c) => classes.get(c)!.modules.has(modulo));

    const roster = await emBlocos(db, "class_students", "class_id", classIds);
    const { data: semestres } = await db.from("class_semesters").select("id, name");
    // deno-lint-ignore no-explicit-any
    const nomeSemestre = new Map((semestres || []).map((s: any) => [s.id, s.name]));
    const { data: consentRows } = await db.from("research_consents").select("*").eq("project_id", projectId).eq("term_id", termo.id);
    // deno-lint-ignore no-explicit-any
    const consent = new Map<string, any>((consentRows || []).map((c: any) => [norm(c.student_email), c]));
    const aceitou = (email: string) => { const c = consent.get(email); return !!c && c.decision === "aceito" && !c.revoked_at; };
    const { data: covRows } = await db.from("research_covariates").select("*").eq("project_id", projectId);
    // deno-lint-ignore no-explicit-any
    const cov = new Map<string, any>((covRows || []).map((c: any) => [norm(c.student_email), c]));

    const pseudos = new Map<string, string>();
    const pseudo = async (email: string) => {
      const e = norm(email);
      if (!pseudos.has(e)) pseudos.set(e, await pseudonimo(projectId, e));
      return pseudos.get(e)!;
    };
    // Código estável do grupo do Júri (HMAC do id do grupo): serve para agrupar as análises sem usar nome nem lista de integrantes.
    const grupoCod = (groupId: string) => pseudonimo(projectId, `grupo:${groupId}`);
    const grupoOk = (emails: string[]) => emails.length > 0 && emails.every((e) => aceitou(norm(e)));
    // deno-lint-ignore no-explicit-any
    const limpador = criarLimpador(roster.map((r: any) => r.student_name || ""));
    const texto = (v: unknown) => limpador.limpar(v);

    const exclusoes: Exclusoes = {};
    const tabelas: Record<string, Tabela> = {};

    // participantes
    const tPart = novaTabela({
      id_pesq: "Código do aluno neste projeto (HMAC do e-mail com o código do projeto)", condicao_turma: "Condição do estudo da turma",
      semestre: "Semestre da turma do aluno", curso: "Curso (autorrelato, opcional)", experiencia: "Experiência prévia (autorrelato, opcional)",
      uso_ia: "Uso de IA para estudar (autorrelato, opcional)", termo_versao: "Versão do termo aceita", aceite_em: "Data do aceite",
    });
    const vistos = new Set<string>();
    const cont = { total: 0, aceitos: 0, recusaram: 0, revogaram: 0, pendentes: 0 };
    for (const r of roster) {
      const email = norm(r.student_email);
      if (!email || vistos.has(email)) continue;
      vistos.add(email); cont.total++;
      const c = consent.get(email);
      if (!c) { cont.pendentes++; continue; }
      if (c.revoked_at) { cont.revogaram++; continue; }
      if (c.decision !== "aceito") { cont.recusaram++; continue; }
      cont.aceitos++;
      const cv = cov.get(email);
      addLinha(tPart, {
        id_pesq: await pseudo(email), condicao_turma: classes.get(r.class_id)?.cond, semestre: nomeSemestre.get(r.semester_id) || "",
        curso: cv?.course, experiencia: cv?.experience, uso_ia: cv?.ai_use, termo_versao: termo.version, aceite_em: c.decided_at,
      });
    }
    tabelas.participantes = tPart;

    const refsIa: { modulo: string; ids: string[] }[] = [];
    // deno-lint-ignore no-explicit-any
    const extrasPacote: Record<string, any> = {};
    const vnotasIa2 = new Map<string, number>(); // primeira nota da IA na vinheta, por resposta (base do par IA x IA)
    // notas originais da IA no Júri (só as que o docente não editou), por sessão e papel
    const juriOriginal = new Map<string, number>();
    const paresIa: Record<string, unknown>[] = [];
    // Registros incluídos (autor com aceite, depois do parecer) que podem entrar em experimento de correção
    const incluidos = new Map<string, { modulo: string; id_pesq: string }>();
    const pontosMaxDe = new Map<string, number>();
    const pesqDaSessao = new Map<string, string>();
    const incluiAtividade = (modulo: string, quando: string | null, emails: string[]): boolean => {
      if (quando && new Date(quando) < corte) { contar(exclusoes, modulo, "antes_da_aprovacao_do_cep"); return false; }
      if (!grupoOk(emails)) { contar(exclusoes, modulo, emails.length > 1 ? "integrante_sem_aceite" : "sem_aceite_ou_revogado"); return false; }
      return true;
    };

    // ---- Paciente Virtual ---------------------------------------------------------------------------------------------
    if (classesDo("vp").length) {
      const cvps = await emBlocos(db, "class_virtual_patients", "class_id", classesDo("vp"), "id, class_id, patient_id, mode, dificuldade");
      // deno-lint-ignore no-explicit-any
      const cvpClasse = new Map(cvps.map((c: any) => [c.id, c]));
      // deno-lint-ignore no-explicit-any
      const sessoes = await emBlocos(db, "virtual_patient_sessions", "class_virtual_patient_id", cvps.map((c: any) => c.id));
      const porGrupo = new Map<string, string[]>();
      for (const s of sessoes) if (s.group_id) porGrupo.set(s.group_id, [...(porGrupo.get(s.group_id) || []), norm(s.student_email)]);
      const tSes = novaTabela({
        sessao_id: "Id da sessão", id_pesq: "Código do aluno", grupo_id: "Id do grupo (vazio se individual)", paciente_id: "Id do paciente virtual",
        modo: "avaliativo ou treino", dificuldade: "Dificuldade (treino)", modulo: "Módulo do caso", status: "Situação da sessão", criada_em: "Início",
        tokens_total: "Tokens totais do paciente", latencia_total_ms: "Latência acumulada (ms)", interacoes: "Interações com a IA", falhas_operacionais: "Falhas operacionais",
        condicao_turma: "Condição do estudo da turma",
      });
      // deno-lint-ignore no-explicit-any
      const incl: any[] = [];
      for (const s of sessoes) {
        const membros = s.group_id ? porGrupo.get(s.group_id)! : [norm(s.student_email)];
        if (!incluiAtividade("vp", s.created_at, membros)) continue;
        // deno-lint-ignore no-explicit-any
        const cvp: any = cvpClasse.get(s.class_virtual_patient_id);
        incl.push(s);
        addLinha(tSes, {
          sessao_id: s.id, id_pesq: await pseudo(s.student_email), grupo_id: s.group_id, paciente_id: s.patient_id, modo: cvp?.mode, dificuldade: cvp?.dificuldade,
          modulo: s.module, status: s.status, criada_em: s.created_at, tokens_total: s.total_tokens, latencia_total_ms: s.total_latency_ms,
          interacoes: s.total_interactions, falhas_operacionais: s.operational_failures, condicao_turma: classes.get(cvp?.class_id)?.cond,
        });
      }
      tabelas.vp_sessoes = tSes;
      const ids = incl.map((s) => s.id);
      refsIa.push({ modulo: "vp", ids });

      // mensagens (texto só se pedido)
      const colsMsg: Record<string, string> = { sessao_id: "Id da sessão", ordem: "Ordem na sessão", papel: "user (aluno) ou assistant (paciente)", encontro: "Encontro", enviada_em: "Horário", autor_pesq: "Código de quem escreveu (aluno)", caracteres: "Tamanho da mensagem" };
      if (incluirTexto) colsMsg.texto = "Texto da mensagem, com nomes e e-mails trocados por [NOME] e [EMAIL] (limpeza automática, não perfeita)";
      const tMsg = novaTabela(colsMsg);
      const msgs = await emBlocos(db, "virtual_patient_messages", "session_id", ids, "id, session_id, role, content, encounter, created_at, author_email");
      msgs.sort((a, c) => (a.session_id === c.session_id ? String(a.created_at).localeCompare(String(c.created_at)) : String(a.session_id).localeCompare(String(c.session_id))));
      const ordem = new Map<string, number>();
      const ordemMsg = new Map<string, { n: number; enc: number; autor: string }>();
      for (const m of msgs) {
        const n = (ordem.get(m.session_id) || 0) + 1; ordem.set(m.session_id, n);
        ordemMsg.set(m.id, { n, enc: m.encounter, autor: m.author_email && aceitou(norm(m.author_email)) ? await pseudo(m.author_email) : "" });
        addLinha(tMsg, {
          sessao_id: m.session_id, ordem: n, papel: m.role, encontro: m.encounter, enviada_em: m.created_at,
          autor_pesq: m.author_email && aceitou(norm(m.author_email)) ? await pseudo(m.author_email) : "", caracteres: (m.content || "").length,
          texto: incluirTexto ? texto(m.content) : undefined,
        });
      }
      tabelas.vp_mensagens = tMsg;

      // codificação das falas (livro de códigos do projeto): uma linha por fala do aluno codificada
      const cods = await emBlocos(db, "research_codings", "session_id", ids);
      const livros = new Map<string, number>();
      const { data: lvs } = await db.from("research_codebooks").select("id, version").eq("project_id", projectId);
      for (const l of lvs || []) livros.set(l.id, l.version);
      const tCod = novaTabela({ sessao_id: "Id da sessão", ordem: "Ordem da fala na sessão", encontro: "Encontro", autor_pesq: "Código do aluno que falou", livro_versao: "Versão do livro de códigos", codigo_ia: "Código atribuído pela IA", codigo_humano: "Código atribuído por revisor humano (amostra)", codigo_final: "Código humano quando existe; senão o da IA", modelo_ia: "Modelo que codificou" });
      const porFala = new Map<string, { ia?: any; hum?: any }>();
      for (const c of cods) { const k = `${c.codebook_id}:${c.message_id}`; const e = porFala.get(k) || {}; if (c.source === "ia") e.ia = c; else e.hum = c; porFala.set(k, e); }
      const linhasCod = [...porFala.entries()].map(([k, e]) => ({ k, e, om: ordemMsg.get((e.ia || e.hum).message_id) })).filter((x) => x.om)
        .sort((a, c) => String((a.e.ia || a.e.hum).session_id).localeCompare(String((c.e.ia || c.e.hum).session_id)) || a.om!.n - c.om!.n);
      for (const x of linhasCod) {
        const base = x.e.ia || x.e.hum;
        addLinha(tCod, { sessao_id: base.session_id, ordem: x.om!.n, encontro: x.om!.enc, autor_pesq: x.om!.autor, livro_versao: livros.get(base.codebook_id), codigo_ia: x.e.ia?.code_id, codigo_humano: x.e.hum?.code_id, codigo_final: x.e.hum?.code_id || x.e.ia?.code_id, modelo_ia: x.e.ia?.model });
      }
      if (linhasCod.length) tabelas.vp_codificacao = tCod;

      // notas
      const grades = await emBlocos(db, "virtual_patient_grades", "session_id", ids);
      const colsNota: Record<string, string> = {
        sessao_id: "Id da sessão", nota_final: "Nota final vigente (0 a 10)", nota_microlearning: "Eficiência clínica (0 a 5)", subscores: "Subnotas (JSON)",
        bonus_penalidades: "Bônus e penalidades (JSON)", rubrica_versao: "Versão da rubrica", modelo_correcao: "Modelo que corrigiu", corrigida_em: "Data da correção",
        ia_nota_final: "Nota final que a IA deu antes do ajuste do docente", ajustada_pelo_docente: "O docente ajustou a nota da IA",
      };
      if (incluirTexto) { colsNota.feedback = "Feedback ao aluno (texto limpo)"; colsNota.flags_seguranca = "Condutas inseguras (texto limpo)"; }
      const tNota = novaTabela(colsNota);
      for (const g of grades) {
        const ia = g.ia_original;
        const ajust = !!ia;
        addLinha(tNota, {
          sessao_id: g.session_id, nota_final: g.nota_final, nota_microlearning: g.nota_microlearning, subscores: g.subscores, bonus_penalidades: g.bonus_penalidades,
          rubrica_versao: g.rubric_version, modelo_correcao: g.grading_model, corrigida_em: g.graded_at,
          ia_nota_final: ia?.nota_final ?? g.nota_final, ajustada_pelo_docente: ajust,
          feedback: incluirTexto ? texto(g.feedback_resumido) : undefined, flags_seguranca: incluirTexto ? texto(g.flags_seguranca) : undefined,
        });
        paresIa.push({
          modulo: "vp", ref_id: g.session_id, id_pesq: await pseudo(incl.find((s) => s.id === g.session_id)?.student_email || ""),
          nota_ia: ia?.nota_final ?? g.nota_final, nota_humana: g.nota_final, ajustada_pelo_docente: ajust, escala: "0-10",
        });
      }
      tabelas.vp_notas = tNota;

      // indicadores de pesquisa (IDCG, ISC, coerência)
      const mets = await emBlocos(db, "vp_research_metrics", "session_id", ids);
      const camposMet = ["idcg_empathy", "idcg_active_listening", "idcg_reasoning", "idcg_conduct", "idcg_safety", "idcg_score", "isc_total", "isc_count", "isc_score", "isc_risk_class",
        "realism_score", "empathy_verbal_score", "clinical_adequacy_score", "naturalness_score", "rag_accuracy", "behavioral_stability_pct", "qualitative_notes",
        "semantic_similarity_mean", "semantic_similarity_std", "qr_pairs", "comparable_pairs", "same_stage_similarity", "between_stages_similarity", "evaluated_at"];
      const colsMet: Record<string, string> = { sessao_id: "Id da sessão", avaliador_id: "Id do avaliador (docente ou IA)" };
      for (const c of camposMet) if (c !== "qualitative_notes" || incluirTexto) colsMet[c] = `Indicador ${c} (ver rubrica IDCG/ISC)`;
      const tMet = novaTabela(colsMet);
      for (const m of mets) addLinha(tMet, { sessao_id: m.session_id, avaliador_id: m.evaluator_id, ...Object.fromEntries(camposMet.map((c) => [c, c === "qualitative_notes" ? texto(m[c]) : m[c]])) });
      tabelas.vp_indicadores = tMet;
    }

    // ---- cadeia (anamnese, SOAP, reconciliação, documentação) e Júri -----------------------------------------------------
    const salasDo = async (modulo: string) => {
      const cls = classesDo(modulo);
      if (!cls.length) return [] as { id: string; class_id: string }[];
      const { data } = await db.from("class_activity_links").select("class_id, activity_id").eq("activity_type", VINCULO[modulo]).in("class_id", cls);
      // deno-lint-ignore no-explicit-any
      return (data || []).map((l: any) => ({ id: l.activity_id as string, class_id: l.class_id as string }));
    };
    // deno-lint-ignore no-explicit-any
    const quando = (r: any) => r.submitted_at || r.created_at || null;

    // Anamnese
    {
      const salas = await salasDo("anamnese");
      if (salas.length) {
        const partes = await emBlocos(db, "simulation_participants", "room_id", salas.map((s) => s.id), "id, room_id, student_email");
        // deno-lint-ignore no-explicit-any
        const porId = new Map(partes.map((p: any) => [p.id, p]));
        // deno-lint-ignore no-explicit-any
        const resp = await emBlocos(db, "simulation_responses", "participant_id", partes.map((p: any) => p.id));
        const cols: Record<string, string> = { resposta_id: "Id", sala_id: "Sala", rodada_id: "Rodada", id_pesq: "Código do aluno", pontuacao: "Pontuação do formulário (0 a 10, calculada no servidor para observador)", enviada_em: "Envio", reposicao: "Rodada de reposição", registro_confirmado: "O docente confirmou a pontuação do registro escrito desta resposta (só há registro nas respostas do aluno que escreveu)", registro_origem: "ia (sugestão da IA, aceita ou ajustada) ou professor (pontuado à mão)" };
        if (incluirTexto) cols.conteudo = "Respostas (texto limpo)";
        const t = novaTabela(cols);
        const idsRegistro: string[] = [];
        for (const r of resp) {
          // deno-lint-ignore no-explicit-any
          const p: any = porId.get(r.participant_id);
          if (!r.submitted_at || !p || !incluiAtividade("anamnese", quando(r), [norm(p.student_email)])) continue;
          const avReg = r.answers_json?._avaliacao_registro;
          const idPesq = await pseudo(p.student_email);
          // Registro escrito pontuado e confirmado: vira um par IA x docente (a nota da IA é preenchida adiante, a partir da saída registrada).
          if (avReg?.confirmado && r.score != null) {
            idsRegistro.push(r.id);
            paresIa.push({ modulo: "anamnese", ref_id: r.id, id_pesq: idPesq, nota_ia: null, nota_humana: r.score, ajustada_pelo_docente: null, escala: "0-10" });
          }
          addLinha(t, { resposta_id: r.id, sala_id: p.room_id, rodada_id: r.round_id, id_pesq: idPesq, pontuacao: r.score, enviada_em: r.submitted_at, reposicao: r.is_makeup, registro_confirmado: !!avReg?.confirmado, registro_origem: avReg?.origem ?? "", conteudo: incluirTexto ? texto(r.answers_json) : undefined });
        }
        tabelas.anamnese_respostas = t;
        refsIa.push({ modulo: "anamnese", ids: idsRegistro });
      }
    }

    // SOAP
    {
      const salas = await salasDo("soap");
      if (salas.length) {
        const partes = await emBlocos(db, "soap_participants", "room_id", salas.map((s) => s.id), "id, room_id, student_email");
        // deno-lint-ignore no-explicit-any
        const porId = new Map(partes.map((p: any) => [p.id, p]));
        // deno-lint-ignore no-explicit-any
        const resp = await emBlocos(db, "soap_responses", "participant_id", partes.map((p: any) => p.id));
        const cols: Record<string, string> = { resposta_id: "Id", sala_id: "Sala", id_pesq: "Código do aluno", tipo: "soap ou avaliacao_colega", nota_ia: "Nota sugerida pela IA (0 a 10)", nota_docente: "Nota confirmada pelo docente (0 a 10)", enviada_em: "Envio" };
        if (incluirTexto) cols.conteudo = "Respostas (texto limpo)";
        const t = novaTabela(cols);
        const incl: string[] = [];
        for (const r of resp) {
          // deno-lint-ignore no-explicit-any
          const p: any = porId.get(r.participant_id);
          if (!r.submitted_at || !p || !incluiAtividade("soap", quando(r), [norm(p.student_email)])) continue;
          const tipo = r.target_participant_id ? "avaliacao_colega" : "soap";
          if (tipo === "soap") { incl.push(r.id); incluidos.set(`soap_responses:${r.id}`, { modulo: "soap", id_pesq: await pseudo(p.student_email) }); }
          addLinha(t, { resposta_id: r.id, sala_id: p.room_id, id_pesq: await pseudo(p.student_email), tipo, nota_ia: r.ai_score, nota_docente: r.admin_score, enviada_em: r.submitted_at, conteudo: incluirTexto ? texto(r.answers_json) : undefined });
          if (tipo === "soap" && r.ai_score != null) paresIa.push({ modulo: "soap", ref_id: r.id, id_pesq: await pseudo(p.student_email), nota_ia: r.ai_score, nota_humana: r.admin_score, ajustada_pelo_docente: r.admin_score != null && Number(r.admin_score) !== Number(r.ai_score), escala: "0-10" });
        }
        tabelas.soap_respostas = t;
        refsIa.push({ modulo: "soap", ids: incl });
      }
    }

    // Reconciliação (dupla)
    {
      const salas = await salasDo("recon");
      if (salas.length) {
        const partes = await emBlocos(db, "reconciliation_participants", "room_id", salas.map((s) => s.id), "id, room_id, pair_index, student_email");
        const resp = await emBlocos(db, "reconciliation_responses", "room_id", salas.map((s) => s.id));
        const cols: Record<string, string> = { resposta_id: "Id", sala_id: "Sala", dupla_pesq: "Códigos dos integrantes da dupla, separados por |", nota_ia: "Nota sugerida pela IA (0 a 10)", nota_docente: "Nota confirmada pelo docente (0 a 10)", enviada_em: "Envio" };
        if (incluirTexto) cols.conteudo = "Respostas (texto limpo)";
        const t = novaTabela(cols);
        const incl: string[] = [];
        for (const r of resp) {
          // deno-lint-ignore no-explicit-any
          const dupla = partes.filter((p: any) => p.room_id === r.room_id && p.pair_index === r.pair_index && r.pair_index >= 0).map((p: any) => norm(p.student_email));
          if (!r.submitted_at || !incluiAtividade("recon", quando(r), dupla)) continue;
          incl.push(r.id);
          incluidos.set(`reconciliation_responses:${r.id}`, { modulo: "recon", id_pesq: (await Promise.all(dupla.map(pseudo))).join("|") });
          const codigos = (await Promise.all(dupla.map(pseudo))).join("|");
          addLinha(t, { resposta_id: r.id, sala_id: r.room_id, dupla_pesq: codigos, nota_ia: r.ai_score, nota_docente: r.admin_score, enviada_em: r.submitted_at, conteudo: incluirTexto ? texto(r.answers_json) : undefined });
          if (r.ai_score != null) paresIa.push({ modulo: "recon", ref_id: r.id, id_pesq: codigos, nota_ia: r.ai_score, nota_humana: r.admin_score, ajustada_pelo_docente: r.admin_score != null && Number(r.admin_score) !== Number(r.ai_score), escala: "0-10" });
        }
        tabelas.recon_respostas = t;
        refsIa.push({ modulo: "recon", ids: incl });
      }
    }

    // Documentação (dupla)
    {
      const salas = await salasDo("doc");
      if (salas.length) {
        const partes = await emBlocos(db, "documentation_participants", "room_id", salas.map((s) => s.id), "id, room_id, pair_index, student_email");
        const resp = await emBlocos(db, "documentation_v2_respostas", "room_id", salas.map((s) => s.id));
        // deno-lint-ignore no-explicit-any
        const avals = await emBlocos(db, "documentation_v2_avaliacoes", "response_id", resp.map((r: any) => r.id));
        // deno-lint-ignore no-explicit-any
        const aval = new Map(avals.map((a: any) => [a.response_id, a]));
        const cols: Record<string, string> = { resposta_id: "Id", sala_id: "Sala", dupla_pesq: "Códigos dos integrantes da dupla, separados por |", nota: "Nota da avaliação (0 a 10)", confirmada: "O docente confirmou a nota", enviada_em: "Envio" };
        if (incluirTexto) cols.conteudo = "Documentos escritos (texto limpo)";
        const t = novaTabela(cols);
        const incl: string[] = [];
        for (const r of resp) {
          // deno-lint-ignore no-explicit-any
          const dupla = partes.filter((p: any) => p.room_id === r.room_id && p.pair_index === r.pair_index && r.pair_index >= 0).map((p: any) => norm(p.student_email));
          if (!r.submitted_at || !incluiAtividade("doc", quando(r), dupla)) continue;
          incl.push(r.id);
          incluidos.set(`documentation_v2_respostas:${r.id}`, { modulo: "doc", id_pesq: (await Promise.all(dupla.map(pseudo))).join("|") });
          // deno-lint-ignore no-explicit-any
          const a: any = aval.get(r.id);
          const codigos = (await Promise.all(dupla.map(pseudo))).join("|");
          addLinha(t, { resposta_id: r.id, sala_id: r.room_id, dupla_pesq: codigos, nota: a?.nota, confirmada: a?.confirmada, enviada_em: r.submitted_at, conteudo: incluirTexto ? texto(r.respostas) : undefined });
          if (a?.confirmada && a.nota != null) paresIa.push({ modulo: "doc", ref_id: r.id, id_pesq: codigos, nota_ia: null, nota_humana: a.nota, ajustada_pelo_docente: null, escala: "0-10" });
        }
        tabelas.doc_respostas = t;
        refsIa.push({ modulo: "doc", ids: incl });
      }
    }

    // Júri
    {
      const salas = await salasDo("juri");
      if (salas.length) {
        const grupos = await emBlocos(db, "mock_trial_groups", "mock_trial_id", salas.map((s) => s.id), "id, mock_trial_id");
        // deno-lint-ignore no-explicit-any
        const alunos = await emBlocos(db, "mock_trial_students", "group_id", grupos.map((g: any) => g.id), "group_id, student_email");
        const porGrupo = new Map<string, string[]>();
        for (const a of alunos) porGrupo.set(a.group_id, [...(porGrupo.get(a.group_id) || []), norm(a.student_email)]);
        const sessoesJuri = new Set<string>();
        const cols: Record<string, string> = { avaliacao_id: "Id", sessao_id: "Sessão do júri", grupo_cod: "Código do grupo (agrupador estável para a análise)", grupo_pesq: "Códigos dos integrantes do grupo, separados por |", papel: "Papel avaliado (acusação, defesa, júri)", tipo_avaliador: "Quem avaliou", nota: "Nota vigente (0 a 10)", criterios: "Nota por critério (JSON)", gerada_por_ia: "A nota nasceu de IA", editada_pelo_docente: "O docente editou", nota_original_ia: "Nota geral que a IA deu antes de qualquer edição do docente (0 a 10). Vazio nas correções feitas antes deste campo existir e nas notas que não nasceram de IA" };
        if (incluirTexto) cols.feedback = "Feedback (texto limpo)";
        const t = novaTabela(cols);
        // deno-lint-ignore no-explicit-any
        const avs = await emBlocos(db, "mock_trial_evaluations", "group_id", grupos.map((g: any) => g.id));
        // Nota original da IA: vem da saída registrada (campo _nota), então sobrevive à edição do docente.
        const sessoesAv = [...new Set<string>(avs.map((e: any) => e.session_id))];
        const saidasJuri = sessoesAv.length ? await emBlocos(db, "ai_outputs", "ref_id", sessoesAv, "ref_id, module, output, created_at") : [];
        const notaOriginalIa = (sessao: string, papel: string): number | null => {
          const modulo = papel === "jury" ? "juri_painel" : "juri";
          const o = saidasJuri.filter((x: any) => x.ref_id === sessao && x.module === modulo && x.output?._nota?.[papel] != null)
            .sort((a: any, c: any) => String(c.created_at).localeCompare(String(a.created_at)))[0];
          return o ? Number(o.output._nota[papel]) : null;
        };
        for (const e of avs) {
          const membros = porGrupo.get(e.group_id) || [];
          if (!incluiAtividade("juri", e.created_at, membros)) continue;
          const codigos = (await Promise.all(membros.map(pseudo))).join("|");
          const original = e.ai_generated ? notaOriginalIa(e.session_id, e.evaluated_role) : null;
          if (original != null) juriOriginal.set(`${e.session_id}:${e.evaluated_role}`, original);
          else if (e.ai_generated && !e.edited_by_teacher) juriOriginal.set(`${e.session_id}:${e.evaluated_role}`, Number(e.score));
          sessoesJuri.add(e.session_id);
          addLinha(t, { avaliacao_id: e.id, sessao_id: e.session_id, grupo_cod: await grupoCod(e.group_id), grupo_pesq: codigos, papel: e.evaluated_role, tipo_avaliador: e.evaluator_type, nota: e.score, criterios: e.criteria_json, gerada_por_ia: e.ai_generated, editada_pelo_docente: e.edited_by_teacher, nota_original_ia: original, feedback: incluirTexto ? texto(e.feedback) : undefined });
        }
        tabelas.juri_avaliacoes = t;
        refsIa.push({ modulo: "juri", ids: [...sessoesJuri] });

        // Avaliação entre colegas: cada integrante avalia os demais do PRÓPRIO grupo (contribuição individual, 0 a 5 em três critérios).
        // Entra só se todos do grupo aceitaram; autoavaliação já é barrada na gravação. Liga ao resto pelo id da sessão do caso.
        const casos = await emBlocos(db, "mock_trial_cases", "mock_trial_id", salas.map((s) => s.id), "id");
        // deno-lint-ignore no-explicit-any
        const sessoesDosCasos = await emBlocos(db, "mock_trial_sessions", "case_id", casos.map((c: any) => c.id), "id, case_id");
        const sessaoDoCaso = new Map<string, string>();
        // deno-lint-ignore no-explicit-any
        for (const s of sessoesDosCasos) if (!sessaoDoCaso.has(s.case_id)) sessaoDoCaso.set(s.case_id, s.id);
        const colsPares: Record<string, string> = {
          avaliacao_id: "Id", sessao_id: "Sessão do júri (liga com juri_avaliacoes)", grupo_cod: "Código do grupo (agrupador estável)", grupo_pesq: "Códigos dos integrantes do grupo, separados por |", papel: "Papel do grupo (acusação, defesa, júri)",
          avaliador_pesq: "Código de quem avaliou", avaliado_pesq: "Código de quem foi avaliado (colega do mesmo grupo)",
          preparacao: "Preparação (0 a 5)", atuacao: "Atuação (0 a 5)", colaboracao: "Colaboração (0 a 5)", media_0_10: "Média dos três critérios, em 0 a 10",
        };
        if (incluirTexto) colsPares.comentario = "Comentário (texto limpo)";
        const tPares = novaTabela(colsPares);
        // deno-lint-ignore no-explicit-any
        const pareadas = await emBlocos(db, "mock_trial_peer_evaluations", "group_id", grupos.map((g: any) => g.id));
        for (const p of pareadas) {
          const membros = porGrupo.get(p.group_id) || [];
          if (!incluiAtividade("juri_pares", p.created_at, membros)) continue;
          const m = (Number(p.preparacao_score) + Number(p.atuacao_score) + Number(p.colaboracao_score)) / 3;
          addLinha(tPares, {
            avaliacao_id: p.id, sessao_id: sessaoDoCaso.get(p.case_id) ?? "", grupo_cod: await grupoCod(p.group_id), grupo_pesq: (await Promise.all(membros.map(pseudo))).join("|"), papel: p.role,
            avaliador_pesq: await pseudo(p.evaluator_email), avaliado_pesq: await pseudo(p.evaluatee_email),
            preparacao: p.preparacao_score, atuacao: p.atuacao_score, colaboracao: p.colaboracao_score, media_0_10: Math.round(m * 2 * 100) / 100,
            comentario: incluirTexto ? texto(p.comentario) : undefined,
          });
        }
        tabelas.juri_pares = tPares;

        // Argumentos escritos nos formulários do Júri (uma linha por resposta longa de campo). O texto só sai com "texto limpo".
        const { data: livroArg } = await db.from("research_codebooks").select("id, version").eq("project_id", projectId).eq("scope", "argumentos").order("version", { ascending: false }).limit(1).maybeSingle();
        // deno-lint-ignore no-explicit-any
        const codsArg = livroArg ? await emBlocos(db, "research_codings", "session_id", sessoesDosCasos.map((s: any) => s.id), "message_id, code_id, source, codebook_id") : [];
        const codDe = (unidade: string, fonte: string) => codsArg.find((c: any) => c.codebook_id === livroArg?.id && c.message_id === unidade && c.source === fonte)?.code_id;
        const colsArg: Record<string, string> = {
          unidade_id: "Id da unidade (resposta + campo)", resposta_id: "Id da resposta do formulário", sessao_id: "Sessão do júri (liga com juri_avaliacoes)", grupo_cod: "Código do grupo (agrupador estável)", grupo_pesq: "Códigos dos integrantes do grupo, separados por |",
          papel: "Papel do grupo (acusação, defesa, júri)", formulario: "Título do formulário", campo: "Pergunta do formulário", caracteres: "Tamanho do texto (caracteres)", enviada_em: "Horário",
          codigo_ia: "Código da IA no livro de argumentos", codigo_humano: "Código do revisor humano (só nas unidades revisadas)", livro_versao: "Versão do livro de códigos",
        };
        if (incluirTexto) colsArg.texto = "Texto escrito pelo aluno (limpo)";
        const tArg = novaTabela(colsArg);
        // deno-lint-ignore no-explicit-any
        for (const sessao of sessoesDosCasos.map((s: any) => s.id as string)) {
          for (const u of await unidadesDaSessao(db, sessao)) {
            const membros = porGrupo.get(u.group_id) || [];
            if (!incluiAtividade("juri_argumentos", u.enviada_em, membros)) continue;
            addLinha(tArg, {
              unidade_id: u.unidade_id, resposta_id: u.response_id, sessao_id: u.session_id, grupo_cod: await grupoCod(u.group_id), grupo_pesq: (await Promise.all(membros.map(pseudo))).join("|"), papel: u.papel,
              formulario: u.formulario, campo: u.campo, caracteres: u.texto.length, enviada_em: u.enviada_em,
              codigo_ia: codDe(u.unidade_id, "ia"), codigo_humano: codDe(u.unidade_id, "humano"), livro_versao: livroArg?.version, texto: incluirTexto ? texto(u.texto) : undefined,
            });
          }
        }
        tabelas.juri_argumentos = tArg;
      }
    }

    // ---- Provas (confiança por item e acerto) ---------------------------------------------------------------------------
    {
      const cls = classesDo("prova");
      if (cls.length) {
        const exs = await emBlocos(db, "exams", "class_id", cls, "id, class_id, proctoring_config");
        // deno-lint-ignore no-explicit-any
        const pubs = exs.length ? await emBlocos(db, "exam_publications", "exam_id", exs.map((e: any) => e.id), "id, exam_id") : [];
        // deno-lint-ignore no-explicit-any
        const examDaPub = new Map(pubs.map((p: any) => [p.id, p.exam_id]));
        // deno-lint-ignore no-explicit-any
        const pediuConfianca = new Map(exs.map((e: any) => [e.id, e.proctoring_config?.askConfidence === true]));
        // deno-lint-ignore no-explicit-any
        const sess = pubs.length ? await emBlocos(db, "exam_sessions", "publication_id", pubs.map((p: any) => p.id), "id, publication_id, student_email, status, started_at, finished_at, total_score, max_score") : [];
        const tSes = novaTabela({
          sessao_id: "Id da sessão da prova", prova_id: "Id da prova", id_pesq: "Código do aluno", situacao: "Situação da sessão (submitted, in_progress...)",
          iniciou_em: "Início", finalizou_em: "Fim", nota_total: "Pontos obtidos na prova", nota_maxima: "Pontos possíveis", pediu_confianca: "A prova pediu a confiança por item",
        });
        const incl: { id: string; exam: string }[] = [];
        for (const s of sess) {
          const email = norm(s.student_email);
          if (!incluiAtividade("prova", s.finished_at || s.started_at, [email])) continue;
          const exam = examDaPub.get(s.publication_id) as string;
          incl.push({ id: s.id, exam });
          pesqDaSessao.set(s.id, await pseudo(email));
          addLinha(tSes, {
            sessao_id: s.id, prova_id: exam, id_pesq: await pseudo(email), situacao: s.status, iniciou_em: s.started_at, finalizou_em: s.finished_at,
            nota_total: s.total_score, nota_maxima: s.max_score, pediu_confianca: pediuConfianca.get(exam) ?? false,
          });
        }
        tabelas.provas_sessoes = tSes;
        if (incl.length) {
          const ans = await emBlocos(db, "student_answers", "session_id", incl.map((x) => x.id), "id, session_id, question_id, answer_text, answer_json, is_correct, points_earned, max_points, created_at, ai_score, teacher_score, grading_status");
          // deno-lint-ignore no-explicit-any
          const qs = await emBlocos(db, "question_bank", "id", [...new Set<string>(ans.map((a: any) => a.question_id))], "id, type");
          // deno-lint-ignore no-explicit-any
          const tipoDe = new Map(qs.map((q: any) => [q.id, q.type]));
          const exDe = new Map(incl.map((x) => [x.id, x.exam]));
          const colsR: Record<string, string> = {
            resposta_id: "Id", sessao_id: "Sessão da prova", prova_id: "Prova", questao_id: "Questão do banco", tipo: "Tipo da questão",
            correta: "Acerto (vazio se ainda não corrigida ou corrigida à mão)", pontos: "Pontos obtidos", pontos_max: "Pontos possíveis",
            nota_ia: "Nota da IA na própria resposta (dissertativa; vazia no braço cego até a revelação)", nota_docente: "Nota do docente (dissertativa)", situacao_correcao: "Situação da correção (pending, ai_blind, ai_assist, ai_graded, reviewed...)",
            confianca: "Confiança marcada pelo aluno: 1 pouca, 2 média, 3 muita. Vazio se a prova não pediu ou a questão não é objetiva",
            registrada_em: "Primeiro registro da resposta",
          };
          if (incluirTexto) colsR.resposta_texto = "Resposta escrita (texto limpo)";
          const tR = novaTabela(colsR);
          for (const a of ans) {
            const c = Number(a.answer_json?.confidence);
            addLinha(tR, {
              resposta_id: a.id, sessao_id: a.session_id, prova_id: exDe.get(a.session_id), questao_id: a.question_id, tipo: tipoDe.get(a.question_id) ?? "",
              correta: a.is_correct, pontos: a.points_earned, pontos_max: a.max_points, confianca: c === 1 || c === 2 || c === 3 ? c : "",
              registrada_em: a.created_at, resposta_texto: incluirTexto ? texto(a.answer_text) : undefined,
              nota_ia: a.ai_score, nota_docente: a.teacher_score, situacao_correcao: a.grading_status,
            });
            if (tipoDe.get(a.question_id) === "open_ended") {
              incluidos.set(`student_answers:${a.id}`, { modulo: "prova", id_pesq: pesqDaSessao.get(a.session_id) || "" });
              pontosMaxDe.set(a.id, Number(a.max_points) || 0);
            }
          }
          tabelas.provas_respostas = tR;
        }
      }
    }

    if (pontosMaxDe.size) refsIa.push({ modulo: "prova", ids: [...pontosMaxDe.keys()] });

    // ---- Experimentos de correção e de feedback (lotes 1 a 5) ------------------------------------------------------------
    {
      const { data: exps } = await db.from("research_experiments").select("id, module, kind, arms").eq("project_id", projectId);
      if (exps?.length) {
        // deno-lint-ignore no-explicit-any
        const kindDe = new Map<string, string>(exps.map((e: any) => [e.id, e.kind]));
        // deno-lint-ignore no-explicit-any
        const sorts = await emBlocos(db, "research_sorteios", "experiment_id", exps.map((e: any) => e.id));
        // deno-lint-ignore no-explicit-any
        const corrs = sorts.length ? await emBlocos(db, "research_correcoes", "sorteio_id", sorts.map((s: any) => s.id)) : [];
        const { data: cors } = await db.from("research_corretores").select("id, created_at").eq("project_id", projectId).order("created_at");
        // deno-lint-ignore no-explicit-any
        const codCor = new Map<string, string>((cors || []).map((c: any, i: number) => [c.id, `C${i + 1}`]));
        const REF_TABELA: Record<string, string> = { prova: "student_answers", soap: "soap_responses", recon: "reconciliation_responses", doc: "documentation_v2_respostas" };
        const MOD_IA: Record<string, string> = { prova: "prova", soap: "soap_v2", recon: "recon_v2", doc: "doc_v2" };

        // ---- correção (provas e cadeia) ----
        // deno-lint-ignore no-explicit-any
        const sortCorr = sorts.filter((s: any) => kindDe.get(s.experiment_id) === "correcao" && incluidos.has(`${s.ref_table}:${s.ref_id}`));
        if (sortCorr.length) {
          // deno-lint-ignore no-explicit-any
          const aiOut = await emBlocos(db, "ai_outputs", "ref_id", sortCorr.map((s: any) => s.ref_id));
          // Primeira sugestão da IA (a original), por registro
          // deno-lint-ignore no-explicit-any
          const original = (s: any): number | null => {
            // deno-lint-ignore no-explicit-any
            const o = aiOut.filter((x: any) => x.ref_id === s.ref_id && x.module === MOD_IA[s.module]).sort((a: any, c: any) => String(a.created_at).localeCompare(String(c.created_at)))[0];
            if (!o) return null;
            if (s.module === "prova") { const v = Number(o.output?.score); return Number.isFinite(v) ? v : null; }
            if (o.output?._nota != null && Number.isFinite(Number(o.output._nota))) return Number(o.output._nota);
            return s.module === "doc" ? notaIaDeSaida(o.output, o.rubric) : null;
          };
          const tCor = novaTabela({
            modulo: "prova, soap, recon ou doc", ref_id: "Id do registro corrigido", id_pesq: "Código do aluno ou da dupla", braco: "cego (corrigiu sem ver a IA) ou assistido (viu a IA)",
            origem: "sorteio, ou subamostra (subamostra comum, sempre cega e sem posição de bloco)", papel: "principal (o docente da turma) ou segundo (corretor por link)",
            avaliador: "Código do avaliador (D = docente, C = corretor por link; sem identificar a pessoa)", aberta_em: "Quando abriu a correção", nota_antes_ia: "Nota dada antes de ver a IA (só braço cego)",
            nota_antes_em: "Quando gravou a nota antes da IA", revelada_em: "Quando a IA foi revelada (braço cego)", espiou: "Tentou ver a IA antes de gravar a nota", nota_final: "Nota final confirmada",
            confirmada_em: "Quando confirmou", nota_ia_original: "Primeira sugestão da IA (preservada em ai_outputs)", escala: "0-10 (cadeia) ou pontos (provas, ver pontos_max)", pontos_max: "Pontos possíveis (só provas)",
            criterios_antes: "Pontuação por critério antes da IA (JSON; cadeia)", criterios_final: "Pontuação por critério final (JSON; cadeia)",
          });
          // deno-lint-ignore no-explicit-any
          const sortPorId = new Map<string, any>(sortCorr.map((s: any) => [s.id, s]));
          // deno-lint-ignore no-explicit-any
          const corrDoSorteio = new Map<string, any[]>();
          for (const c of corrs) {
            if (!sortPorId.has(c.sorteio_id)) continue;
            (corrDoSorteio.get(c.sorteio_id) || corrDoSorteio.set(c.sorteio_id, []).get(c.sorteio_id)!).push(c);
          }
          const tPd = novaTabela({
            modulo: "prova, soap, recon ou doc", ref_id: "Id do registro", id_pesq: "Código do aluno ou da dupla", braco_principal: "Braço do docente principal (cego ou assistido)",
            subamostra: "Registro da subamostra comum (corrigido sempre às cegas)", nota_docente1: "Nota final do docente principal", nota_docente1_antes_ia: "Nota do docente principal antes de ver a IA (se cego)",
            nota_docente2: "Nota do segundo corretor (sempre às cegas)", escala: "Mesma escala de nota_docente1 (0-10 na cadeia; pontos nas provas)", pontos_max: "Pontos possíveis (só provas)",
          });
          // deno-lint-ignore no-explicit-any
          for (const s of sortCorr as any[]) {
            const info = incluidos.get(`${s.ref_table}:${s.ref_id}`)!;
            const lista = corrDoSorteio.get(s.id) || [];
            // deno-lint-ignore no-explicit-any
            const principal = lista.find((c: any) => c.role === "principal");
            // deno-lint-ignore no-explicit-any
            const segundo = lista.find((c: any) => c.role === "segundo");
            const pmax = s.module === "prova" ? (pontosMaxDe.get(s.ref_id) ?? null) : null;
            const orig = original(s);
            for (const c of lista) {
              addLinha(tCor, {
                modulo: s.module, ref_id: s.ref_id, id_pesq: info.id_pesq, braco: c.role === "segundo" ? "cego" : s.arm, origem: s.origem, papel: c.role,
                avaliador: c.role === "segundo" ? (codCor.get(c.corretor_id) || "C") : `D${(await pseudo(`docente:${c.grader_user_id}`)).slice(0, 6)}`,
                aberta_em: c.opened_at, nota_antes_ia: c.nota_antes_ia, nota_antes_em: c.nota_antes_em, revelada_em: c.revealed_at, espiou: c.peeked,
                nota_final: c.nota_final, confirmada_em: c.confirmed_at, nota_ia_original: orig, escala: s.module === "prova" ? "pontos" : "0-10", pontos_max: pmax,
                criterios_antes: c.detalhe_antes ? JSON.stringify(c.detalhe_antes) : "", criterios_final: c.detalhe_final ? JSON.stringify(c.detalhe_final) : "",
              });
            }
            if (principal?.nota_final != null && segundo?.nota_final != null) {
              addLinha(tPd, {
                modulo: s.module, ref_id: s.ref_id, id_pesq: info.id_pesq, braco_principal: s.arm, subamostra: s.origem === "subamostra",
                nota_docente1: principal.nota_final, nota_docente1_antes_ia: principal.nota_antes_ia, nota_docente2: segundo.nota_final,
                escala: s.module === "prova" ? "pontos" : "0-10", pontos_max: pmax,
              });
            }
            // Pares IA x docente: braço e nota antes da IA acompanham o par (nas provas o par nasce aqui, normalizado para 0 a 10)
            if (s.module === "prova") {
              if (principal?.nota_final != null && orig != null && pmax) {
                paresIa.push({
                  modulo: "prova", ref_id: s.ref_id, id_pesq: info.id_pesq, nota_ia: Math.round((orig / pmax) * 1000) / 100, nota_humana: Math.round((Number(principal.nota_final) / pmax) * 1000) / 100,
                  ajustada_pelo_docente: Number(principal.nota_final) !== Number(orig), escala: "0-10 (pontos normalizados)", braco: s.arm,
                  nota_docente_antes_ia: principal.nota_antes_ia != null ? Math.round((Number(principal.nota_antes_ia) / pmax) * 1000) / 100 : null, subamostra: s.origem === "subamostra",
                });
              }
            } else {
              const par = paresIa.find((p: any) => p.modulo === s.module && p.ref_id === s.ref_id) as Record<string, unknown> | undefined;
              if (par) { par.braco = s.arm; par.nota_docente_antes_ia = principal?.nota_antes_ia ?? null; par.subamostra = s.origem === "subamostra"; }
            }
          }
          tabelas.correcoes = tCor;
          tabelas.pares_docente_docente = tPd;
        }

        // ---- feedback da anamnese (E6) ----
        // deno-lint-ignore no-explicit-any
        const sortFb = sorts.filter((s: any) => kindDe.get(s.experiment_id) === "feedback" && s.ref_table === "simulation_rounds");
        if (sortFb.length) {
          // deno-lint-ignore no-explicit-any
          const rodIds = sortFb.map((s: any) => s.ref_id);
          const rodadas = await emBlocos(db, "simulation_rounds", "id", rodIds, "id, room_id, created_at");
          const atrib = await emBlocos(db, "simulation_round_assignments", "round_id", rodIds, "round_id, participant_id, assigned_role");
          // deno-lint-ignore no-explicit-any
          const partes = await emBlocos(db, "simulation_participants", "id", [...new Set<string>(atrib.map((a: any) => a.participant_id))], "id, student_email");
          // deno-lint-ignore no-explicit-any
          const emailDe = new Map<string, string>(partes.map((p: any) => [p.id, norm(p.student_email)]));
          // deno-lint-ignore no-explicit-any
          const profDa = new Map<string, string>(atrib.filter((a: any) => a.assigned_role === "professional").map((a: any) => [a.round_id, emailDe.get(a.participant_id) || ""]));
          // deno-lint-ignore no-explicit-any
          const rodDe = new Map<string, any>(rodadas.map((r: any) => [r.id, r]));
          const forms = await emBlocos(db, "simulation_forms", "room_id", [...new Set<string>(rodadas.map((r: any) => r.room_id))], "id, form_type");
          // deno-lint-ignore no-explicit-any
          const formProf = new Set<string>(forms.filter((f: any) => f.form_type === "professor_eval").map((f: any) => f.id));
          const respProf = await emBlocos(db, "simulation_responses", "round_id", rodIds, "round_id, form_id, answers_json");
          // deno-lint-ignore no-explicit-any
          const finalDe = new Map<string, string>(respProf.filter((r: any) => formProf.has(r.form_id)).map((r: any) => [r.round_id, String(r.answers_json?._feedback || "")]));
          const saidas = await emBlocos(db, "ai_outputs", "ref_id", rodIds);
          // deno-lint-ignore no-explicit-any
          const fbSaidas = saidas.filter((o: any) => o.module === "anamnese_feedback").sort((a: any, c: any) => String(c.created_at).localeCompare(String(a.created_at)));

          const palavras = (t: string) => new Set(t.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").split(/[^a-z0-9]+/).filter((w) => w.length > 2));
          const tFb = novaTabela({
            rodada_id: "Id da rodada (um aluno-profissional por rodada)", id_pesq: "Código do aluno-profissional", braco: "IA sorteada para escrever o feedback (anthropic ou google)",
            provedor: "Provedor que de fato respondeu", modelo: "Modelo", tentativas: "Quantas vezes o professor pediu o texto à IA nesta rodada",
            palavras_ia: "Palavras do texto bruto da IA", palavras_final: "Palavras do texto final do professor", palavras_mantidas: "Proporção das palavras distintas do texto da IA que seguem no texto final (1 = não mexeu; 0 = reescreveu tudo)",
            ...(incluirTexto ? { texto_ia: "Texto bruto da IA (limpo)", texto_final: "Texto final do professor (limpo)" } : {}),
          });
          const rodIncl = new Map<string, string>();
          // deno-lint-ignore no-explicit-any
          for (const s of sortFb as any[]) {
            const email = profDa.get(s.ref_id) || "";
            const rod = rodDe.get(s.ref_id);
            if (!email || !incluiAtividade("anamnese", rod?.created_at ?? null, [email])) continue;
            // deno-lint-ignore no-explicit-any
            const todas = fbSaidas.filter((o: any) => o.ref_id === s.ref_id);
            const o = todas[0];
            if (!o) continue;
            const idp = await pseudo(email);
            rodIncl.set(s.id, s.ref_id);
            const ia = String(o.output?.feedback || ""), fin = finalDe.get(s.ref_id) || "";
            const wi = palavras(ia), wf = palavras(fin);
            const mantidas = wi.size ? [...wi].filter((w) => wf.has(w)).length / wi.size : null;
            addLinha(tFb, {
              rodada_id: s.ref_id, id_pesq: idp, braco: s.arm, provedor: o.provider ?? "", modelo: o.model ?? "", tentativas: todas.length,
              palavras_ia: ia.split(/\s+/).filter(Boolean).length, palavras_final: fin.split(/\s+/).filter(Boolean).length,
              palavras_mantidas: mantidas === null ? "" : Math.round(mantidas * 1000) / 1000,
              texto_ia: incluirTexto ? texto(ia) : undefined, texto_final: incluirTexto ? texto(fin) : undefined,
            });
          }
          tabelas.feedback_ia = tFb;
          refsIa.push({ modulo: "anamnese_feedback", ids: [...rodIncl.values()] });

          // avaliação cega por dois avaliadores
          const { data: avs } = await db.from("research_avaliacoes_feedback").select("*").eq("project_id", projectId);
          const tAv = novaTabela({
            rodada_id: "Id da rodada avaliada", braco: "IA que escreveu o texto (o avaliador não sabia)", avaliador: "Código do avaliador (C1, C2...)",
            fidelidade: "Fidelidade às anotações do professor (1 a 5)", ausencias: "Ausências específicas do caso, conferidas com o roteiro (1 a 5)", invencao: "nenhuma, leve ou grave", tom: "Tom (1 a 5)",
            ...(incluirTexto ? { comentario: "Comentário (limpo)" } : {}),
          });
          // deno-lint-ignore no-explicit-any
          const sortFbPorId = new Map<string, any>(sortFb.map((s: any) => [s.id, s]));
          for (const a of avs || []) {
            const rod = rodIncl.get(a.sorteio_id);
            if (!rod) continue;
            addLinha(tAv, { rodada_id: rod, braco: sortFbPorId.get(a.sorteio_id)?.arm, avaliador: codCor.get(a.corretor_id) || "C", fidelidade: a.fidelidade, ausencias: a.ausencias, invencao: a.invencao, tom: a.tom, comentario: incluirTexto ? texto(a.comentario) : undefined });
          }
          tabelas.feedback_avaliacoes = tAv;

          // percepção do aluno
          const { data: pcs } = await db.from("research_percepcao_feedback").select("*").eq("project_id", projectId);
          const tPc = novaTabela({
            rodada_id: "Id da rodada do aluno-profissional", id_pesq: "Código do aluno", braco: "IA que escreveu o feedback (o aluno não sabia)",
            descreveu: "O feedback descreveu bem o meu atendimento (1 a 5)", util: "Apontou melhorias concretas e úteis (1 a 5)", justo: "Pareceu justo (1 a 5)",
            motivou: "O tom me motivou a continuar praticando (1 a 5)", mudaria: "Vou mudar algo na próxima consulta por causa dele (1 a 5)",
            ...(incluirTexto ? { comentario: "Comentário (limpo)" } : {}),
          });
          for (const p of pcs || []) {
            const rod = rodIncl.get(p.sorteio_id);
            if (!rod || !aceitou(norm(p.student_email))) continue;
            addLinha(tPc, { rodada_id: rod, id_pesq: await pseudo(p.student_email), braco: sortFbPorId.get(p.sorteio_id)?.arm, descreveu: p.descreveu, util: p.util, justo: p.justo, motivou: p.motivou, mudaria: p.mudaria, comentario: incluirTexto ? texto(p.comentario) : undefined });
          }
          tabelas.feedback_percepcao = tPc;
        }
      }
    }

    // ---- Vinheta ética pré/pós (estudo E6) --------------------------------------------------------------------------------
    {
      const { data: vgsRaw } = await db.from("research_vignettes").select("*").eq("project_id", projectId).order("slot");
      const vgs: any[] = vgsRaw || [];
      const slotDe = new Map<string, string>(vgs.map((x) => [x.id, x.slot]));
      if (vgs.length) {
        const { data: vresps } = await db.from("research_vignette_responses").select("*").eq("project_id", projectId).order("submitted_at").limit(20000);
        const { data: vnotas } = await db.from("research_vignette_scores").select("*").eq("project_id", projectId);
        // deno-lint-ignore no-explicit-any
        const nota = (id: string, s: string) => (vnotas || []).find((n: any) => n.response_id === id && n.scorer === s);
        const turmaDoAluno = new Map<string, string>();
        // deno-lint-ignore no-explicit-any
        for (const r of roster as any[]) turmaDoAluno.set(norm(r.student_email), r.class_id);
        const colsV: Record<string, string> = {
          resposta_id: "Id da resposta", id_pesq: "Código do aluno", condicao_turma: "Condição do estudo da turma", momento: "pre (antes) ou pos (depois)",
          vinheta: "Vinheta respondida (A ou B); os textos estão em vinheta.json", ordem: "Ordem cruzada do aluno: AB (A antes, B depois) ou BA",
          decisao: "Opção escolhida (a, b, c...); o texto das opções está em vinheta.json", enviada_em: "Horário",
          nota_ia: "Nota da IA (0 a 10, rubrica fixa, IA cega ao momento e à turma)", nota_ia2: "Nota do segundo juiz (outro provedor, 0 a 10)",
          nota_docente: "Nota do docente (0 a 10), só na subamostra cega", criterios_ia: "Nota da IA por critério (JSON)", provedor_ia: "Provedor da primeira correção", modelo_ia: "Modelo da primeira correção",
          na_subamostra_docente: "A resposta pertence à subamostra do docente",
        };
        if (incluirTexto) colsV.justificativa = "Justificativa escrita (texto limpo)";
        const tV = novaTabela(colsV);
        const idsV: string[] = [];
        for (const r of vresps || []) {
          const email = norm(r.student_email);
          if (!aceitou(email)) { contar(exclusoes, "vinheta", "sem_aceite_ou_revogado"); continue; }
          if (!incluiAtividade("vinheta", r.submitted_at, [email])) continue;
          const ia = nota(r.id, "ia"), ia2 = nota(r.id, "ia2"), doc = nota(r.id, "docente");
          const id = await pseudo(email);
          const ord = await ordemDoAluno(projectId, email);
          idsV.push(r.id);
          if (ia) vnotasIa2.set(r.id, Number(ia.score));
          addLinha(tV, {
            resposta_id: r.id, id_pesq: id, condicao_turma: classes.get(turmaDoAluno.get(email) || "")?.cond, momento: r.moment, vinheta: slotDe.get(r.vignette_id), ordem: `${ord.pre}${ord.pos}`, decisao: r.decision, enviada_em: r.submitted_at,
            nota_ia: ia?.score, nota_ia2: ia2?.score, nota_docente: doc?.score, criterios_ia: ia?.criteria, provedor_ia: ia?.provider, modelo_ia: ia?.model,
            na_subamostra_docente: parseInt(String(r.id).replace(/-/g, "").slice(-6), 16) % 100 < 25, justificativa: incluirTexto ? texto(r.justification) : undefined,
          });
          if (ia && doc) paresIa.push({ modulo: "vinheta", ref_id: r.id, id_pesq: id, nota_ia: ia.score, nota_humana: doc.score, ajustada_pelo_docente: Number(ia.score) !== Number(doc.score), escala: "0-10", subamostra: true });
        }
        tabelas.vinheta_respostas = tV;
        refsIa.push({ modulo: "vinheta", ids: idsV });
        // O texto do caso e das opções não é dado de aluno: vai no pacote junto da rubrica para o método ser reproduzível.
        extrasPacote.vinheta = { vinhetas: vgs.map((vg) => ({ vinheta: vg.slot, titulo: vg.title, caso: vg.scenario, pergunta: vg.question, opcoes: vg.options, pedido_de_justificativa: vg.justification_prompt })), rubrica_versao: RUBRICA_VINHETA_VERSAO, rubrica: RUBRICA_VINHETA };
      }
    }

    // ---- pares IA x humano e registro da IA -----------------------------------------------------------------------------
    const todosRefs = refsIa.flatMap((r) => r.ids);
    const outs = todosRefs.length ? await emBlocos(db, "ai_outputs", "ref_id", todosRefs) : [];
    // doc: a nota da IA vem da resposta bruta e dos critérios guardados
    for (const p of paresIa) {
      // deno-lint-ignore no-explicit-any
      const maisRecente = (filtro: (x: any) => boolean) => outs.filter(filtro).sort((a: any, c: any) => String(c.created_at).localeCompare(String(a.created_at)))[0];
      if (p.modulo === "anamnese" && p.nota_ia == null) {
        // Nota que a IA sugeriu para o registro (campo _nota da saída registrada por resposta). Respostas corrigidas antes disso ficam sem par.
        const o = maisRecente((x) => x.ref_id === p.ref_id && x.module === "anamnese" && x.output?._nota != null);
        p.nota_ia = o ? Number(o.output._nota) : null;
        p.ajustada_pelo_docente = p.nota_ia != null ? Number(p.nota_ia) !== Number(p.nota_humana) : null;
      }
      if (p.modulo === "doc" && p.nota_ia == null) {
        const o = maisRecente((x) => x.ref_id === p.ref_id && x.module === "doc_v2");
        p.nota_ia = o ? notaIaDeSaida(o.output, o.rubric) : null;
        p.ajustada_pelo_docente = p.nota_ia != null ? Number(p.nota_ia) !== Number(p.nota_humana) : null;
      }
      const o = maisRecente((x) => x.ref_id === p.ref_id);
      p.provedor = o?.provider ?? ""; p.modelo = o?.model ?? ""; p.rubrica_versao = o?.rubric_version ?? "";
    }
    const tPares = novaTabela({
      modulo: "vp, anamnese, soap, recon, doc ou prova", ref_id: "Id do registro avaliado", id_pesq: "Código do aluno ou da dupla", nota_ia: "Nota que a IA deu (0 a 10)", nota_humana: "Nota final do docente (0 a 10)",
      braco: "Condição do experimento de correção (cego ou assistido); vazio fora de experimento", nota_docente_antes_ia: "Nota do docente antes de ver a IA (só braço cego)", subamostra: "Registro da subamostra comum (sempre cego)",
      ajustada_pelo_docente: "A nota final difere da nota da IA", escala: "Escala das notas", provedor: "Provedor de IA (anthropic ou google)", modelo: "Modelo de IA", rubrica_versao: "Versão da rubrica",
    });
    for (const p of paresIa) addLinha(tPares, p);
    tabelas.pares_ia_humano = tPares;

    // Segundo juiz: a mesma atividade corrigida pelo outro provedor (nada disso altera notas reais)
    // deno-lint-ignore no-explicit-any
    const dimsIdcg = (o: any) => { const v = ["idcg_empathy", "idcg_active_listening", "idcg_reasoning", "idcg_conduct", "idcg_safety"].map((k) => Number(o?.[k])).filter((n) => !Number.isNaN(n)); return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 100) / 100 : null; };
    const tIa2 = novaTabela({
      modulo: "vp (IDCG, escala 1 a 5), vp_nota (nota final do Paciente Virtual, 0 a 10), anamnese, soap, recon, doc, juri ou juri_painel (0 a 10)", ref_id: "Id do registro avaliado", papel: "Papel avaliado (só no júri)",
      nota_ia1: "Nota da correção original da IA", provedor1: "Provedor da correção original", modelo1: "Modelo da correção original",
      nota_ia2: "Nota do segundo juiz", provedor2: "Provedor do segundo juiz", modelo2: "Modelo do segundo juiz", escala: "Escala das notas",
    });
    // deno-lint-ignore no-explicit-any
    const maisRec = (lista: any[]) => lista.sort((a, c) => String(c.created_at).localeCompare(String(a.created_at)))[0];
    for (const j of outs.filter((x: any) => String(x.module).endsWith("_juiz2"))) {
      const base = String(j.module).replace(/_juiz2$/, "");
      // deno-lint-ignore no-explicit-any
      const orig = maisRec(outs.filter((x: any) => x.ref_id === j.ref_id && x.module === (base === "vp" || base === "vp_nota" ? "vp" : base) && !String(x.module).endsWith("_juiz2") && (base !== "vp" && base !== "vp_nota" || x.function_name === (base === "vp" ? "vp-ai-idcg" : "grade-virtual-patient"))));
      const linhasNotas: { papel: string; n1: number | null; n2: number | null; escala: string }[] = [];
      if (base === "juri" || base === "juri_painel") {
        const papeis = base === "juri" ? ["prosecution", "defense"] : ["jury"];
        for (const papel of papeis) linhasNotas.push({ papel, n1: juriOriginal.get(`${j.ref_id}:${papel}`) ?? null, n2: j.output?._nota?.[papel === "jury" ? "jury" : papel] ?? null, escala: "0-10" });
      } else if (base === "anamnese") {
        const par: any = paresIa.find((p: any) => p.modulo === "anamnese" && p.ref_id === j.ref_id);
        linhasNotas.push({ papel: "", n1: par?.nota_ia ?? null, n2: j.output?._nota ?? null, escala: "0-10" });
      } else if (base === "vp_nota") {
        // Nota final (0 a 10) do Paciente Virtual: a original da IA vem do par IA x docente da sessão.
        const par: any = paresIa.find((p: any) => p.modulo === "vp" && p.ref_id === j.ref_id);
        linhasNotas.push({ papel: "", n1: par?.nota_ia ?? null, n2: j.output?._nota ?? null, escala: "0-10 (nota final)" });
      } else if (base === "vinheta") {
        // deno-lint-ignore no-explicit-any
        const par: any = paresIa.find((p: any) => p.modulo === "vinheta" && p.ref_id === j.ref_id);
        const primeira = (vnotasIa2.get(j.ref_id) ?? null);
        linhasNotas.push({ papel: "", n1: par?.nota_ia ?? primeira, n2: j.output?._nota ?? null, escala: "0-10" });
      } else if (base === "vp") {
        linhasNotas.push({ papel: "", n1: orig ? (orig.output?._nota ?? dimsIdcg(orig.output)) : null, n2: j.output?._nota ?? null, escala: "1-5 (IDCG)" });
      } else {
        const chaveModulo = base === "soap_v2" ? "soap" : base === "recon_v2" ? "recon" : "doc";
        // deno-lint-ignore no-explicit-any
        const par: any = paresIa.find((p: any) => p.modulo === chaveModulo && p.ref_id === j.ref_id);
        linhasNotas.push({ papel: "", n1: par?.nota_ia ?? null, n2: j.output?._nota ?? null, escala: "0-10" });
      }
      for (const l of linhasNotas) {
        if (l.n1 == null || l.n2 == null) continue;
        addLinha(tIa2, { modulo: base === "soap_v2" ? "soap" : base === "recon_v2" ? "recon" : base === "doc_v2" ? "doc" : base, ref_id: j.ref_id, papel: l.papel, nota_ia1: l.n1, provedor1: orig?.provider ?? (base === "soap_v2" || base === "recon_v2" || base === "doc_v2" ? (paresIa.find((p: any) => p.ref_id === j.ref_id) as any)?.provedor : ""), modelo1: orig?.model ?? "", nota_ia2: l.n2, provedor2: j.provider, modelo2: j.model, escala: l.escala });
      }
    }
    tabelas.pares_ia_ia = tIa2;

    const colsIa: Record<string, string> = { modulo: "Módulo", registro_id: "Id do registro", provedor: "Provedor", modelo: "Modelo", reserva: "Motivo da troca para o provedor de reserva", prompt_sha256: "Hash da instrução de sistema", entrada_sha256: "Hash da entrada", rubrica_versao: "Versão da rubrica", latencia_ms: "Latência (ms)", criada_em: "Data" };
    if (incluirTexto) colsIa.saida = "Resposta bruta da IA (texto limpo)";
    const tIa = novaTabela(colsIa);
    for (const o of outs) addLinha(tIa, { modulo: o.module, registro_id: o.ref_id, provedor: o.provider, modelo: o.model, reserva: o.fallback_reason, prompt_sha256: o.prompt_sha256, entrada_sha256: o.input_sha256, rubrica_versao: o.rubric_version, latencia_ms: o.latency_ms, criada_em: o.created_at, saida: incluirTexto ? texto(o.output) : undefined });
    tabelas.ia_registros = tIa;

    // ---- eventos e instrumentos ------------------------------------------------------------------------------------------
    const { data: evs } = await db.from("research_events").select("*").eq("project_id", projectId).order("at").limit(50000);
    const tEv = novaTabela({ id_pesq: "Código do aluno", modulo: "Módulo", evento: "Tipo do passo", em: "Horário", tamanho: "Tamanho (caracteres), nunca o conteúdo", intervalo_ms: "Tempo desde o passo anterior do mesmo aluno no módulo", ref_tipo: "Tipo da referência", ref_id: "Id da referência", detalhe: "Detalhes (JSON)" });
    for (const e of evs || []) {
      const email = norm(e.student_email);
      if (!aceitou(email)) { contar(exclusoes, "eventos", "sem_aceite_ou_revogado"); continue; }
      addLinha(tEv, { id_pesq: await pseudo(email), modulo: e.module, evento: e.event, em: e.at, tamanho: e.size, intervalo_ms: e.gap_ms, ref_tipo: e.ref_type, ref_id: e.ref_id, detalhe: e.meta });
    }
    tabelas.eventos = tEv;

    const { data: instr } = await db.from("research_instruments").select("*").eq("project_id", projectId);
    const { data: irs } = await db.from("research_instrument_responses").select("*").eq("project_id", projectId);
    // deno-lint-ignore no-explicit-any
    const instMap = new Map<string, any>((instr || []).map((i: any) => [i.id, i]));
    const tInst = novaTabela({ id_pesq: "Código do aluno", instrumento: "Chave do instrumento", momento: "pre (antes) ou pos (depois)", item: "Id da afirmação", valor: "Resposta numérica", reverso: "Afirmação de pontuação invertida", respondido_em: "Horário" });
    const tEsc = novaTabela({ id_pesq: "Código do aluno", instrumento: "Chave do instrumento", momento: "pre ou pos", escore: "Escore calculado (SUS: 0 a 100; demais: média dos itens com invertidos refletidos)", respondido_em: "Horário" });
    for (const r of irs || []) {
      const email = norm(r.student_email);
      if (!aceitou(email)) { contar(exclusoes, "instrumentos", "sem_aceite_ou_revogado"); continue; }
      const inst = instMap.get(r.instrument_id);
      const id = await pseudo(email);
      // deno-lint-ignore no-explicit-any
      for (const it of (inst?.items || []) as any[]) addLinha(tInst, { id_pesq: id, instrumento: inst.key, momento: r.moment, item: it.id, valor: r.answers?.[it.id], reverso: !!it.reverse, respondido_em: r.submitted_at });
      addLinha(tEsc, { id_pesq: id, instrumento: inst?.key, momento: r.moment, escore: r.score, respondido_em: r.submitted_at });
    }
    tabelas.instrumentos_respostas = tInst;
    tabelas.instrumentos_escores = tEsc;

    // deno-lint-ignore no-explicit-any
    const instrumentos = (instr || []).map((i: any) => ({ chave: i.key, titulo: i.title, modulo: i.module, momentos: i.moments, itens: i.items, escala: [i.scale_min, i.scale_max], rotulos: i.scale_labels, referencia: i.source, validada: i.validated }));

    return json({
      ok: true,
      projeto: { titulo: proj.title, parecer: proj.cep_number, aprovado_em: proj.cep_approved_at, situacao: proj.status, termo_versao: termo.version },
      gerado_em: new Date().toISOString(),
      incluiu_texto: incluirTexto,
      limpeza_substituicoes: limpador.trocas(),
      alunos: cont,
      exclusoes,
      instrumentos,
      ...extrasPacote,
      turmas: classIds.map((c) => ({ modulos: [...classes.get(c)!.modules], condicao: classes.get(c)!.cond })),
      tabelas,
    });
  } catch (e) {
    console.error("pesquisa-exportar error:", e);
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido" }, 500);
  }
});
