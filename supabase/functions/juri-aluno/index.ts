// Júri Simulado, lado do ALUNO: entrada, acompanhamento da sessão e envio de formulário.
// O aluno se identifica com o código de acesso do júri (PIN) e o próprio e-mail.
// Ações:
//  - "entrar" / "estado": devolve o que o grupo do aluno pode ver (a tela chama "estado" de tempos em tempos no lugar do realtime).
//  - "verificar": usado na tela de entrada do aluno: diz se o código é de um júri e, no modo grupo, confere que todos os e-mails são do mesmo grupo.
//  - "enviar": grava a resposta do grupo a um formulário do papel dele, uma vez por sessão e formulário.
// Nunca devolve: guia do professor, objetivos de aprendizagem, anotações do juiz, e-mails de outros grupos,
// processos de casos de que o grupo não participa, personagens do lado adversário, formulários de outros papéis.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { adminClient } from "../_shared/auth-guard.ts";
import { registrarEvento } from "../_shared/pesquisa-evento.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const ATIVAS = new Set(["announcement", "prosecution", "defense", "jury_questions", "deliberation", "verdict"]);

// Depois do "Finalizar" do juiz, o grupo ainda pode enviar o formulário por este tempo (o texto digitado não se perde).
const JANELA_APOS_FINALIZAR_MS = 10 * 60 * 1000;
const aceitaEnvio = (s: any) =>
  ATIVAS.has(s.status) ||
  (s.status === "finished" && !!s.finished_at && Date.now() - new Date(s.finished_at).getTime() <= JANELA_APOS_FINALIZAR_MS);

// Escapa os curingas do ilike (% _ \) para que o código digitado seja sempre tratado como texto
const escapaLike = (t: string) => t.replace(/[\\%_]/g, (c) => "\\" + c);

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const { action, access_code, email, form_id, session_id, answers, emails, modo } = await req.json();
    if (!["entrar", "estado", "enviar", "verificar"].includes(action)) return json({ error: "Ação inválida" }, 400);
    if (typeof access_code !== "string" || access_code.trim().length < 4) return json({ error: "Dados incompletos" }, 400);
    if (action !== "verificar" && (typeof email !== "string" || !email.trim())) return json({ error: "Dados incompletos" }, 400);

    const db = adminClient();
    const { data: juris } = await db.from("mock_trials").select("id, title, access_code, status")
      .eq("access_code", access_code.trim()).limit(1);
    let juri = juris?.[0];
    if (!juri) {
      // o código pode ter sido digitado em outra caixa
      const { data: alt } = await db.from("mock_trials").select("id, title, access_code, status").ilike("access_code", escapaLike(access_code.trim())).limit(1);
      juri = alt?.[0];
    }
    if (!juri) return json({ ok: false, motivo: "juri" });

    if (action === "verificar") {
      if (juri.status === "draft") return json({ ok: false, motivo: "rascunho" });
      if (modo !== "group") return json({ ok: true });
      const lista: string[] = (Array.isArray(emails) ? emails : []).filter((e: unknown) => typeof e === "string").map((e: string) => e.trim().toLowerCase()).filter(Boolean).slice(0, 20);
      const { data: gs } = await db.from("mock_trial_groups").select("id, name").eq("mock_trial_id", juri.id);
      if (!gs?.length) return json({ ok: true }); // sem grupos: segue como individual
      const { data: ss } = await db.from("mock_trial_students").select("group_id, student_email, student_name").in("group_id", gs.map((g: any) => g.id));
      const roster = (ss || []).map((s: any) => ({ ...s, email_norm: (s.student_email || "").trim().toLowerCase() }));
      const achado = lista.map((e) => roster.find((s: any) => s.email_norm === e)).find(Boolean);
      if (!achado) return json({ ok: false, motivo: "grupo_nao_encontrado" });
      const doGrupo = roster.filter((s: any) => s.group_id === achado.group_id);
      const set = new Set(doGrupo.map((s: any) => s.email_norm));
      const fora = lista.filter((e) => !set.has(e));
      if (fora.length) return json({ ok: false, motivo: "fora_do_grupo", fora, grupo: gs.find((g: any) => g.id === achado.group_id)?.name || "" });
      return json({
        ok: true, grupo: true,
        emails: doGrupo.map((s: any) => s.email_norm),
        nomes: doGrupo.map((s: any) => s.student_name || ""),
        principal: doGrupo[0]?.student_email || lista[0],
      });
    }

    const { data: grupos } = await db.from("mock_trial_groups").select("id, name, group_number")
      .eq("mock_trial_id", juri.id).order("group_number");
    if (!grupos?.length) return json({ ok: false, motivo: "grupos" });

    const { data: alunos } = await db.from("mock_trial_students").select("id, group_id, student_name, student_email")
      .in("group_id", grupos.map((g: any) => g.id));
    const alvo = email.trim().toLowerCase();
    const eu = (alunos || []).find((s: any) => (s.student_email || "").trim().toLowerCase() === alvo);
    if (!eu) return json({ ok: false, motivo: "email" });

    const meuGrupo = grupos.find((g: any) => g.id === eu.group_id)!;
    const membros = (alunos || []).filter((s: any) => s.group_id === eu.group_id)
      .map((s: any) => ({ email: s.student_email || "", name: s.student_name || "" }));

    const { data: casos } = await db.from("mock_trial_cases")
      .select("id, position, case_number, title, process_content, characters_json")
      .eq("mock_trial_id", juri.id).order("position");
    const casoIds = (casos || []).map((c: any) => c.id);

    const { data: atrib } = casoIds.length
      ? await db.from("mock_trial_assignments").select("case_id, group_id, role").in("case_id", casoIds).eq("group_id", meuGrupo.id)
      : { data: [] as any[] };
    const colsSessao = "id, case_id, status, current_phase_started_at, phase_duration_seconds, is_paused, paused_remaining_seconds";
    let sessoes: any[] = [];
    if (casoIds.length) {
      // finished_at vem do SQL do lote 1; sem a coluna, a janela depois do Finalizar simplesmente não existe
      let r: any = await db.from("mock_trial_sessions").select(`${colsSessao}, finished_at`).in("case_id", casoIds).order("created_at");
      if (r.error) r = await db.from("mock_trial_sessions").select(colsSessao).in("case_id", casoIds).order("created_at");
      sessoes = r.data || [];
    }
    const { data: formularios } = await db.from("mock_trial_forms").select("id, target_role, title, fields_json").eq("mock_trial_id", juri.id);

    const papelDoCaso = (casoId: string) => (atrib || []).find((a: any) => a.case_id === casoId)?.role || null;

    if (action === "enviar") {
      if (typeof form_id !== "string" || typeof session_id !== "string") return json({ error: "Dados incompletos" }, 400);
      if (!answers || typeof answers !== "object" || Array.isArray(answers)) return json({ error: "Respostas inválidas" }, 400);
      if (JSON.stringify(answers).length > 500_000) return json({ error: "Resposta grande demais" }, 413);

      const sessao = (sessoes || []).find((s: any) => s.id === session_id);
      if (!sessao) return json({ error: "Sessão inválida" }, 400);
      const papel = papelDoCaso(sessao.case_id);
      if (!papel) return json({ error: "Seu grupo não participa deste processo" }, 403);
      if (!aceitaEnvio(sessao)) return json({ error: "A sessão não está aberta para envio" }, 409);
      const form = (formularios || []).find((f: any) => f.id === form_id);
      if (!form || form.target_role !== papel) return json({ error: "Formulário inválido para o seu papel" }, 403);

      const { data: ja } = await db.from("mock_trial_responses").select("id")
        .eq("group_id", meuGrupo.id).eq("session_id", session_id).eq("form_id", form_id).limit(1);
      if (ja?.length) return json({ ok: false, motivo: "ja_enviado" });

      const { error } = await db.from("mock_trial_responses").insert({
        form_id, session_id, group_id: meuGrupo.id,
        student_email: eu.student_email, student_name: eu.student_name,
        response_json: { ...answers, __group_members__: membros },
      });
      // duplo clique ou dois colegas ao mesmo tempo: o índice único recusa o segundo
      if (error?.code === "23505") return json({ ok: false, motivo: "ja_enviado" });
      if (error) return json({ error: error.message }, 500);
      await registrarEvento(db, {
        modulo: "juri", salaId: juri.id, email: eu.student_email || "", evento: "enviar", refType: "mock_trial_session", refId: session_id,
        tamanho: JSON.stringify(answers).length, grupoEmails: membros.map((m: any) => m.email).filter(Boolean),
      });
      return json({ ok: true, integrantes: membros.length });
    }

    // entrar / estado
    const casosVisiveis = (casos || []).map((c: any) => {
      const papel = papelDoCaso(c.id);
      const sessao = (sessoes || []).find((s: any) => s.case_id === c.id);
      const ativa = !!sessao && aceitaEnvio(sessao);
      return {
        id: c.id, position: c.position, case_number: c.case_number, title: c.title,
        // o processo só vai para quem participa dele
        process_content: papel ? c.process_content : null,
        // personagens só do lado do grupo e só com a sessão aberta
        characters_json: papel && ativa ? (Array.isArray(c.characters_json) ? c.characters_json : []).filter((ch: any) => ch?.side === papel) : [],
      };
    });

    const participaIds = casosVisiveis.filter((c: any) => papelDoCaso(c.id)).map((c: any) => c.id);
    const { data: imagens } = participaIds.length
      ? await db.from("mock_trial_case_images").select("id, case_id, slug, status, image_url, title, caption").in("case_id", participaIds)
      : { data: [] as any[] };

    const formulariosVisiveis = (formularios || []).filter((f: any) => {
      // só os formulários dos papéis que o grupo tem em algum caso
      return (atrib || []).some((a: any) => a.role === f.target_role);
    });

    const { data: respostas } = await db.from("mock_trial_responses").select("form_id, session_id").eq("group_id", meuGrupo.id);

    return json({
      ok: true,
      juri: { id: juri.id, title: juri.title },
      participante: { name: eu.student_name, email: eu.student_email },
      grupo: { id: meuGrupo.id, name: meuGrupo.name },
      integrantes: membros,
      casos: casosVisiveis,
      atribuicoes: atrib || [],
      sessoes: (sessoes || []).map(({ finished_at, ...resto }: any) => ({ ...resto, aberta_para_envio: aceitaEnvio({ ...resto, finished_at }) })),
      formularios: formulariosVisiveis,
      imagens: imagens || [],
      enviados: (respostas || []).map((r: any) => `${r.session_id}:${r.form_id}`),
    });
  } catch (e) {
    console.error("juri-aluno error:", e);
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido" }, 500);
  }
});
