import type { FormField } from "@/components/forms/types";
import { AI_JURY_CRITERIA, SCORE_BANDS } from "@/lib/mock-trial-rubrics";

/**
 * Templates de critérios de avaliação para Júri Simulado (versão 2).
 * Cada critério é uma escala 0-10 com a régua de quatro níveis na descrição. A nota total é a média dos critérios.
 * Cada avaliador tem uma tarefa só, para a mesma coisa não contar duas vezes:
 *  - Juiz: forma (rito, postura, testemunhas, tempo).
 *  - Professor: o que se viu em plenário (domínio, raciocínio, refutação, comunicação, equipe) e a qualidade global do conteúdo.
 *  - IA: o que está escrito (ver mock-trial-rubrics.ts).
 */

const levels = (a: string, b: string, c: string, d: string) =>
  `${SCORE_BANDS[0].range} ${a} · ${SCORE_BANDS[1].range} ${b} · ${SCORE_BANDS[2].range} ${c} · ${SCORE_BANDS[3].range} ${d}`;

const scaleField = (id: string, label: string, description?: string): FormField => ({
  id,
  type: "scale",
  label,
  description,
  required: true,
  max_score: 10,
  scale_max: 10,
  scale_min_label: "Insuficiente",
  scale_max_label: "Excelente",
});

const commentsField: FormField = {
  id: "comments",
  type: "textarea",
  label: "Observações (opcional)",
  required: false,
};

export const JUDGE_EVALUATION_TEMPLATE: { title: string; fields: FormField[] } = {
  title: "Avaliação do Juiz",
  fields: [
    scaleField("rito", "Respeito ao rito processual", `A equipe seguiu a ordem das falas, os tempos e as regras do júri? ${levels("Ignorou o rito.", "Seguiu em parte, com interrupções.", "Seguiu o rito com falhas pequenas.", "Seguiu o rito sem falhas.")}`),
    scaleField("postura", "Postura e conduta da equipe", `Respeitou o tribunal, os adversários e as testemunhas? ${levels("Condutas desrespeitosas.", "Respeitosa, com deslizes.", "Respeitosa durante toda a sessão.", "Exemplar, e conduziu o debate com elegância.")}`),
    scaleField("testemunhas", "Uso pertinente de testemunhas", `Acionou testemunhas no momento certo e com objetivo definido? ${levels("Não usou ou usou sem objetivo.", "Usou, mas perguntas dispersas.", "Perguntas com objetivo claro.", "Perguntas que construíram a tese e expuseram o ponto fraco do adversário.")}`),
    scaleField("tempo", "Cumprimento do tempo", `Administrou o tempo da fala sem extrapolar nem deixar sobrar? ${levels("Estourou ou deixou a maior parte sem uso.", "Desequilibrou o tempo entre os pontos.", "Dentro do tempo, com ajustes finais.", "Usou o tempo todo de forma equilibrada.")}`),
    { ...commentsField, label: "Observações do Juiz (opcional)" },
  ],
};

export const TEACHER_EVALUATION_TEMPLATE: { title: string; fields: FormField[] } = {
  title: "Avaliação do Professor",
  fields: [
    scaleField("dominio_caso", "Domínio do caso clínico", `Demonstrou conhecer o prontuário, os exames e a linha do tempo, sem consultar o papel o tempo todo? ${levels("Não conhece o caso.", "Conhece o essencial, com erros.", "Conhece bem, com pequenas falhas.", "Domínio completo, inclusive dos detalhes decisivos.")}`),
    scaleField("raciocinio", "Raciocínio clínico em plenário", `Ao responder perguntas e réplicas, o raciocínio clínico se manteve correto? ${levels("Erros clínicos graves.", "Correto em partes.", "Correto e encadeado.", "Correto e adaptado às perguntas inesperadas.")}`),
    scaleField("refutacao", "Refutação em plenário", `Rebateu na hora os pontos da equipe adversária? ${levels("Não rebateu.", "Rebateu o que era fácil.", "Rebateu os principais pontos.", "Rebateu os pontos mais fortes com argumento novo.")}`),
    scaleField("comunicacao", "Comunicação verbal", `Clareza, dicção, tom e capacidade de convencer. ${levels("Difícil de acompanhar.", "Compreensível, com monotonia ou hesitações.", "Clara e organizada.", "Clara, segura e persuasiva.")}`),
    scaleField("trabalho_equipe", "Trabalho em equipe", `Distribuição de papéis, apoio mútuo e sincronia. ${levels("Um aluno carregou o grupo.", "Papéis mal distribuídos.", "Papéis claros e apoio mútuo.", "Fala integrada, cada aluno complementa o outro.")}`),
    scaleField("conteudo_global", "Qualidade global do conteúdo", `Visão geral do conteúdo clínico e jurídico apresentado, independentemente dos itens acima. ${levels("Insuficiente para o nível da turma.", "Abaixo do esperado.", "No nível esperado.", "Acima do esperado.")}`),
    { ...commentsField, label: "Observações do Professor (opcional)" },
  ],
};

/** Nota do professor para o Júri Técnico (mesmos critérios da IA, mesma régua). Não fica no banco: é montado aqui. */
export const JURY_TEACHER_EVALUATION_TEMPLATE: { title: string; fields: FormField[] } = {
  title: "Avaliação do Professor (Júri Técnico)",
  fields: [
    ...AI_JURY_CRITERIA.map((c) =>
      scaleField(
        c.id,
        c.label,
        `${c.description} ${levels(c.levels[0], c.levels[1], c.levels[2], c.levels[3])}`,
      ),
    ),
    { ...commentsField, label: "Observações do Professor (opcional)" },
  ],
};

/** Ids dos formulários da versão 1, para trocar pela versão 2 só quando o professor não os personalizou. */
export const LEGACY_JUDGE_FIELD_IDS = ["rito", "clareza", "postura", "testemunhas", "tempo", "comments"];
export const LEGACY_TEACHER_FIELD_IDS = [
  "dominio_caso", "evidencia", "raciocinio", "argumentacao", "refutacao", "comunicacao", "trabalho_equipe", "coerencia", "comments",
];

/**
 * Calcula nota média (0-10) a partir das respostas de critérios escalares.
 */
export function computeScoreFromCriteria(
  fields: FormField[],
  answers: Record<string, any>
): { score: number; criteria: Record<string, number> } {
  const criteria: Record<string, number> = {};
  let sum = 0;
  let count = 0;
  for (const f of fields) {
    if (f.type === "scale") {
      const v = Number(answers?.[f.id]);
      if (!isNaN(v)) {
        criteria[f.id] = v;
        sum += v;
        count += 1;
      }
    }
  }
  return { score: count > 0 ? Number((sum / count).toFixed(2)) : 0, criteria };
}

export const ROLE_LABELS: Record<string, string> = {
  prosecution: "Acusação",
  defense: "Defesa",
  jury: "Júri Técnico",
};

/**
 * Formulário padrão que o Júri Técnico preenche durante a sessão. A IA e o professor avaliam o júri a partir dele,
 * então ele pede exatamente o que os critérios medem: perguntas, ponderação e veredito fundamentado.
 */
export const JURY_RESPONSE_TEMPLATE: { title: string; fields: FormField[] } = {
  title: "Formulário - Júri",
  fields: [
    { id: "jury_header", type: "section_header", label: "Registro do Júri Técnico", description: "Preencham durante e logo após a sessão. Este registro é o que será avaliado." },
    {
      id: "perguntas",
      type: "textarea",
      label: "Perguntas feitas (ou que fariam) à acusação, à defesa e às testemunhas",
      description: "Escrevam cada pergunta e digam por que ela importa para decidir o caso.",
      required: true,
    },
    {
      id: "fatos_decisivos",
      type: "textarea",
      label: "Quais fatos e provas do processo mais pesaram na decisão?",
      description: "Citem documentos, datas ou falas.",
      required: true,
    },
    {
      id: "pontos_fortes",
      type: "textarea",
      label: "O ponto mais forte da acusação e o ponto mais forte da defesa",
      required: true,
    },
    { id: "veredito", type: "radio", label: "Veredito", options: ["Condenar", "Absolver"], required: true },
    {
      id: "justificativa",
      type: "textarea",
      label: "Justificativa do veredito",
      description: "Expliquem com fatos do processo e respondam ao argumento do lado que perdeu.",
      required: true,
    },
    { id: "duvida", type: "textarea", label: "Que dúvida permaneceu depois da sessão?", required: false },
  ],
};
