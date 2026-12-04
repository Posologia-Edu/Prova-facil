import type { ConteudoRubrica } from "@/components/simulation/RubricaMetodologia";
import { PESO_RUBRICA_V2, SOAP_V2_CRITERIOS } from "@/lib/soap-v2-rubrica";
import { soapV2PeerTemplate } from "@/lib/form-templates/pharmacy-soap-v2";
import type { FormField } from "@/components/forms/types";
import { agrupar, itensDeRevisao } from "./comum";

const pct = (n: number) => Math.round(n * 100);

export const RUBRICA_SOAP: ConteudoRubrica = {
  modulo: "SOAP",
  formato: "Individual ou em dupla, com o registro da anamnese como ponto de partida. O aluno produz S, O, lista de problemas com evidências e plano por problema.",
  etapas: [
    {
      n: "S1", titulo: "Preparação", duracao: "antes da aula", quem: "Professor",
      objetivo: "Ter a sala v2 pronta, com o registro da anamnese vinculado e um gabarito confiável para a correção.",
      metodo: "O gabarito pode vir do paciente virtual do caso (o melhor), ser deduzido do roteiro ou não existir. Quanto melhor o gabarito, mais a IA enxerga os fatos que o aluno deixou de ver e os problemas esquecidos.",
      professor: ["Criar a sala v2 e escolher se o trabalho é individual ou em dupla.", "Conferir se cada aluno tem o registro da anamnese vinculado: sem vínculo o sistema avisa e não procura em outras salas.", "Escolher o caso ou paciente virtual que servirá de gabarito."],
      alunos: ["Nenhuma ação."],
      evidencia: "Sala pronta, registros vinculados e origem do gabarito definida.",
      cuidado: "Sem registro vinculado, o aluno começa com S e O em branco. Resolva antes da aula.",
    },
    {
      n: "S2", titulo: "S e O pré-montados", duracao: "revisão do aluno", quem: "Aluno",
      objetivo: "Partir do que foi realmente coletado na anamnese, sem reescrever a entrevista.",
      metodo: "O sistema só reorganiza o texto do registro, sem interpretar nada e sem usar o roteiro do paciente. O aluno confere e corrige, mantendo o relato do paciente nas palavras dele no S e só dados medidos no O, com valor, unidade, condição da medida e fonte.",
      professor: ["Orientar que S e O não recebem interpretação.", "Lembrar de separar uso prescrito e uso real da farmacoterapia."],
      alunos: ["Conferir e corrigir o S (relato do paciente).", "Completar o O (parâmetros, sinais de alerta, farmacoterapia prescrito × real)."],
      evidencia: "S e O revisados.",
      cuidado: "O erro mais comum é colocar interpretação no S. A rubrica penaliza (nível 1 do critério do relato).",
    },
    {
      n: "S3", titulo: "Avaliação e Plano", duracao: "raciocínio do aluno", quem: "Aluno",
      objetivo: "Transformar dados em problemas priorizados e em um plano que o paciente consegue cumprir.",
      metodo: "Raciocínio por problema: categoria (necessidade, efetividade, dose, segurança, evento adverso, interações, adesão, acesso), evidência do S ou do O, prioridade (alta, média, baixa) e a confiança do aluno. Cada problema precisa de ao menos uma ação, com meta mensurável, responsável e prazo.",
      professor: ["Dizer que a confiança de cada problema será comparada com a avaliação na devolutiva, então vale marcá-la com honestidade.", "Reforçar que o verificador de coerência só avisa."],
      alunos: ["Listar até 6 problemas, cada um com categoria, evidência, prioridade e confiança.", "Montar o plano por problema, com orientações e seguimento."],
      evidencia: "SOAP completo enviado.",
      cuidado: "Problema sem evidência no S ou no O é achismo. É exatamente o que o critério do fio condutor mede.",
    },
    {
      n: "S4", titulo: "Revisão por pares", duracao: "após o envio", quem: "Colega",
      objetivo: "Treinar o olhar crítico e dar uma segunda leitura independente.",
      metodo: "Checklist de 8 itens (Sim, Parcial, Não; Parcial vale metade) sobre fio condutor e coerência, mais dois comentários: o que ficou claro e uma pergunta que o prontuário não responde. O item de fidelidade só se aplica a quem foi o paciente do autor; os outros marcam “não se aplica”.",
      professor: ["Definir o prazo da revisão."],
      alunos: ["Revisar o SOAP do colega com o checklist."],
      evidencia: "Checklist e comentários.",
      cuidado: "A revisão recebida vale 20%. Se o colega não revisar, vale só a rubrica.",
    },
    {
      n: "S5", titulo: "Correção", duracao: "IA e professor", quem: "IA e professor",
      objetivo: "Pontuar cada critério com justificativa e devolver ao aluno o que ele deixou de ver.",
      metodo: "A IA sugere os 10 critérios na escala 0–4 com justificativa e produz quatro análises: auditoria (dados inventados, não coletados, contradições), iceberg (fatos relevantes que o aluno deixou passar e o impacto), cobertura dos problemas do caso e calibração da confiança. O professor confirma. Nota = 80% rubrica + 20% revisão recebida.",
      professor: ["Ler o SOAP antes de abrir a sugestão da IA.", "Confirmar ou ajustar critério a critério e olhar a auditoria.", "Registrar um comentário geral."],
      alunos: ["Aguardar a liberação."],
      evidencia: "Nota confirmada e análises guardadas em tabela privada.",
      cuidado: "A sugestão da IA ancora o professor. Ler o trabalho antes reduz o viés.",
    },
    {
      n: "S6", titulo: "Devolutiva", duracao: "após a confirmação", quem: "Professor e aluno",
      objetivo: "Devolver nota, justificativas e aprendizado sem expor o gabarito.",
      metodo: "O professor libera. O aluno vê nota final com a composição 80/20, critérios, justificativas, comentário, iceberg e calibração. Não vê auditoria, cobertura nem gabarito.",
      professor: ["Liberar só depois de confirmar.", "Escolher um ponto do iceberg para discutir com a turma."],
      alunos: ["Ler a devolutiva e comparar a confiança que marcou com a avaliação."],
      evidencia: "Devolutiva liberada.",
      cuidado: "Libere só depois de confirmar todos os critérios. O aluno nunca vê a auditoria nem o gabarito.",
    },
  ],
  nota: {
    resumo: "O produto do SOAP é só escrito, então a segunda opinião vem de um colega. A rubrica de 10 critérios é sugerida pela IA e confirmada pelo professor; a revisão por pares completa a nota.",
    partes: [
      { nome: "Rubrica confirmada", pct: pct(PESO_RUBRICA_V2), detalhe: "escala 0–4 em 10 critérios, soma 10." },
      { nome: "Revisão por pares", pct: pct(1 - PESO_RUBRICA_V2), detalhe: "checklist de 8 itens (Sim, Parcial, Não), soma 10." },
    ],
    regras: [
      "Sem revisão recebida, a nota final é só a rubrica: o aluno não perde nota porque o colega não revisou.",
      "Sem a nota confirmada pelo professor, não existe nota final. A sugestão da IA sozinha não vale.",
      "Critério marcado “não se aplica” sai do cálculo e a nota é recalculada sobre o que foi avaliado.",
    ],
  },
  instrumentos: [
    {
      id: "rubrica", nome: "Rubrica do SOAP", quem: "IA sugere, professor confirma", escala: "escala 0–4 (0 vale 0%, 4 vale 100%)",
      dominios: agrupar(SOAP_V2_CRITERIOS, [
        ["S · Subjetivo", ["sv-s-relato"]],
        ["O · Objetivo e segurança", ["sv-o-dados", "sv-alerta"]],
        ["A · Avaliação", ["sv-a-problemas", "sv-a-classificacao", "sv-a-fio", "sv-a-prioridade"]],
        ["P · Plano", ["sv-p-plano", "sv-p-seguimento"]],
        ["Redação", ["sv-redacao"]],
      ]),
    },
    {
      id: "revisao", nome: "Revisão por pares", quem: "Colega", escala: "Sim, Parcial (metade do peso) ou Não",
      dominios: itensDeRevisao(soapV2PeerTemplate.content_json as FormField[], "Fio condutor e coerência"),
    },
  ],
};
