// TESTE AUTOMÁTICO DO JÚRI SIMULADO (auditoria de 2026-12-05, lotes 1, 2 e 3) para COLAR NO CONSOLE do navegador,
// já logado como professor em https://provafacil.posologia.app. Usa a sua sessão para criar um júri de teste, roda as
// verificações pelas funções publicadas e apaga tudo no fim. Não mostra nem envia o token a ninguém além do banco do sistema.
// Uso: F12 > Console, cole este arquivo inteiro (na primeira vez o Chrome pede para digitar "allow pasting") e rode:
//   await __testeJuri.rodar()                -> cria, testa, mostra a tabela e apaga o que criou
//   await __testeJuri.rodar({ ia: false })   -> igual, sem a chamada real à IA (1 avaliação, uns centavos)
//   await __testeJuri.apagar()               -> só se algo ficar para trás (os ids ficam salvos neste navegador)
(() => {
  const URL_BASE = "https://oeltgtllcxynhoirbfey.supabase.co", CHAVE = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im9lbHRndGxsY3h5bmhvaXJiZmV5Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzEzNTI3ODksImV4cCI6MjA4NjkyODc4OX0.2K1Viz_H-2M16CN0BNft0XKVAsSReYVP9eh4_TivR60", NOME = "[TESTE-JURI]", LS = "teste-juri-dados";
  const lerSessao = () => {
    const k = Object.keys(localStorage).find((x) => /^sb-.*-auth-token$/.test(x));
    if (!k) throw new Error("Sessão não encontrada: faça login no sistema nesta aba.");
    const s = JSON.parse(localStorage.getItem(k));
    if (!s?.access_token || !s?.user?.id) throw new Error("Sessão inválida: entre de novo no sistema.");
    return { token: s.access_token, eu: s.user.id };
  };
  const rest = async (metodo, caminho, corpo, comoAnonimo = false) => {
    const token = comoAnonimo ? CHAVE : lerSessao().token;
    const r = await fetch(`${URL_BASE}/rest/v1/${caminho}`, {
      method: metodo, headers: { apikey: CHAVE, Authorization: `Bearer ${token}`, "Content-Type": "application/json", Prefer: "return=representation" },
      body: corpo ? JSON.stringify(corpo) : undefined,
    });
    const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {}
    if (!r.ok) throw new Error(`${metodo} ${caminho.split("?")[0]}: ${j?.message || t || r.status}`);
    return j;
  };
  // chamada a uma função de borda: professor (token da sessão) ou "anônimo" (só a chave pública, como o aluno)
  const fn = async (nome, corpo, comoProfessor = false) => {
    const token = comoProfessor ? lerSessao().token : CHAVE;
    const r = await fetch(`${URL_BASE}/functions/v1/${nome}`, {
      method: "POST", headers: { apikey: CHAVE, Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(corpo),
    });
    const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {}
    return { status: r.status, j: j || { raw: t.slice(0, 200) } };
  };

  async function apagar() {
    const bruto = localStorage.getItem(LS);
    if (!bruto) { console.log("Nada para apagar neste navegador."); return; }
    const { trialIds } = JSON.parse(bruto);
    let falhas = 0;
    for (const id of trialIds) {
      try { await rest("DELETE", `mock_trials?id=eq.${id}`); console.log("apagado júri de teste", id); }
      catch (e) { falhas++; console.warn("FALHOU", e.message); }
    }
    if (!falhas) { localStorage.removeItem(LS); console.log("Dados de teste removidos."); }
    else console.warn("Algo não foi apagado; os ids continuam salvos. Rode await __testeJuri.apagar() de novo.");
  }

  async function rodar(opcoes = {}) {
    const comIA = opcoes.ia !== false;
    if (localStorage.getItem(LS)) throw new Error("Sobrou um júri de teste de uma rodada anterior. Rode await __testeJuri.apagar() antes.");
    const { eu } = lerSessao();
    const resultados = [];
    const t = async (grupo, nomeTeste, f) => {
      try {
        const r = await f();
        const ok = r === true || (r && r.ok === true);
        resultados.push({ grupo, teste: nomeTeste, resultado: ok ? "PASSOU" : "FALHOU", detalhe: ok ? (r?.detalhe || "") : (r?.detalhe ?? JSON.stringify(r)) });
      } catch (e) { resultados.push({ grupo, teste: nomeTeste, resultado: "FALHOU", detalhe: e.message }); }
    };
    const ids = { trialIds: [] };
    try {
      // ---------- montagem ----------
      const [jr] = await rest("POST", "mock_trials", { user_id: eu, title: `${NOME} Júri`, status: "active", judge_name: "Juiz Teste Auto" });
      ids.trialIds.push(jr.id); localStorage.setItem(LS, JSON.stringify(ids));
      const cod = jr.access_code;
      const [gA] = await rest("POST", "mock_trial_groups", { mock_trial_id: jr.id, name: "Grupo A (teste)", group_number: 1 });
      const [gB] = await rest("POST", "mock_trial_groups", { mock_trial_id: jr.id, name: "Grupo B (teste)", group_number: 2 });
      const [gC] = await rest("POST", "mock_trial_groups", { mock_trial_id: jr.id, name: "Grupo C (teste)", group_number: 3 });
      const emA = "a1.teste-juri@example.invalid", emB = "b1.teste-juri@example.invalid", emC = "c1.teste-juri@example.invalid";
      await rest("POST", "mock_trial_students", [
        { mock_trial_id: jr.id, group_id: gA.id, student_name: "Aluno A1 (teste)", student_email: emA },
        { mock_trial_id: jr.id, group_id: gA.id, student_name: "Aluno A2 (teste)", student_email: "a2.teste-juri@example.invalid" },
        { mock_trial_id: jr.id, group_id: gB.id, student_name: "Aluno B1 (teste)", student_email: emB },
        { mock_trial_id: jr.id, group_id: gC.id, student_name: "Aluno C1 (teste)", student_email: emC },
      ]);
      const [c1] = await rest("POST", "mock_trial_cases", { mock_trial_id: jr.id, position: 0, case_number: "TESTE-1", title: `${NOME} Caso 1`, process_content: "Processo de teste. O réu prescreveu o antibiótico em 01/03.", generation_status: "ready" });
      const [c2] = await rest("POST", "mock_trial_cases", { mock_trial_id: jr.id, position: 1, case_number: "TESTE-2", title: `${NOME} Caso 2 (sem grupos)`, process_content: "Sem distribuição.", generation_status: "ready" });
      const [c3] = await rest("POST", "mock_trial_cases", { mock_trial_id: jr.id, position: 2, case_number: "TESTE-3", title: `${NOME} Caso 3 (seções)`, process_content: "", generation_status: "skeleton_ready",
        sections_json: [{ id: "s1", key: "relato_fatos", title: "2. Relato dos Fatos", summary: "x", content: "", status: "generating", generating_since: new Date().toISOString(), order: 1, error: null }] });
      await rest("POST", "mock_trial_assignments", [
        { case_id: c1.id, group_id: gA.id, role: "prosecution" },
        { case_id: c1.id, group_id: gB.id, role: "defense" },
        { case_id: c1.id, group_id: gC.id, role: "jury" },
      ]);
      const campo = { id: "q1", type: "textarea", label: "Pergunta 1", required: true };
      const [F1] = await rest("POST", "mock_trial_forms", { mock_trial_id: jr.id, target_role: "prosecution", title: "F1 acusação", fields_json: [campo] });
      const [F3] = await rest("POST", "mock_trial_forms", { mock_trial_id: jr.id, target_role: "prosecution", title: "F3 acusação (duplicidade)", fields_json: [campo] });
      const [F2] = await rest("POST", "mock_trial_forms", { mock_trial_id: jr.id, target_role: "defense", title: "F2 defesa", fields_json: [campo] });
      const [F4] = await rest("POST", "mock_trial_forms", { mock_trial_id: jr.id, target_role: "jury", title: "F4 júri", fields_json: [campo] });
      const esc = (id, label) => ({ id, type: "scale", label, required: true, max_score: 10, scale_max: 10 });
      await rest("POST", "mock_trial_evaluation_forms", { mock_trial_id: jr.id, evaluator_type: "judge", title: "Avaliação do juiz (teste)", fields_json: [esc("rito", "Rito"), esc("postura", "Postura")] });
      const juiz = (corpo) => fn("juri-juiz", { access_code: cod, judge_name: "Juiz Teste Auto", ...corpo });
      const aluno = (corpo) => fn("juri-aluno", { access_code: cod, ...corpo });

      // ---------- LOTE 1 ----------
      await t("Lote 1", "Código de acesso com curinga (%%%%%%) não casa com nenhum júri", async () => {
        const r = await aluno({ action: "verificar", access_code: "%%%%%%", modo: "group", emails: [emA] });
        return r.j.ok === false && r.j.motivo === "juri" ? true : { detalhe: JSON.stringify(r.j) };
      });
      await t("Lote 1", "Cinco chamadas simultâneas do juiz criam UMA sessão só (índice único)", async () => {
        await Promise.all([1, 2, 3, 4, 5].map(() => juiz({ action: "estado", case_id: c2.id })));
        const linhas = await rest("GET", `mock_trial_sessions?case_id=eq.${c2.id}&select=id`);
        return linhas.length === 1 ? true : { detalhe: `${linhas.length} sessões criadas` };
      });
      let sessao1;
      await t("Lote 1", "Juiz inicia a fase da Acusação e o aluno vê a sessão aberta para envio", async () => {
        const r = await juiz({ action: "fase", op: "iniciar", case_id: c1.id, phase_key: "prosecution", duration: 600 });
        sessao1 = r.j.sessao;
        const a = await aluno({ action: "estado", email: emA });
        const s = (a.j.sessoes || []).find((x) => x.id === sessao1?.id);
        return r.j.ok && s?.aberta_para_envio === true ? true : { detalhe: JSON.stringify({ fase: r.j, aluno: s }) };
      });
      await t("Lote 1", "Aluno envia o formulário (1º envio aceito)", async () => {
        const r = await aluno({ action: "enviar", email: emA, form_id: F1.id, session_id: sessao1.id, answers: { q1: "Resposta de teste da acusação" } });
        return r.j.ok === true ? true : { detalhe: JSON.stringify(r.j) };
      });
      await t("Lote 1", "Segundo envio do mesmo grupo é recusado (ja_enviado)", async () => {
        const r = await aluno({ action: "enviar", email: emA, form_id: F1.id, session_id: sessao1.id, answers: { q1: "de novo" } });
        return r.j.ok === false && r.j.motivo === "ja_enviado" ? true : { detalhe: JSON.stringify(r.j) };
      });
      await t("Lote 1", "Três envios simultâneos do mesmo grupo gravam UMA resposta só", async () => {
        await Promise.all([1, 2, 3].map(() => aluno({ action: "enviar", email: emA, form_id: F3.id, session_id: sessao1.id, answers: { q1: "paralelo" } })));
        const linhas = await rest("GET", `mock_trial_responses?form_id=eq.${F3.id}&group_id=eq.${gA.id}&select=id`);
        return linhas.length === 1 ? true : { detalhe: `${linhas.length} respostas gravadas` };
      });
      await t("Lote 1", "Juiz grava a avaliação do grupo", async () => {
        const r = await juiz({ action: "avaliar", case_id: c1.id, group_id: gA.id, score: 8, criteria_json: { rito: 8, postura: 8 }, feedback: "ok" });
        const linhas = await rest("GET", `mock_trial_evaluations?case_id=eq.${c1.id}&group_id=eq.${gA.id}&evaluator_type=eq.judge&select=score`);
        return r.j.ok === true && linhas.length === 1 ? true : { detalhe: JSON.stringify({ r: r.j, linhas }) };
      });
      await t("Lote 1", "Ao Finalizar, a sessão guarda finished_at (SQL do lote 1 rodou)", async () => {
        const r = await juiz({ action: "fase", op: "finalizar", case_id: c1.id });
        const [s] = await rest("GET", `mock_trial_sessions?id=eq.${sessao1.id}&select=status,finished_at`);
        return r.j.ok && s.status === "finished" && s.finished_at ? true : { detalhe: JSON.stringify(s) };
      });
      await t("Lote 1", "Depois do Finalizar o grupo ainda envia (janela de 10 minutos)", async () => {
        const r = await aluno({ action: "enviar", email: emB, form_id: F2.id, session_id: sessao1.id, answers: { q1: "defesa dentro da janela" } });
        return r.j.ok === true ? true : { detalhe: JSON.stringify(r.j) };
      });
      await t("Lote 1", "Passados 10 minutos do Finalizar o envio é recusado", async () => {
        await rest("PATCH", `mock_trial_sessions?id=eq.${sessao1.id}`, { finished_at: new Date(Date.now() - 11 * 60 * 1000).toISOString() });
        const r = await aluno({ action: "enviar", email: emC, form_id: F4.id, session_id: sessao1.id, answers: { q1: "tarde demais" } });
        return r.status === 409 ? true : { detalhe: `HTTP ${r.status} ${JSON.stringify(r.j)}` };
      });
      await t("Lote 1", "Avaliação por IA SEM login é barrada (401), nas duas funções", async () => {
        const a = await fn("grade-mock-trial-jury", { session_id: sessao1.id });
        const b = await fn("grade-mock-trial-jury-panel", { session_id: sessao1.id });
        return a.status === 401 && b.status === 401 ? true : { detalhe: `jury ${a.status}, panel ${b.status}` };
      });
      if (comIA) {
        await t("Lote 1", "Avaliação por IA COM login do professor dono funciona (chama a IA de verdade)", async () => {
          const r = await fn("grade-mock-trial-jury", { session_id: sessao1.id }, true);
          const sc = r.j?.evaluation?.prosecution?.score;
          return r.status === 200 && r.j.ok && typeof sc === "number" ? { ok: true, detalhe: `nota acusação ${sc}, ${r.j.provider}/${r.j.model}` } : { detalhe: `HTTP ${r.status} ${JSON.stringify(r.j).slice(0, 300)}` };
        });
      }
      await t("Lote 1", "Painel do júri por IA com login passa da autenticação (erro esperado: jurado sem envio válido ou nota)", async () => {
        const r = await fn("grade-mock-trial-jury-panel", { session_id: sessao1.id }, true);
        return r.status !== 401 && r.status !== 403 ? { ok: true, detalhe: `HTTP ${r.status} ${JSON.stringify(r.j).slice(0, 120)}` } : { detalhe: `HTTP ${r.status}` };
      });

      // ---------- LOTE 2 ----------
      const novoJob = async (status, minutosParado) => {
        const [j] = await rest("POST", "mock_trial_generation_jobs", { mock_trial_id: jr.id, mode: "create", status, user_id: eu, current_step: "teste", updated_at: new Date(Date.now() - minutosParado * 60 * 1000).toISOString() });
        return j;
      };
      await t("Lote 2", "Geração parada há 10 minutos é dada como travada (expire) e vira 'failed'", async () => {
        const j = await novoJob("generating_section", 10);
        const r = await fn("mock-trial-job", { action: "expire", jobId: j.id }, true);
        const [l] = await rest("GET", `mock_trial_generation_jobs?id=eq.${j.id}&select=status,last_error`);
        return r.j.expired === true && l.status === "failed" ? true : { detalhe: JSON.stringify({ r: r.j, l }) };
      });
      await t("Lote 2", "Geração recente NÃO é dada como travada", async () => {
        const j = await novoJob("planning", 0);
        const r = await fn("mock-trial-job", { action: "expire", jobId: j.id }, true);
        return r.j.expired === false ? true : { detalhe: JSON.stringify(r.j) };
      });
      await t("Lote 2", "Cancelar geração marca 'failed' com o motivo", async () => {
        const j = await novoJob("generating_section", 0);
        const r = await fn("mock-trial-job", { action: "cancel", jobId: j.id }, true);
        const [l] = await rest("GET", `mock_trial_generation_jobs?id=eq.${j.id}&select=status,last_error`);
        return r.j.ok && l.status === "failed" && /Cancelado/.test(l.last_error || "") ? true : { detalhe: JSON.stringify({ r: r.j, l }) };
      });
      await t("Lote 2", "Retomar uma geração que NÃO falhou é recusado (409)", async () => {
        const j = await novoJob("generating_section", 0);
        const r = await fn("mock-trial-job", { action: "resume", jobId: j.id }, true);
        return r.status === 409 ? true : { detalhe: `HTTP ${r.status}` };
      });
      await t("Lote 2", "Controle de geração sem login (401) e com id inexistente (404)", async () => {
        const a = await fn("mock-trial-job", { action: "cancel", jobId: "00000000-0000-0000-0000-000000000000" });
        const b = await fn("mock-trial-job", { action: "cancel", jobId: "00000000-0000-0000-0000-000000000000" }, true);
        return a.status === 401 && b.status === 404 ? true : { detalhe: `sem login ${a.status}, inexistente ${b.status}` };
      });
      await t("Lote 2", "Seção que já está 'gerando' não começa de novo (409)", async () => {
        const r = await fn("mock-trial-section", { caseId: c3.id, sectionKey: "relato_fatos" }, true);
        return r.status === 409 ? true : { detalhe: `HTTP ${r.status} ${JSON.stringify(r.j).slice(0, 150)}` };
      });
      await t("Lote 2", "Reenvio de convites (only_missing): sem login 401; com login do dono passa (caso sem grupos, nada é enviado)", async () => {
        const a = await fn("send-mt-peer-eval-invites", { case_id: c2.id, only_missing: true });
        const b = await fn("send-mt-peer-eval-invites", { case_id: c2.id, only_missing: true }, true);
        return a.status === 401 && b.status === 200 && b.j.reason === "no_assignments" ? true : { detalhe: `sem login ${a.status}; com login ${b.status} ${JSON.stringify(b.j)}` };
      });

      // ---------- LOTE 3 ----------
      await t("Lote 3", "Sem código do juiz gerado, o juiz entra só com o nome (como antes)", async () => {
        const r = await juiz({ action: "estado", case_id: null });
        return r.j.ok === true ? true : { detalhe: JSON.stringify(r.j) };
      });
      await rest("POST", "mock_trial_judge_codes", { mock_trial_id: jr.id, code: "TST234" });
      await t("Lote 3", "Com código gerado: sem código ou com código errado o juiz NÃO entra", async () => {
        const a = await juiz({ action: "estado", case_id: null });
        const b = await juiz({ action: "estado", case_id: null, judge_code: "ERRADO" });
        return a.j.motivo === "codigo" && b.j.motivo === "codigo" ? true : { detalhe: JSON.stringify({ a: a.j, b: b.j }) };
      });
      await t("Lote 3", "Com o código certo (mesmo em minúsculas) o juiz entra", async () => {
        const r = await juiz({ action: "estado", case_id: null, judge_code: "tst234" });
        return r.j.ok === true ? true : { detalhe: JSON.stringify(r.j) };
      });
      await t("Lote 3", "O aluno (chave pública) não consegue LER o código do juiz pela API", async () => {
        let linhas = [];
        try { linhas = await rest("GET", `mock_trial_judge_codes?select=code`, null, true); } catch { linhas = []; }
        return Array.isArray(linhas) && linhas.length === 0 ? true : { detalhe: `vazou ${JSON.stringify(linhas)}` };
      });
    } finally {
      try { await apagar(); } catch (e) { console.warn("Não foi possível apagar tudo:", e.message); }
    }
    console.table(resultados.map((x) => ({ Grupo: x.grupo, Teste: x.teste, Resultado: x.resultado, Detalhe: x.detalhe })));
    const falhas = resultados.filter((x) => x.resultado === "FALHOU");
    console.log(falhas.length ? `${falhas.length} de ${resultados.length} FALHARAM. Copie a tabela e me envie.` : `Tudo certo: ${resultados.length} de ${resultados.length} passaram.`);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(resultados, null, 2)], { type: "application/json" }));
    a.download = "resultado-teste-juri.json"; document.body.appendChild(a); a.click(); a.remove();
    return { total: resultados.length, falhas: falhas.length };
  }

  window.__testeJuri = { rodar, apagar };
  console.log("Pronto. Rode: await __testeJuri.rodar()");
})();
