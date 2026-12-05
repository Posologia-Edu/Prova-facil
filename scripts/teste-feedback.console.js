// Teste do botão "Escrever feedback" com as correções reais das suas amostras (Reconciliação e Documentação).
// Cole no console do sistema, logado como professor, e rode:  await __testeFeedback.rodar()
// Cria uma sala de teste temporária, pede o texto à função publicada para cada amostra, mostra na tela e apaga a sala.
(() => {
  const URL_BASE = "https://oeltgtllcxynhoirbfey.supabase.co", CHAVE = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im9lbHRndGxsY3h5bmhvaXJiZmV5Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzEzNTI3ODksImV4cCI6MjA4NjkyODc4OX0.2K1Viz_H-2M16CN0BNft0XKVAsSReYVP9eh4_TivR60";
  const lerSessao = () => {
    const k = Object.keys(localStorage).find((x) => /^sb-.*-auth-token$/.test(x));
    if (!k) throw new Error("Faça login no sistema nesta aba.");
    const s = JSON.parse(localStorage.getItem(k));
    return { token: s.access_token, eu: s.user.id };
  };
  const rest = async (metodo, caminho, corpo) => {
    const { token } = lerSessao();
    const r = await fetch(`${URL_BASE}/rest/v1/${caminho}`, { method: metodo, headers: { apikey: CHAVE, Authorization: `Bearer ${token}`, "Content-Type": "application/json", Prefer: "return=representation" }, body: corpo ? JSON.stringify(corpo) : undefined });
    const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {}
    if (!r.ok) throw new Error(`${metodo} ${caminho.split("?")[0]}: ${j?.message || t || r.status}`);
    return j;
  };
  const escrever = async (corpo) => {
    const { token } = lerSessao();
    const r = await fetch(`${URL_BASE}/functions/v1/write-dupla-feedback`, { method: "POST", headers: { apikey: CHAVE, Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(corpo) });
    return { status: r.status, j: await r.json().catch(() => ({})) };
  };
  const NL = String.fromCharCode(10);
  const amostras = [
    { nome: "Reconciliação, Dupla 1 (7,55)", area: "reconciliation", nota: 7.55, contexto: "Reconciliação medicamentosa em dupla", correcao: [
      "Conduta Farmacêutica: Sua conduta foi incompleta. Embora tenham pontuado a necessidade de orientar o médico sobre a reintrodução dos medicamentos de uso crônico omitidos e a documentação/orientação ao paciente, omitiram a intervenção referente ao Omeprazol. Ao afirmar que se deve 'manter as prescrições', permitiram a manutenção de uma dose dobrada (40 mg) sem indicação clínica. Deveriam ter recomendado a redução do Omeprazol para a dose habitual de 20 mg. (nota 1,25)",
      "Medicamentos prévios: Listaram com precisão todos os medicamentos de uso prévio, incluindo dosagens, posologias e condições de uso. (nota 1,25)",
      "Justificativa Clínica: Acertaram ao justificar a troca do ibuprofeno pelo risco hemorrágico e as adições da heparina/cefazolina pelo contexto cirúrgico, e classificaram a omissão da sertralina e levotiroxina como não intencionais. Faltou aprofundar os impactos clínicos dessas suspensões (síndrome de retirada da sertralina e descompensação tireoidiana). O erro mais expressivo foi classificar a modificação do omeprazol como 'intencional justificada': o aumento para 40 mg não tem respaldo no histórico (não se dobra dose de IBP apenas por haver mais medicamentos prescritos). (nota 1,6)",
      "Medicamentos Prescritos: Transcreveram perfeitamente a prescrição hospitalar atual, com fármacos, doses, vias e intervalos. (nota 1,25)",
      "Tipo de discrepância: Identificaram as principais categorias (omissões da levotiroxina e sertralina, adições da profilaxia e modificação do omeprazol), mas descreveram o histórico do omeprazol como '20 mg 2x ao dia' (no prévio constava 20 mg 1x/dia, dobrando para 40 mg 1x/dia). Dipirona poderia ser registrada separadamente como 'Adicionado' e o ibuprofeno como 'Suspenso'. (nota 2,2)",
    ].join(NL) },
    { nome: "Reconciliação, Dupla 2 (9,75)", area: "reconciliation", nota: 9.75, contexto: "Reconciliação medicamentosa em dupla", correcao: [
      "Medicamentos prévios: identificaram todos (fenitoína 100 mg 3x/dia, ácido fólico 5 mg 1x/dia, sertralina 50 mg 1x/dia) com doses e posologias corretas. (nota 1,25)",
      "Medicamentos prescritos: transcreveram corretamente a prescrição de admissão, com doses, vias e condições de uso. (nota 1,25)",
      "Classificação: apontaram a substituição da fenitoína por levetiracetam, a manutenção do ácido fólico, a suspensão/omissão da sertralina e a adição dos sintomáticos (diazepam, omeprazol, metoclopramida), tudo certo. (nota 2,5)",
      "Justificativa clínica: diferenciaram as discrepâncias intencionais das não intencionais, destacaram a prevenção da síndrome de descontinuação da sertralina e justificaram a troca da fenitoína por levetiracetam (perfil de segurança e interações). (nota 2,5)",
      "Conduta: recomendaram a reintrodução da sertralina, a validação da troca do anticonvulsivante e orientações de adesão e acesso via Componente Especializado. Faltou a conduta de contingência: se o acesso ambulatorial ao levetiracetam não for garantido após a alta, discutir com o médico a volta da fenitoína, pois a paciente já teve crises por falta de medicação e a fenitoína tem acesso mais fácil na rede básica. (nota 2,25)",
    ].join(NL) },
    { nome: "Documentação, Dupla 2 (encaminhamento 2,75 + quadro 4,5)", area: "documentation", nota: 7.25, contexto: "Documentação: ficha de encaminhamento e quadro resumo de medicamentos", correcao: [
      "ENCAMINHAMENTO:",
      "Achados da avaliação: mantiveram AAS e clopidogrel como dupla antiagregação adequada, a suspensão da enoxaparina compatível com o fim da anticoagulação hospitalar e a redução da atorvastatina de 40 para 20 mg com necessidade de estatina de alta intensidade; apontaram a mudança de frequência do metoprolol mantendo 50 mg/dia. Faltou citar o risco de bradicardia e hipotensão com o ajuste do metoprolol e o monitoramento. (nota 1)",
      "Histórico clínico: descreveram homem de 64 anos, internado há 5 dias por IAM com supra de ST, sem complicações, com antiagregantes, anticoagulante, estatina, nitrato e betabloqueador. Não trouxeram as doses hospitalares (atorvastatina 40 mg, metoprolol 25 mg 2x/dia) nem o esquema de alta (AAS 100 mg, clopidogrel 75 mg, isossorbida 20 mg 2x/dia, metoprolol 50 mg 1x/dia). (nota 0,5)",
      "Conduta: propuseram contato com o prescritor para esclarecer a redução da atorvastatina e considerar estatina de alta intensidade, registraram a intervenção e orientaram o paciente. Não mencionaram monitoramento de PA e FC após o ajuste do metoprolol, reforço da adesão à dupla antiagregação com os riscos de abandono, nem retorno à cardiologia em até 30 dias. (nota 0,5)",
      "Motivo do encaminhamento: citaram IAM, a alteração na transição para a alta e a necessidade de reconciliação. Não direcionaram para a Atenção Primária à Saúde nem incluíram o monitoramento de adesão e parâmetros clínicos. (nota 0,75)",
      "QUADRO RESUMO DE MEDICAMENTOS:",
      "AAS, clopidogrel e atorvastatina completos. Na isossorbida a dose veio digitada como '20bmg' e faltou orientar a tomada em intervalos regulares (0,75). No metoprolol o nome veio 'metaprolol', a dose '50' sem mg e faltou indicar o ajuste conforme tolerância (0,75). Total do quadro: 4,5 de 5,0.",
    ].join(NL) },
  ];
  async function rodar() {
    const { eu } = lerSessao();
    const sala = (await rest("POST", "reconciliation_rooms", { user_id: eu, title: "[TESTE-FEEDBACK] sala temporária", status: "active" }))[0];
    const docSala = (await rest("POST", "documentation_rooms", { user_id: eu, title: "[TESTE-FEEDBACK] sala temporária", status: "active" }))[0];
    const saida = [];
    try {
      for (const a of amostras) {
        const r = await escrever({ area: a.area, room_id: a.area === "documentation" ? docSala.id : sala.id, correcao_texto: a.correcao, nota: a.nota, contexto: a.contexto, destinatario: "dupla" });
        saida.push({ amostra: a.nome, status: r.status, avisos: r.j.avisos || [], texto: r.j.feedback || r.j.error });
        console.log(`%c${a.nome}  (HTTP ${r.status}${(r.j.avisos || []).length ? ", avisos: " + r.j.avisos.join("; ") : ""})`, "font-weight:bold");
        console.log(r.j.feedback || r.j.error);
      }
    } finally {
      await rest("DELETE", `reconciliation_rooms?id=eq.${sala.id}`).catch((e) => console.warn(e.message));
      await rest("DELETE", `documentation_rooms?id=eq.${docSala.id}`).catch((e) => console.warn(e.message));
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(saida, null, 2)], { type: "application/json" }));
    a.download = "teste-feedback.json"; document.body.appendChild(a); a.click(); a.remove();
    return saida.map((x) => ({ amostra: x.amostra, status: x.status, avisos: x.avisos.length }));
  }
  window.__testeFeedback = { rodar };
  console.log("Pronto. Rode: await __testeFeedback.rodar()");
})();
