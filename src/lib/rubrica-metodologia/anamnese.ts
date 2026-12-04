import type { ConteudoRubrica, CriterioRubrica } from "@/components/simulation/RubricaMetodologia";
import { OBSERVADOR_V2, PROFESSOR_V2 } from "@/lib/anamnese-v2-criterios";
import { niveisDeAncoras } from "./comum";
import { PESO_REGISTRO, REGISTRO_CRITERIOS } from "@/lib/anamnese-registro";

const pct = (n: number) => Math.round(n * 100);

export { niveisDeAncoras };

export const RUBRICA_ANAMNESE: ConteudoRubrica = {
  modulo: "Anamnese",
  formato: "Trio: farmacêutico, paciente e observador, com rodadas e ciclos e troca de papéis. O aluno produz a entrevista ao vivo e o registro escrito.",
  etapas: [
    {
      n: "E1", titulo: "Preparação", duracao: "antes da aula", quem: "Professor",
      objetivo: "Deixar a sala pronta e o caso conhecido, para que a aula gaste tempo com os alunos e não com configuração.",
      metodo: "Alinhamento construtivo: o objetivo da aula decide o caso, e o caso decide a rubrica. Antes de usar um caso novo, o professor lê o roteiro do paciente como se fosse o aluno-paciente e faz uma entrevista de teste.",
      professor: ["Escolher o caso v2 publicado e conferir o roteiro (níveis de informação, o que o paciente só revela se perguntado).", "Aplicar os modelos v2: observador, professor e formulário de anamnese. Reaplicar se o modelo mudou.", "Conferir que cada avaliação soma 10, definir a duração e cadastrar os alunos (PIN ou lote).", "Ler a rubrica desta aba e decidir o que vai reforçar no briefing."],
      alunos: ["Nenhuma ação."],
      evidencia: "Sala ativa, formulários somando 10, roteiros impressos ou liberados.",
      cuidado: "O modelo nativo é copiado para a sala. Se o modelo mudar depois, a sala continua com a cópia antiga até você reaplicar.",
    },
    {
      n: "E2", titulo: "Briefing e trios", duracao: "10 min", quem: "Professor e alunos",
      objetivo: "Criar segurança psicológica, alinhar o que será avaliado e deixar cada pessoa pronta no seu papel.",
      metodo: "Prebriefing estruturado: contrato de ficção (“o paciente é um personagem, não se corrige dentro da cena”), regras de sigilo e de feedback respeitoso, apresentação do objetivo e dos critérios. Alunos que conhecem a rubrica miram o que importa.",
      professor: ["Apresentar o objetivo da rodada e o tempo de cada etapa.", "Mostrar os domínios da rubrica (sem as notas) e dizer que erros fazem parte do treino.", "Conferir trios e papéis: farmacêutico, paciente, observador.", "Liberar os materiais do ciclo e esperar todos marcarem “Pronto”."],
      alunos: ["Farmacêutico: lê o caso e o formulário.", "Paciente: estuda o roteiro e combina consigo o que revela em cada nível.", "Observador: lê a ficha e a definição de Sim, Parcial e Não."],
      evidencia: "Todos os alunos em “Pronto”.",
      cuidado: "O aluno-paciente que improvisa dados clínicos distorce a avaliação. Reforce: só o que está no roteiro.",
    },
    {
      n: "E3", titulo: "Entrevista", duracao: "15 min", quem: "Farmacêutico, paciente, observador, professor",
      objetivo: "Observar a anamnese farmacêutica acontecendo, com coleta, raciocínio e comunicação.",
      metodo: "A observação segue a espinha do guia Calgary-Cambridge: iniciar, coletar informações, estruturar, construir relação, explicar e planejar, encerrar. O paciente padronizado revela cada dado só se a pergunta for adequada. Ninguém interrompe a cena, salvo risco real ou impasse.",
      professor: ["Circular entre os trios sem interferir e pontuar na escala 0–4 durante a cena.", "Anotar frases literais que justifiquem notas extremas (0, 1 ou 4).", "Usar “Não se aplica” quando o caso não pedir o critério.", "Pausar só por segurança ou impasse."],
      alunos: ["Farmacêutico: conduz a entrevista, aferindo ou pedindo parâmetros quando pertinente.", "Paciente: segue o roteiro, sem dar dicas.", "Observador: marca a ficha em silêncio e anota frases literais."],
      evidencia: "Ficha do observador, escala do professor e anotações de frases.",
      cuidado: "Pontue o que viu, não a impressão geral. Notas pela primeira impressão tendem a ficar todas em 3.",
    },
    {
      n: "E4", titulo: "Registro escrito", duracao: "10 min", quem: "Farmacêutico (individual)",
      objetivo: "Transformar a entrevista em documento clínico fiel e útil para o cuidado seguinte.",
      metodo: "Registro estruturado pelo processo de cuidado do farmacêutico: coletar (queixa, medicamentos, hábitos, alergias), avaliar (discrepâncias, parâmetros, PRM priorizados) e planejar (ações com responsável e prazo). Feito sozinho, só com as próprias anotações.",
      professor: ["Garantir o tempo e o trabalho individual.", "Não corrigir durante o registro."],
      alunos: ["Farmacêutico: preenche o formulário de anamnese com as tabelas de medicamentos, parâmetros e plano.", "Paciente e observador: aguardam ou enviam o que falta."],
      evidencia: "Formulário de anamnese preenchido e enviado.",
      cuidado: "Quem registra de memória inventa detalhes. Incentive anotar durante a entrevista. O registro alimenta o SOAP.",
    },
    {
      n: "E5", titulo: "Avaliação e nota", duracao: "5 min", quem: "Professor, observador, IA",
      objetivo: "Fechar as três pontuações com independência entre avaliadores e calcular a nota.",
      metodo: "Avaliação em sequência cega: o professor só vê o formulário do aluno depois de enviar o seu. O registro é pontuado depois, em uma segunda leitura com sugestão da IA, que o professor confirma critério a critério. A nota é calculada pelo sistema.",
      professor: ["Enviar a escala do professor.", "Abrir o registro, revisar a sugestão da IA e confirmar ou ajustar.", "Conferir se o observador marcou que o paciente seguiu o roteiro."],
      alunos: ["Observador: envia a ficha."],
      evidencia: "Três pontuações confirmadas e nota da rodada.",
      cuidado: "Se reabrir a rodada e o aluno reenviar o registro, a pontuação confirmada pode ser sobrescrita. Reabra só quando necessário.",
    },
    {
      n: "E6", titulo: "Devolutiva", duracao: "15 min", quem: "Todos",
      objetivo: "Transformar a experiência em aprendizado com um retorno específico e seguro.",
      metodo: "Debriefing em 3 fases (reação, análise, síntese), com plus-delta. 1) Reação (2 min): como se sentiram, farmacêutico primeiro. 2) Análise (8 min): o farmacêutico diz um acerto e uma melhoria; o paciente conta como se sentiu; o observador traz fatos e frases, não julgamentos; o professor aprofunda 1 ou 2 pontos críticos usando os níveis da rubrica. 3) Síntese (5 min): cada um diz uma coisa que fará diferente.",
      professor: ["Conduzir as 3 fases e controlar o tempo.", "Escolher no máximo 2 pontos críticos, os de menor nota.", "Preencher pontos fortes e oportunidades e gerar o feedback com IA."],
      alunos: ["Farmacêutico: autoavalia antes de ouvir os outros.", "Paciente: dá o retorno de como foi atendido.", "Observador: relata fatos."],
      evidencia: "Pontos fortes e oportunidades registrados, e-mail ao aluno-paciente.",
      cuidado: "Primeiro quem atendeu, depois os outros. Começar pelo professor fecha a conversa dos alunos.",
    },
    {
      n: "E7", titulo: "Rotação e fechamento", duracao: "após a rodada", quem: "Professor",
      objetivo: "Dar a todos a chance de cumprir os três papéis e usar os dados da turma para ensinar melhor.",
      metodo: "Troca de papéis a cada ciclo, com caso novo quando possível. Ao final, leitura da turma por critério: os critérios com menor média indicam o conteúdo que merece reforço. Os casos e a rubrica são revistos com o que a turma mostrou.",
      professor: ["Iniciar o próximo ciclo e liberar os materiais.", "Abrir o agregador da turma e o relatório.", "Listar os 3 critérios mais fracos e planejar um reforço.", "Anotar o que mudar no caso ou na rubrica."],
      alunos: ["Assumir o novo papel no ciclo seguinte."],
      evidencia: "Relatório da turma e lista de reforços.",
      cuidado: "Quem fez paciente ou observador também aprende. Pontue o farmacêutico, mas valorize os outros papéis.",
    },
  ],
  nota: {
    resumo: "A nota do farmacêutico na rodada junta três pontuações de 0 a 10: a do professor e a do observador (durante a entrevista) e a do registro escrito (depois). O peso do registro é menor porque ele é pontuado em outro momento e por outro caminho (IA que o professor confirma).",
    partes: [
      { nome: "Professor", pct: pct((1 - PESO_REGISTRO) / 2), detalhe: "escala 0–4 em 11 critérios, soma 10." },
      { nome: "Observador", pct: pct((1 - PESO_REGISTRO) / 2), detalhe: "Sim, Parcial (metade do peso) ou Não em 16 critérios, soma 10." },
      { nome: "Registro", pct: pct(PESO_REGISTRO), detalhe: "escala 0–4 em 7 critérios, soma 10; a IA sugere e o professor confirma." },
    ],
    regras: [
      "Os 70% são a média do professor e do observador. Se só um dos dois enviou, vale o que existe.",
      "Sem a nota confirmada do registro, a nota fica parcial (só os 70%). Depois que a rodada termina, registro não entregue vale 0.",
      "Critério marcado “Não se aplica” sai do cálculo e a nota é recalculada sobre o que foi avaliado.",
      "Por que 70/30 aqui e 80/20 nos outros módulos: na anamnese há dois avaliadores ao vivo e um produto escrito; nos demais o produto é só escrito e a segunda opinião vem de colegas.",
    ],
  },
  instrumentos: [
    {
      id: "professor", nome: "Professor", quem: "Avalia a entrevista ao vivo", escala: "escala 0–4 (0 vale 0%, 4 vale 100%)",
      dominios: PROFESSOR_V2.map((d) => ({
        dominio: d.dominio,
        criterios: d.criterios.map((c): CriterioRubrica => ({ label: c.label, peso: c.peso, niveis: c.niveis })),
      })),
    },
    {
      id: "observador", nome: "Observador", quem: "Colega que observa a cena", escala: "Sim, Parcial (metade do peso) ou Não",
      dominios: OBSERVADOR_V2.map((d) => ({
        dominio: d.dominio,
        criterios: d.criterios.map((c): CriterioRubrica => ({ label: c.label, peso: c.peso, descricao: c.descricao })),
      })),
    },
    {
      id: "registro", nome: "Registro escrito", quem: "IA sugere, professor confirma", escala: "escala 0–4 (0 vale 0%, 4 vale 100%)",
      dominios: [
        {
          dominio: "Registro escrito",
          criterios: REGISTRO_CRITERIOS.map((c): CriterioRubrica => {
            const niveis = niveisDeAncoras(c.description);
            return {
              label: c.label,
              peso: c.max_score || 0,
              niveis,
              descricao: niveis ? undefined : c.description,
              naoSeAplica: c.allow_na ? "Aceita “não se aplica” quando o caso não pede este item." : undefined,
            };
          }),
        },
      ],
    },
  ],
};
