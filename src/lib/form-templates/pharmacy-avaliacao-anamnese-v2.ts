import type { FormField } from "@/components/forms/types";
import type { NativeTemplate } from "./index";
import { OBSERVADOR_V2, PROFESSOR_V2, ancorasDoProfessor } from "@/lib/anamnese-v2-criterios";

// Instrumentos de avaliação da simulação realística de anamnese, versão 2 (alinhada ao formulário de anamnese farmacêutica
// e ao roteiro do paciente padronizado). Cada um soma 10 pontos; a nota do farmacêutico na rodada é a média dos dois.
// O registro escrito NÃO entra aqui: o professor só vê o formulário do aluno depois de enviar o seu, então ele é pontuado
// numa etapa à parte, depois do envio de todos os formulários.
// Cada critério mede UMA coisa (nada de "A, B e C" numa nota só). Os critérios que mais pedem julgamento trazem âncoras:
// o que significa cada nota (professor) ou cada resposta (observador).

// Rótulos dos campos de retorno ao aluno-paciente (sem nota); o e-mail de retorno os localiza por eles.
export const LABEL_SEGUIU_ROTEIRO = "O paciente revelou as informações no momento certo, de acordo com o roteiro?";
export const LABEL_OBS_PACIENTE = "Observações sobre o desempenho do aluno-paciente";
// Campos do professor que alimentam o botão "Escrever feedback com IA".
export const LABEL_PONTOS_FORTES = "Pontos fortes do aluno";
export const LABEL_OPORTUNIDADES = "Oportunidades de melhoria";

let seq = 0;
const nid = (p: string) => `${p}-${++seq}`;

const secao = (p: string, label: string, description = ""): FormField => ({ id: nid(p), label, type: "section_header", description });

// Observador: Sim / Parcial / Não. Parcial vale exatamente metade do peso.
const sim = (label: string, peso: number, description?: string): FormField => ({
  id: nid("oe2"),
  label,
  type: "radio",
  options: ["Sim", "Parcial", "Não"],
  max_score: peso,
  option_scores: { "0": peso, "1": peso / 2 },
  correct_answer: "0",
  required: false,
  allow_na: true,
  ...(description ? { description } : {}),
});

// Professor: escala de 0 a 4, proporcional ao peso (0 vale 0%, 4 vale 100%).
const nota = (label: string, peso: number, description?: string): FormField => ({
  id: nid("pe2"),
  label,
  type: "scale",
  scale_max: 4,
  scale_min_label: "0",
  scale_max_label: "4",
  max_score: peso,
  correct_answer: "4",
  required: false,
  allow_na: true,
  ...(description ? { description } : {}),
});

const livre = (p: string, label: string, description?: string): FormField => ({ id: nid(p), label, type: "textarea", required: false, max_score: 0, ...(description ? { description } : {}) });

function buildObservador(): FormField[] {
  seq = 0;
  const campos: FormField[] = [
    secao(
      "oe2",
      "Ficha de observação | Entrevista farmacêutica",
      "Esta ficha deve ser preenchida por um estudante enquanto observa a simulação da entrevista farmacêutica entre colegas. Marque se o farmacêutico simulado realizou cada ação. “Parcial” vale metade do ponto. A qualidade e o raciocínio ficam com o professor; use o campo de feedback para comentários construtivos.",
    ),
    { id: nid("oe2"), label: "Data", type: "date", required: true, max_score: 0 },
  ];
  for (const d of OBSERVADOR_V2) {
    campos.push(secao("oe2", d.dominio));
    for (const c of d.criterios) campos.push(sim(c.label, c.peso, c.descricao));
  }
  campos.push(
    secao("oe2", "Feedback ao aluno-paciente (sem nota)", "Não vale pontos. Serve de retorno a quem representou o paciente."),
    {
      id: nid("oe2"),
      label: LABEL_SEGUIU_ROTEIRO,
      type: "radio",
      options: ["Seguiu o roteiro", "Seguiu em parte", "Não seguiu o roteiro"],
      max_score: 0,
      required: false,
    },
    livre("oe2", LABEL_OBS_PACIENTE),
  );
  return campos;
}

function buildProfessor(): FormField[] {
  seq = 0;
  const campos: FormField[] = [
    secao(
      "pe2",
      "Instruções para o Professor",
      "Avalie o desempenho do aluno durante a entrevista na escala de 0 a 4:\n\n0 - Não realizou (0% do critério).\n\n1 - Insuficiente: realizou de forma inadequada.\n\n2 - Em desenvolvimento: realizou parcialmente, com insegurança ou falta de aprofundamento.\n\n3 - Adequado: cumpriu o esperado com boa técnica.\n\n4 - Excelente: demonstrou domínio, fluidez, empatia e excelente raciocínio clínico.\n\nCada critério traz a orientação do que significa cada nota. O registro escrito (formulário preenchido) não é avaliado aqui: ele é pontuado depois, quando todos os formulários forem enviados.",
    ),
  ];
  for (const d of PROFESSOR_V2) {
    campos.push(secao("pe2", d.dominio));
    for (const c of d.criterios) campos.push(nota(c.label, c.peso, ancorasDoProfessor(c)));
  }
  campos.push(secao("pe2", "Feedback do professor"), livre("pe2", LABEL_PONTOS_FORTES), livre("pe2", LABEL_OPORTUNIDADES));
  return campos;
}

export const observadorV2Template: NativeTemplate = {
  area: "pharmacy",
  module_type: "anamnese",
  form_type: "observer_eval",
  title: "Formulário de avaliação | Observador (v2)",
  description: "Checklist de observação com 16 critérios (Sim/Parcial/Não) alinhado ao formulário de anamnese farmacêutica, com retorno ao aluno-paciente",
  content_json: buildObservador(),
};

export const professorV2Template: NativeTemplate = {
  area: "pharmacy",
  module_type: "anamnese",
  form_type: "professor_eval",
  title: "Instrumento de Avaliação Docente (v2)",
  description: "Avaliação na escala de 0 a 4 (0 = 0%) com 11 critérios de comunicação, raciocínio, segurança, síntese e plano, cada um com a orientação do que significa cada nota",
  content_json: buildProfessor(),
};
