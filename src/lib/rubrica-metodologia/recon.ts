import type { ConteudoRubrica } from "@/components/simulation/RubricaMetodologia";
import { PESO_RUBRICA_V2 } from "@/lib/soap-v2-rubrica";
import { RECON_V2_CRITERIOS } from "@/lib/recon-v2-rubrica";
import { reconciliationV2PeerTemplate } from "@/lib/form-templates/pharmacy-reconciliation-v2";
import type { FormField } from "@/components/forms/types";
import { agrupar, itensDeRevisao } from "./comum";

const pct = (n: number) => Math.round(n * 100);

export const RUBRICA_RECON: ConteudoRubrica = {
  modulo: "Reconciliação de medicamentos",
  formato: "Em dupla, sobre um caso com dossiê de fontes (admissão, transferência ou alta). A dupla produz a BPMH, a conciliação linha a linha, o SBAR e a lista final.",
  etapas: [
    {
      n: "R1", titulo: "Preparação do caso", duracao: "antes da aula", quem: "Professor",
      objetivo: "Ter um caso cuja correção seja objetiva, com as discrepâncias planejadas.",
      metodo: "O caso nasce das discrepâncias: cada uma tem tipo, intencionalidade, risco, ação esperada e as fontes em que pode ser descoberta. O gabarito é privado e a prescrição do serviço só é entregue ao aluno depois que a BPMH for enviada.",
      professor: ["Gerar o caso com IA ou editar um existente.", "Ler os erros e avisos da validação do caso.", "Definir a transição (admissão, transferência ou alta) e criar a sala com as duplas."],
      alunos: ["Nenhuma ação."], evidencia: "Caso validado e sala pronta.",
      cuidado: "Caso com discrepância mal escrita gera nota injusta. A validação existe para isso.",
    },
    {
      n: "R2", titulo: "BPMH", duracao: "dupla", quem: "Dupla",
      objetivo: "Montar o melhor histórico medicamentoso possível antes de ver a prescrição.",
      metodo: "BPMH como prática de segurança: abrir as fontes do dossiê (relato, caixa, receita, retiradas, sumário, exames), registrar o uso real de cada medicamento, inclusive sem receita, fitoterápicos, chás e uso não oral, cruzar as fontes e sinalizar conflitos. Enviar a BPMH libera a prescrição, o que evita copiar dela.",
      professor: ["Reforçar que o uso real vale mais que a receita."],
      alunos: ["Abrir as fontes, listar os medicamentos e registrar os conflitos entre fontes.", "Enviar a BPMH."],
      evidencia: "BPMH enviada e fontes abertas registradas.",
      cuidado: "A correção compara quantas fontes foram abertas com o total. Fonte não aberta é discrepância não vista.",
    },
    {
      n: "R3", titulo: "Conciliação", duracao: "dupla", quem: "Dupla",
      objetivo: "Comparar BPMH e prescrição linha a linha e julgar cada diferença.",
      metodo: "Para cada medicamento: conduta da prescrição, intencionalidade (intencional documentada, intencional sem documentação, não intencional), potencial de dano (sem dano, leve, moderado, grave) e ação. Depois, os problemas de segurança além da lista: duplicidade, interação, função renal ou hepática, alergia, idoso, alta vigilância. Calculadora de clearance (Cockcroft-Gault) à mão.",
      professor: ["Circular e perguntar “qual é a fonte dessa conclusão?”."],
      alunos: ["Preencher a matriz de conciliação e os problemas de segurança."], evidencia: "Matriz de conciliação preenchida.",
      cuidado: "Não inventar discrepância que não existe também é critério. Discrepância criada sem fonte custa nota.",
    },
    {
      n: "R4", titulo: "Comunicação e fechamento", duracao: "dupla", quem: "Dupla e prescritor virtual",
      objetivo: "Comunicar o risco a quem decide e fechar as pendências.",
      metodo: "SBAR ao prescritor: situação, dado do caso, risco e recomendação com dose e prazo, priorizando o mais grave. Opcionalmente, a dupla conversa com o prescritor virtual (até 8 turnos), que aceita, adia, recusa ou deixa em aberto conforme a persona e os critérios para ceder. Depois, as pendências com a fonte certa para confirmar e, na alta, a lista final com orientação em linguagem simples.",
      professor: ["Dizer se a conversa com o prescritor virtual é obrigatória."],
      alunos: ["Escrever o SBAR, conversar com o prescritor e listar as pendências.", "Entregar a lista final e a orientação (só na alta)."],
      evidencia: "SBAR, desfecho da conversa e lista final.",
      cuidado: "O desfecho do prescritor entra na matriz, mas a nota mede o que a dupla propôs, não se o prescritor cedeu.",
    },
    {
      n: "R5", titulo: "Revisão cruzada e correção", duracao: "após o envio", quem: "Outra dupla, IA, professor",
      objetivo: "Dar uma segunda checagem (double-check) e corrigir com critério.",
      metodo: "Anel de revisão: cada dupla revisa a seguinte, com 8 itens (Sim, Parcial, Não). A correção combina IA e conferência em código: a matriz registra, por discrepância, se a dupla achou, classificou, avaliou o risco e propôs a ação. As discrepâncias críticas em risco ficam destacadas. O professor confirma. Nota = 80% rubrica + 20% revisão recebida.",
      professor: ["Ler a matriz antes dos critérios.", "Olhar primeiro as críticas em risco.", "Confirmar ou ajustar cada critério."],
      alunos: ["Revisar a conciliação da outra dupla."], evidencia: "Matriz de discrepâncias, nota confirmada e revisão.",
      cuidado: "A revisão que a dupla faz vira feedback ao colega e não entra na nota de quem revisa.",
    },
    {
      n: "R6", titulo: "Devolutiva e próximo módulo", duracao: "após a confirmação", quem: "Professor e dupla",
      objetivo: "Devolver o aprendizado e abrir caminho para a Documentação.",
      metodo: "O professor libera e a dupla vê nota final com a composição 80/20, critérios, justificativas, a matriz e a BPMH. Não vê a auditoria do código nem os alertas internos. A sala de Documentação pode ser criada a partir desta, só com as duplas completas.",
      professor: ["Liberar a devolutiva.", "Criar a sala de Documentação a partir da Reconciliação."],
      alunos: ["Ler a matriz e entender o que não viu."], evidencia: "Devolutiva liberada.",
      cuidado: "Só entram na Documentação as duplas que terminaram a Reconciliação.",
    },
  ],
  nota: {
    resumo: "O produto da Reconciliação é só escrito, então a segunda opinião vem de outra dupla. A rubrica de 10 critérios é sugerida pela IA com conferência em código e confirmada pelo professor.",
    partes: [
      { nome: "Rubrica confirmada", pct: pct(PESO_RUBRICA_V2), detalhe: "escala 0–4 em 10 critérios, soma 10." },
      { nome: "Revisão cruzada", pct: pct(1 - PESO_RUBRICA_V2), detalhe: "checklist de 8 itens (Sim, Parcial, Não), soma 10." },
    ],
    regras: [
      "Sem revisão recebida, a nota final é só a rubrica: a dupla não perde nota porque a outra dupla não revisou.",
      "Sem a nota confirmada pelo professor, não existe nota final.",
      "Critério marcado “não se aplica” sai do cálculo (por exemplo, a lista final em admissão e transferência).",
    ],
  },
  instrumentos: [
    {
      id: "rubrica", nome: "Rubrica da Reconciliação", quem: "IA e código sugerem, professor confirma", escala: "escala 0–4 (0 vale 0%, 4 vale 100%)",
      dominios: agrupar(RECON_V2_CRITERIOS, [
        ["BPMH", ["rv-bpmh-completa", "rv-bpmh-fiel"]],
        ["Discrepâncias", ["rv-disc-ident", "rv-disc-classif", "rv-dano"]],
        ["Segurança e condutas", ["rv-seguranca", "rv-condutas"]],
        ["Comunicação e fechamento", ["rv-sbar", "rv-pendencias", "rv-lista-final"]],
      ]),
    },
    {
      id: "revisao", nome: "Revisão cruzada", quem: "Outra dupla", escala: "Sim, Parcial (metade do peso) ou Não",
      dominios: itensDeRevisao(reconciliationV2PeerTemplate.content_json as FormField[], "Checklist da revisão cruzada"),
    },
  ],
};
