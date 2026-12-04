// FONTE ÚNICA dos critérios da avaliação da anamnese v2 (professor e observador).
// Os modelos de formulário (form-templates/pharmacy-avaliacao-anamnese-v2.ts) e a aba "Rubrica e metodologia" da sala
// leem daqui, então o que o professor consulta nunca diverge do que vale nota. Cada instrumento soma 10.
// O registro escrito tem a sua fonte em anamnese-registro.ts (REGISTRO_CRITERIOS).

export type CriterioProfessor = {
  label: string;
  peso: number;
  /** Os 5 níveis da escala 0–4, na ordem. A frase completa vem depois de "N: ". */
  niveis: [string, string, string, string, string];
};

export type CriterioObservador = {
  label: string;
  peso: number;
  /** Definição de Sim, Parcial e Não, quando o critério pede âncora. */
  descricao?: string;
};

export type DominioProfessor = { dominio: string; criterios: CriterioProfessor[] };
export type DominioObservador = { dominio: string; criterios: CriterioObservador[] };

export const PROFESSOR_V2: DominioProfessor[] = [
  {
    dominio: "Comunicação e vínculo",
    criterios: [
      {
        label: "O aluno criou um ambiente seguro e acolhedor, sem julgamentos, do início ao fim da entrevista?",
        peso: 1.0,
        niveis: [
          "sem acolhimento; postura fria ou de julgamento.",
          "acolheu só na abertura; julgou ou apressou o paciente depois.",
          "acolhedor na maior parte, com momentos de pressa ou julgamento velado.",
          "acolhedor e sem julgamentos do início ao fim.",
          "além disso, o paciente se abriu sobre assuntos delicados (não adesão, chás) sem constrangimento.",
        ],
      },
      {
        label: "O aluno traduziu os termos técnicos para o paciente compreender, sem infantilizá-lo?",
        peso: 0.5,
        niveis: [
          "só jargão, sem traduzir.",
          "usou jargão com frequência; traduziu só quando o paciente não entendeu.",
          "traduziu alguns termos e deixou outros sem explicar.",
          "linguagem acessível durante toda a entrevista.",
          "além disso, adaptou a linguagem ao paciente e confirmou o entendimento dos termos-chave.",
        ],
      },
    ],
  },
  {
    dominio: "Raciocínio clínico e segurança",
    criterios: [
      {
        label: "Ao investigar os sintomas, o aluno fez as conexões corretas (por exemplo, suspeitou que a queixa pudesse ser efeito adverso de algum medicamento)?",
        peso: 1.5,
        niveis: [
          "não relacionou queixa e medicamentos.",
          "perguntou os sintomas sem ligá-los ao tratamento.",
          "levantou uma hipótese isolada e não a investigou.",
          "levantou a hipótese principal e investigou com perguntas dirigidas.",
          "além disso, considerou hipóteses alternativas e usou os achados para guiar a entrevista.",
        ],
      },
      {
        label: "A investigação do uso real dos medicamentos foi minuciosa o bastante para identificar erros de dose, interações ou duplicidades?",
        peso: 1.0,
        niveis: [
          "não investigou o uso real.",
          "perguntou só quais medicamentos usa.",
          "perguntou dose e horário de alguns.",
          "investigou todos (dose, horário, como toma) e percebeu discrepâncias.",
          "além disso, identificou erro de dose, interação ou duplicidade e relacionou ao quadro.",
        ],
      },
      {
        label: "O aluno reconheceu os sinais de alerta do caso e decidiu corretamente sobre encaminhamento?",
        peso: 1.5,
        niveis: [
          "não percebeu os sinais de alerta.",
          "percebeu, mas não investigou nem encaminhou.",
          "investigou, mas a decisão sobre encaminhamento foi inadequada ou tardia.",
          "reconheceu e decidiu adequadamente.",
          "além disso, explicou ao paciente o motivo e as orientações de segurança.",
        ],
      },
      {
        label: "O aluno investigou a adesão ao tratamento?",
        peso: 0.5,
        niveis: [
          "não perguntou sobre adesão.",
          "perguntou de forma genérica (“toma direitinho?”) e aceitou a resposta.",
          "perguntou sem julgar, mas não investigou medicamento por medicamento nem os motivos.",
          "explorou cada medicamento e identificou onde há falha.",
          "além disso, identificou os motivos e relacionou a falha ao problema do paciente.",
        ],
      },
      {
        label: "O aluno investigou o uso de chás, plantas e produtos sem prescrição?",
        peso: 0.5,
        niveis: [
          "não perguntou.",
          "perguntou de passagem e aceitou “não” como resposta.",
          "perguntou de forma geral.",
          "perguntou de forma específica (chás, garrafadas, plantas, suplementos), sem avaliar a relação.",
          "perguntou de forma específica e avaliou a relação com a queixa ou com os medicamentos.",
        ],
      },
      {
        label: "O aluno investigou as barreiras de acesso (custo, deslocamento, disponibilidade) e a relação delas com o tratamento?",
        peso: 0.5,
        niveis: [
          "não perguntou.",
          "perguntou só se consegue comprar.",
          "perguntou sobre um aspecto (custo, deslocamento ou disponibilidade).",
          "investigou custo, deslocamento e disponibilidade.",
          "além disso, relacionou as barreiras às falhas do tratamento.",
        ],
      },
    ],
  },
  {
    dominio: "Síntese e plano",
    criterios: [
      {
        label: "O aluno identificou e priorizou os problemas do paciente, incluindo os relacionados a medicamentos?",
        peso: 1.0,
        niveis: [
          "não identificou problemas.",
          "listou queixas sem relacioná-las a medicamentos.",
          "identificou problemas, incluindo os relacionados a medicamentos, sem priorizar.",
          "identificou os principais e priorizou.",
          "priorizou por risco ao paciente e justificou a ordem.",
        ],
      },
      {
        label: "O plano e as orientações propostas foram coerentes com os problemas identificados?",
        peso: 1.0,
        niveis: [
          "não propôs plano.",
          "propôs ações genéricas, sem relação com os problemas.",
          "propôs ações pertinentes, mas incompletas ou sem responsável e prazo.",
          "plano coerente com os problemas priorizados, com orientações claras.",
          "além disso, adequou o plano à realidade do paciente (acesso, rotina, crenças).",
        ],
      },
      {
        label: "O resumo final foi preciso, englobando os pontos críticos da consulta sem causar alarme?",
        peso: 1.0,
        niveis: [
          "não resumiu.",
          "resumo incompleto ou confuso.",
          "resumiu, mas omitiu pontos críticos ou foi impreciso.",
          "resumo preciso, com os pontos críticos.",
          "além disso, comunicou os pontos críticos com tom calmo e disse o que fazer.",
        ],
      },
    ],
  },
];

export const OBSERVADOR_V2: DominioObservador[] = [
  {
    dominio: "Acolhimento e comunicação",
    criterios: [
      { label: "Acolheu o paciente, confirmou a identidade e cuidou da privacidade", peso: 0.5 },
      { label: "Explicou o objetivo e a duração da entrevista", peso: 0.5 },
      { label: "Usou linguagem acessível, sem jargão", peso: 0.5 },
      { label: "Demonstrou escuta ativa (olhar, acenos, silêncio ativo)", peso: 0.5 },
      { label: "Fez perguntas abertas antes das fechadas", peso: 1.0 },
    ],
  },
  {
    dominio: "Coleta de dados",
    criterios: [
      { label: "Caracterizou a queixa (início, duração, o que piora e melhora, impacto nas atividades)", peso: 0.5 },
      {
        label: "Pediu ou aferiu os parâmetros pertinentes (PA, PA em ortostase, glicemia) e investigou sinais de alerta",
        peso: 1.0,
        descricao: "Sim: pediu ou aferiu os parâmetros pertinentes e investigou sinais de alerta. Parcial: fez só uma das duas coisas. Não: nenhuma.",
      },
      {
        label: "Investigou a farmacoterapia (uso prescrito e uso real) e confirmou os medicamentos por fonte confiável, não por cor ou formato",
        peso: 1.0,
        descricao: "Sim: perguntou o uso prescrito e o real de cada medicamento e confirmou por fonte (receita, embalagem, prontuário). Parcial: investigou só parte dos medicamentos ou não confirmou a fonte. Não: não investigou.",
      },
      { label: "Perguntou sobre chás, plantas e produtos sem prescrição", peso: 0.5 },
      {
        label: "Perguntou sobre adesão e dificuldades com o tratamento, sem julgamento",
        peso: 1.0,
        descricao: "Sim: perguntou sobre o uso de cada medicamento, sem julgar. Parcial: perguntou só de forma geral (“toma direitinho?”). Não: não perguntou.",
      },
      { label: "Perguntou sobre alergias e sobre reações ou desconfortos com medicamentos", peso: 0.5 },
      { label: "Verificou acesso, armazenamento e barreiras para usar os medicamentos", peso: 0.5 },
      { label: "Explorou a perspectiva do paciente (preocupações e expectativas)", peso: 0.5 },
    ],
  },
  {
    dominio: "Fechamento",
    criterios: [
      {
        label: "Resumiu as informações e combinou plano e seguimento",
        peso: 0.5,
        descricao: "Sim: resumiu e combinou o que fazer, quem faz e quando voltar. Parcial: resumiu ou sugeriu ações, sem combinar prazo ou seguimento. Não: não fez.",
      },
      {
        label: "Verificou a compreensão do paciente com as palavras dele",
        peso: 0.5,
        descricao: "Sim: pediu ao paciente que explicasse com as próprias palavras o que combinaram. Parcial: perguntou só “ficou claro?”. Não: não verificou.",
      },
      { label: "Encerramento empático e respeitoso", peso: 0.5 },
    ],
  },
];

/** Texto "0: ... 1: ... 4: ..." que vai no campo de descrição da escala do professor. */
export const ancorasDoProfessor = (c: CriterioProfessor): string => c.niveis.map((n, i) => `${i}: ${n}`).join(" ");
