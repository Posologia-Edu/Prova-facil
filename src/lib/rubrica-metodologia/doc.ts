import type { ConteudoRubrica, CriterioRubrica } from "@/components/simulation/RubricaMetodologia";
import { PESO_RUBRICA_V2 } from "@/lib/soap-v2-rubrica";
import { DOC_V2_CRITERIOS, type CriterioDoc } from "@/lib/doc-v2-rubrica";
import { EXTRAS_DISPONIVEIS, ESQUEMAS_EXTRA } from "@/lib/doc-v2-extras";
import { ITENS_REVISAO } from "@/lib/doc-v2-nota";
import { lerAncoras } from "./comum";

const pct = (n: number) => Math.round(n * 100);

const deCriterio = (c: CriterioDoc): CriterioRubrica => {
  const { niveis, naoSeAplica } = lerAncoras(c.ancoras);
  return {
    label: c.label,
    peso: c.peso,
    niveis,
    descricao: niveis ? undefined : c.ancoras,
    naoSeAplica: naoSeAplica ?? (c.allowNa ? "Aceita “não se aplica” quando o caso não pede este item." : undefined),
    condicao: c.requerPaciente ? "Só vale quando a sala usa o paciente virtual de aconselhamento. Sem ele, o critério sai da conta e a nota é recalculada." : undefined,
  };
};

const ids = (...i: string[]) => i;
const pegar = (idsCriterios: string[]) => idsCriterios.map((id) => {
  const c = DOC_V2_CRITERIOS.find((x) => x.id === id);
  if (!c) throw new Error(`Critério ausente na rubrica: ${id}`);
  return deCriterio(c);
});

export const RUBRICA_DOC: ConteudoRubrica = {
  modulo: "Documentação",
  formato: "Em dupla, a partir da conciliação da Reconciliação v2. A dupla produz encaminhamento, registro de intervenção, cartão do paciente e plano. Paciente virtual e documentos extras são opcionais.",
  etapas: [
    {
      n: "D1", titulo: "Preparação", duracao: "antes da aula", quem: "Professor",
      objetivo: "Partir de uma conciliação de referência revisada e decidir o que a sala vai incluir.",
      metodo: "A sala é importada da Reconciliação v2, só com duplas completas. O sistema deriva uma conciliação de referência a partir do caso (a prescrição do serviço mais a ação esperada de cada discrepância) como rascunho; o professor revisa e a torna a referência da sala.",
      professor: ["Importar a sala e revisar a conciliação de referência.", "Decidir se a sala usa o paciente virtual de aconselhamento.", "Ativar os documentos extras desejados e o cronômetro."],
      alunos: ["Nenhuma ação."], evidencia: "Sala com referência revisada e opções definidas.",
      cuidado: "Sem paciente virtual, os dois critérios de aconselhamento saem da conta e a nota é recalculada sobre o que se aplica.",
    },
    {
      n: "D2", titulo: "Os quatro documentos", duracao: "dupla", quem: "Dupla",
      objetivo: "Transformar a conciliação em documentos que cada leitor consegue usar.",
      metodo: "Encaminhamento ao prescritor (SBAR com problemas priorizados, evidência, recomendação e prazo), registro de intervenção (problema, causa, intervenção, a quem, aceitação, desfecho), cartão de medicamentos (grade de horários, o que mudou, o que parar, dose esquecida, sinais de alerta) e plano (metas mensuráveis, monitoramento, retorno). Verificadores determinísticos avisam, sem bloquear.",
      professor: ["Reforçar que cada documento tem um leitor diferente."],
      alunos: ["Redigir os quatro documentos com coerência entre si."], evidencia: "Quatro documentos enviados.",
      cuidado: "A mesma mudança precisa aparecer no encaminhamento, no cartão, no registro e no plano.",
    },
    {
      n: "D3", titulo: "Aconselhamento", duracao: "opcional", quem: "Dupla e paciente virtual",
      objetivo: "Verificar se o paciente entendeu o essencial, e não só se o farmacêutico explicou.",
      metodo: "Conversa com o paciente virtual (até 12 turnos), que tem barreiras escondidas e só as conta se a pergunta for boa, e mensagens-chave que precisa entender. O método é o teach-back: pedir ao paciente que repita com as palavras dele. Na dupla, um conduz e o outro observa com um checklist.",
      professor: ["Escolher a persona e as mensagens-chave."],
      alunos: ["Quem conduz: abre a conversa, descobre barreiras, explica e confere o entendimento.", "Quem observa: preenche o checklist."],
      evidencia: "Conversa, medida de compreensão e checklist do observador.",
      cuidado: "“Entendeu?” não é teach-back. O nível 1 da rubrica descreve exatamente isso.",
    },
    {
      n: "D4", titulo: "Documentos extras", duracao: "opcional", quem: "Dupla",
      objetivo: "Treinar documentos que o farmacêutico escreve na prática além do núcleo.",
      metodo: "Quatro modelos: notificação de reação adversa (VigiMed e escala de Naranjo), notificação de incidente de segurança (NSP), resposta a consulta de informação sobre medicamentos e orientação escrita de dispositivo. Cada documento ativo soma um critério à rubrica e um item à revisão cruzada.",
      professor: ["Ativar só os extras que o caso comporta."], alunos: ["Preencher os extras ativos."], evidencia: "Extras preenchidos.",
      cuidado: "Na notificação de incidente, a descrição relata fatos e fatores do sistema, sem culpar pessoas.",
    },
    {
      n: "D5", titulo: "Revisão cruzada", duracao: "após o envio", quem: "Outra dupla",
      objetivo: "Dar uma segunda leitura antes da nota.",
      metodo: "Anel de revisão: cada dupla revisa a seguinte com um checklist de 8 itens (mais um por extra ativo). Sim vale 1, em parte 0,5 e não 0, o que dá uma nota de 0 a 10. Os itens têm pesos iguais. Entra com 20% na nota de quem recebeu.",
      professor: ["Definir o prazo da revisão."], alunos: ["Revisar os documentos da outra dupla."], evidencia: "Checklist e comentário.",
      cuidado: "Sem revisão recebida, vale só a rubrica.",
    },
    {
      n: "D6", titulo: "Correção", duracao: "IA e professor", quem: "IA e professor",
      objetivo: "Pontuar com critério e achar o que poderia causar dano ao paciente.",
      metodo: "A IA sugere os 10 critérios (menos os de aconselhamento quando não há paciente, mais um por extra), com justificativa e alertas de erros que causariam dano se o documento fosse usado como está. O professor confirma, também em lote. Nota = 80% rubrica + 20% revisão recebida.",
      professor: ["Ler os alertas de dano primeiro.", "Confirmar critério a critério ou em lote."], alunos: ["Aguardar a liberação."], evidencia: "Nota confirmada.",
      cuidado: "Em correção em lote, amostre alguns trabalhos antes de confirmar todos.",
    },
    {
      n: "D7", titulo: "Devolutiva e panorama", duracao: "após a confirmação", quem: "Professor e dupla",
      objetivo: "Devolver a nota e ler a turma inteira.",
      metodo: "O professor libera. A dupla vê nota da rubrica, revisão recebida, nota final, critérios, justificativas e alertas. O panorama da turma mostra o desempenho da turma inteira, para planejar o reforço.",
      professor: ["Liberar a devolutiva.", "Usar o panorama para escolher o reforço."], alunos: ["Ler a devolutiva e a revisão recebida."], evidencia: "Devolutiva liberada e panorama da turma.",
      cuidado: "Este é o último módulo da cadeia: use o panorama para fechar o ciclo.",
    },
  ],
  nota: {
    resumo: "O produto da Documentação é escrito (mais a conversa opcional), então a segunda opinião vem de outra dupla. A IA sugere, o professor confirma.",
    partes: [
      { nome: "Rubrica confirmada", pct: pct(PESO_RUBRICA_V2), detalhe: "escala 0–4 em 10 critérios, soma 10, recalculada sobre os critérios que se aplicam à sala." },
      { nome: "Revisão cruzada", pct: pct(1 - PESO_RUBRICA_V2), detalhe: "checklist de 8 itens de peso igual (Sim, Parcial, Não), mais um por documento extra ativo." },
    ],
    regras: [
      "Sem revisão recebida, a nota final é só a rubrica.",
      "Sem a nota confirmada pelo professor, não existe nota final.",
      "Sem paciente virtual, os critérios de aconselhamento saem da conta. Cada documento extra ativo soma um critério.",
    ],
  },
  instrumentos: [
    {
      id: "rubrica", nome: "Rubrica da Documentação", quem: "IA sugere, professor confirma", escala: "escala 0–4 (0 vale 0%, 4 vale 100%)",
      dominios: [
        { dominio: "Conteúdo fiel e coerente", criterios: pegar(ids("dv-fidelidade", "dv-coerencia")) },
        { dominio: "Os documentos", criterios: pegar(ids("dv-encaminhamento", "dv-intervencao", "dv-cartao", "dv-plano", "dv-formais")) },
        { dominio: "Linguagem", criterios: pegar(ids("dv-linguagem")) },
        { dominio: "Aconselhamento (só com paciente virtual)", criterios: pegar(ids("dv-aconselhamento", "dv-teachback")) },
      ],
    },
    {
      id: "extras", nome: "Critérios dos documentos extras", quem: "Um critério por extra ativo na sala", escala: "escala 0–4 (0 vale 0%, 4 vale 100%)", semSoma: true,
      dominios: [{ dominio: "Documentos extras (opcionais)", criterios: EXTRAS_DISPONIVEIS.map((id) => deCriterio(ESQUEMAS_EXTRA[id].criterio)) }],
    },
    {
      id: "revisao", nome: "Revisão cruzada", quem: "Outra dupla", escala: "Sim, Parcial (metade do peso) ou Não; pesos iguais", semSoma: true,
      dominios: [{ dominio: "Checklist da revisão cruzada", criterios: ITENS_REVISAO.map((i) => ({ label: i.texto, peso: 1 })) }],
    },
  ],
};
