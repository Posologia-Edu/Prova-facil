// Conteúdo das páginas públicas de pesquisa educacional (hub + uma página por módulo). Só em português.
// Regras: cada recurso mostra um selo de maturidade; cada referência foi buscada e conferida; nada de resultados, só desenhos de estudo.

export type Selo = "disponivel" | "teste" | "autorizacao";
export const SELOS: Record<Selo, { rotulo: string; texto: string }> = {
  disponivel: { rotulo: "Disponível", texto: "Já usado com dados reais." },
  teste: { rotulo: "No ar, em teste", texto: "Funciona no sistema, mas a bateria de testes e o primeiro uso real ainda não aconteceram." },
  autorizacao: { rotulo: "Depende de autorização", texto: "Exige licença ou validação externa antes do uso em estudo." },
};

export type Ref = { id: string; texto: string; url?: string };
export const REFS: Record<string, Ref> = {
  kononowicz: { id: "kononowicz", texto: "Kononowicz AA, et al. Virtual patient simulations in health professions education: systematic review and meta-analysis by the Digital Health Education Collaboration. J Med Internet Res. 2019;21(7):e14676.", url: "https://doi.org/10.2196/14676" },
  cooktriola: { id: "cooktriola", texto: "Cook DA, Triola MM. Virtual patients: a critical literature review and proposed next steps. Med Educ. 2009;43(4):303-311.", url: "https://doi.org/10.1111/j.1365-2923.2008.03286.x" },
  zheng: { id: "zheng", texto: "Zheng L, et al. Judging LLM-as-a-Judge with MT-Bench and Chatbot Arena. Advances in Neural Information Processing Systems 36 (NeurIPS 2023), Datasets and Benchmarks Track.", url: "https://arxiv.org/abs/2306.05685" },
  bland: { id: "bland", texto: "Bland JM, Altman DG. Statistical methods for assessing agreement between two methods of clinical measurement. Lancet. 1986;1(8476):307-310.", url: "https://pubmed.ncbi.nlm.nih.gov/2868172/" },
  shrout: { id: "shrout", texto: "Shrout PE, Fleiss JL. Intraclass correlations: uses in assessing rater reliability. Psychol Bull. 1979;86(2):420-428.", url: "https://pubmed.ncbi.nlm.nih.gov/18839484/" },
  koo: { id: "koo", texto: "Koo TK, Li MY. A guideline of selecting and reporting intraclass correlation coefficients for reliability research. J Chiropr Med. 2016;15(2):155-163.", url: "https://doi.org/10.1016/j.jcm.2016.02.012" },
  cohen68: { id: "cohen68", texto: "Cohen J. Weighted kappa: nominal scale agreement with provision for scaled disagreement or partial credit. Psychol Bull. 1968;70(4):213-220.", url: "https://doi.org/10.1037/h0026256" },
  kottner: { id: "kottner", texto: "Kottner J, et al. Guidelines for Reporting Reliability and Agreement Studies (GRRAS) were proposed. J Clin Epidemiol. 2011;64(1):96-106.", url: "https://doi.org/10.1016/j.jclinepi.2010.03.002" },
  kane: { id: "kane", texto: "Cook DA, Brydges R, Ginsburg S, Hatala R. A contemporary approach to validity arguments: a practical guide to Kane's framework. Med Educ. 2015;49(6):560-575.", url: "https://doi.org/10.1111/medu.12678" },
  oconnor: { id: "oconnor", texto: "O'Connor C, Joffe H. Intercoder reliability in qualitative research: debates and practical guidelines. Int J Qual Methods. 2020.", url: "https://doi.org/10.1177/1609406919899220" },
  fair: { id: "fair", texto: "Wilkinson MD, et al. The FAIR Guiding Principles for scientific data management and stewardship. Sci Data. 2016;3:160018.", url: "https://doi.org/10.1038/sdata.2016.18" },
  brooke: { id: "brooke", texto: "Brooke J. SUS: a quick and dirty usability scale. In: Jordan PW, et al., editors. Usability Evaluation in Industry. London: Taylor & Francis; 1996. p. 189-194." },
  bangor: { id: "bangor", texto: "Bangor A, Kortum PT, Miller JT. An empirical evaluation of the System Usability Scale. Int J Hum Comput Interact. 2008;24(6):574-594.", url: "https://doi.org/10.1080/10447310802205776" },
  lourenco: { id: "lourenco", texto: "Lourenço DF, Carmona EV, Lopes MHBM. Translation and cross-cultural adaptation of the System Usability Scale to Brazilian Portuguese. Aquichan. 2022;22(2):e2228.", url: "https://doi.org/10.5294/aqui.2022.22.2.8" },
  lgpd: { id: "lgpd", texto: "Brasil. Lei nº 13.709, de 14 de agosto de 2018 (Lei Geral de Proteção de Dados Pessoais).", url: "https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709compilado.htm" },
  cns466: { id: "cns466", texto: "Brasil. Conselho Nacional de Saúde. Resolução nº 466, de 12 de dezembro de 2012.", url: "https://bvsms.saude.gov.br/bvs/saudelegis/cns/2013/res0466_12_12_2012.html" },
  cns510: { id: "cns510", texto: "Brasil. Conselho Nacional de Saúde. Resolução nº 510, de 7 de abril de 2016 (pesquisas em ciências humanas e sociais). Comentada em: Guerriero ICZ, Minayo MCS. A aprovação da Resolução CNS nº 510/2016 é um avanço para a ciência brasileira. Saúde Soc. 2019;28(4).", url: "https://doi.org/10.1590/S0104-12902019190232" },
};

export type Recurso = { nome: string; desc: string; selo: Selo; refs?: string[] };
export type Estudo = { titulo: string; desc: string; refs?: string[] };
export type PaginaPesquisa = {
  slug: string;
  titulo: string;
  resumo: string; // frase do cartão no hub
  pronto: boolean;
  intro: string;
  aluno: string[];     // o que o aluno faz
  coleta: string[];    // o que é coletado
  nunca: string[];     // o que nunca é coletado
  analises: Recurso[];
  estudos: Estudo[];
  limites: string[];
  refs: string[];
};

export const CONTATO = "srfernandesaraujo@gmail.com";

export const HUB = {
  eyebrow: "Pesquisa educacional",
  titulo: "Do dado da sala de aula ao artigo, sem montar a infraestrutura",
  sub: "O ProvaFácil guarda, de forma rastreável e dentro das regras de ética, o que os alunos fazem nas simulações e avaliações, e entrega os dados prontos para análise. Esta página descreve o método, o que cada módulo coleta e o que ainda está em validação.",
  ciclo: [
    { titulo: "Projeto e ética", texto: "O administrador cria o projeto. Ele só passa a coletar depois de registrados o parecer do CEP e a data de aprovação. Cada aluno aceita (ou recusa) o termo do projeto, e pode retirar o consentimento quando quiser." },
    { titulo: "Coleta", texto: "O aluno usa as atividades como de costume. Só entram na pesquisa os dados de quem aceitou o termo vigente, em atividades posteriores à aprovação do CEP. Nos trabalhos em grupo ou dupla, todos os integrantes precisam ter aceitado." },
    { titulo: "Análise", texto: "Correção por rubrica com IA, segundo juiz, concordância com o docente, codificação das falas com revisão humana, escalas pré e pós e, para validar a rubrica, alunos sintéticos." },
    { titulo: "Exportação", texto: "Pacote ZIP com tabelas CSV, dicionário de variáveis, LEIA-ME com o que ficou de fora e por quê, script em R e um rascunho da seção de Métodos." },
  ],
  porque: [
    "Consentimento por projeto e por versão do termo, com registro que não se apaga.",
    "Pseudônimo por projeto: o mesmo aluno recebe códigos diferentes em projetos diferentes.",
    "Proveniência de cada saída da IA: modelo, provedor, versão do prompt, critérios da rubrica e tempo de resposta.",
    "Exportação que lista, antes de qualquer análise, quem foi excluído e por quê.",
    "Rascunho de Métodos gerado a partir dos dados do próprio projeto, sem IA, com as lacunas marcadas.",
  ],
  naoFaz: [
    "Não substitui a aprovação do comitê de ética nem o termo de consentimento do pesquisador.",
    "Não decide o desenho do estudo, o tamanho da amostra nem a interpretação dos resultados.",
    "Não apresenta resultados de estudos. As páginas descrevem desenhos de estudo possíveis, não conclusões.",
    "Não valida sozinho a nota da IA: ele oferece as ferramentas para que o pesquisador faça essa validação.",
  ],
  etica: [
    "A coleta com alunos exige aprovação do Comitê de Ética em Pesquisa (CEP) e o consentimento de cada participante (Resoluções CNS 466/2012 e 510/2016).",
    "Os dados pessoais seguem a LGPD. Na exportação o e-mail é trocado por pseudônimo, e o texto livre só sai se o pesquisador pedir.",
    "Dois módulos ainda não pedem o termo de pesquisa: OSCE e Provas.",
  ],
  refs: ["cns466", "cns510", "lgpd", "fair"],
};

export const TRANSVERSAL: PaginaPesquisa = {
  slug: "transversal",
  titulo: "Ética, dados e métodos",
  resumo: "Consentimento, pseudônimo, escalas pré e pós, exportação e concordância.",
  pronto: true,
  intro: "Recursos que valem para todos os módulos: como o projeto nasce, como o aluno consente, como os dados saem do sistema e como a nota da IA é comparada com a do docente.",
  aluno: [
    "Vê o termo do projeto ao entrar em uma atividade vinculada e escolhe aceitar ou recusar. A recusa não tira o acesso à atividade.",
    "Pode ler o que aceitou, preencher um perfil opcional (curso, experiência, uso prévio de IA) e retirar o consentimento na página \"Minha participação\".",
    "Responde, quando o projeto tiver, escalas antes e depois da atividade, dentro da própria sala.",
  ],
  coleta: [
    "Consentimento: cada aceite, recusa e revogação, com data e versão do termo. O registro só cresce; nunca é editado.",
    "Escalas pré e pós: respostas item a item e o escore calculado.",
    "Saídas da IA: o que a IA corretora devolveu, com modelo, provedor, hash do prompt, critérios usados e tempo.",
    "Eventos de uso: tipo do passo, hora, tamanho e intervalo entre eventos. Nunca o texto digitado.",
  ],
  nunca: [
    "Teclas digitadas, áudio ou imagem.",
    "Dados de quem não aceitou o termo vigente, ou de atividades anteriores à aprovação do CEP.",
    "E-mail ou nome do aluno nas tabelas exportadas, que usam pseudônimo.",
  ],
  analises: [
    { nome: "Consentimento e pseudônimo", desc: "Projeto em rascunho até haver parecer e data do CEP. Pseudônimo gerado por HMAC com chave guardada no servidor, diferente em cada projeto.", selo: "teste", refs: ["cns466", "cns510", "lgpd"] },
    { nome: "Escala de usabilidade SUS em português", desc: "Dez itens da versão brasileira, escore de 0 a 100. A tradução das âncoras de resposta foi feita pela equipe do sistema e está anotada no instrumento; confira antes de publicar.", selo: "teste", refs: ["brooke", "bangor", "lourenco"] },
    { nome: "Modelo NLN (satisfação e autoconfiança)", desc: "O modelo vem vazio. Os itens só podem ser cadastrados com a autorização de quem detém a escala.", selo: "autorizacao" },
    { nome: "Instrumento personalizado", desc: "Escala Likert própria do projeto, com itens invertidos e escore pela média. Não vem marcada como validada.", selo: "teste" },
    { nome: "Exportação em pacote ZIP", desc: "CSVs por tabela, dicionário de variáveis, LEIA-ME com exclusões, script em R e texto livre opcional, com e-mails e nomes trocados por [NOME]. A limpeza automática não é perfeita e deve ser conferida.", selo: "teste", refs: ["fair"] },
    { nome: "Concordância IA × docente e IA × IA", desc: "Viés, limites de concordância de Bland-Altman, ICC(2,1), kappa ponderado quadrático e correlação de Spearman. Os cálculos seguem as diretrizes de relato de estudos de confiabilidade.", selo: "teste", refs: ["bland", "shrout", "koo", "cohen68", "kottner"] },
    { nome: "Rascunho da seção de Métodos", desc: "Texto montado por regras a partir dos dados do projeto, sem IA. O que o sistema não sabe aparece como [A PREENCHER].", selo: "teste" },
  ],
  estudos: [
    { titulo: "Estudo pré e pós em uma ou mais turmas", desc: "Escala aplicada antes e depois de uma sequência de atividades, com exportação pronta para o R.", refs: ["kane"] },
    { titulo: "Comparação entre turmas ou semestres", desc: "Cada turma recebe uma condição no projeto. O pacote traz a condição de cada participante." },
    { titulo: "Replicação por terceiros", desc: "Dicionário, LEIA-ME e script permitem que outro grupo refaça a análise a partir do mesmo pacote.", refs: ["fair"] },
  ],
  limites: [
    "Nenhum recurso foi usado ainda com dados reais. Todos estão no ar, mas em teste.",
    "A tradução das âncoras da SUS é da equipe do sistema, e o artigo-fonte chama essa versão de pré-final.",
    "OSCE e Provas ainda não pedem o termo de pesquisa.",
    "A limpeza automática de nomes no texto livre pode deixar passar nomes incomuns.",
  ],
  refs: ["cns466", "cns510", "lgpd", "fair", "brooke", "bangor", "lourenco", "bland", "shrout", "koo", "cohen68", "kottner", "kane"],
};

export const PACIENTE_VIRTUAL: PaginaPesquisa = {
  slug: "paciente-virtual",
  titulo: "Paciente Virtual",
  resumo: "Conversa com paciente simulado por IA, corrigida por rubrica e comparada com o docente.",
  pronto: true,
  intro: "O aluno conversa por texto com um paciente simulado por IA e recebe um debriefing. Para a pesquisa, cada conversa vira uma sessão com mensagens, nota por rubrica e a proveniência da IA que fez o paciente.",
  aluno: [
    "Conduz a consulta por texto, em um ou mais encontros, com um paciente criado pelo docente.",
    "Recebe a correção e o debriefing ao final.",
    "Se a turma estiver em um projeto, vê o termo antes de começar.",
  ],
  coleta: [
    "Todas as mensagens da conversa, com data e hora, de quem aceitou o termo.",
    "Notas da correção: nota final, IDCG (escala de 1 a 5) e o indicador de segurança ISC.",
    "Eventos: tipo do passo, hora, tamanho da mensagem e intervalo. Nunca o texto digitado tecla a tecla.",
    "Para cada resposta do paciente: modelo, provedor, hash do prompt, se foi o modelo reserva e a latência. O texto não é duplicado nessa tabela.",
    "Perfil opcional e escalas pré e pós.",
  ],
  nunca: [
    "Áudio ou imagem: a sala do Paciente Virtual é só texto.",
    "Mensagens de quem não aceitou o termo vigente.",
    "Nome ou e-mail nas tabelas exportadas.",
  ],
  analises: [
    { nome: "Correção por rubrica (IDCG e ISC)", desc: "Uma IA aplica a rubrica à conversa inteira e devolve os indicadores. O prompt e a versão da rubrica ficam registrados.", selo: "teste", refs: ["kane"] },
    { nome: "Segundo juiz e relatório de concordância", desc: "Um segundo modelo, de outro provedor e sem troca automática para reserva, aplica o IDCG de novo. O relatório compara os dois juízes e o docente com viés, limites de Bland-Altman, ICC, kappa ponderado e Spearman.", selo: "teste", refs: ["zheng", "bland", "shrout", "koo", "cohen68", "kottner"] },
    { nome: "Codificação das falas", desc: "A IA propõe um código por fala do aluno, a partir de um livro de códigos. O pesquisador revisa e o sistema calcula o kappa entre IA e revisão humana. O livro inicial tem 12 códigos e é um ponto de partida sem validação na literatura.", selo: "teste", refs: ["oconnor"] },
    { nome: "Aluno sintético", desc: "Uma IA faz o papel de estudante em quatro níveis (excelente, mediano, fraco e um com erro de segurança plantado) e conversa com o paciente de verdade. Mostra se a rubrica separa os níveis e pega o erro. Fica em tabela própria e nunca entra nos dados de alunos reais.", selo: "teste", refs: ["kane"] },
  ],
  estudos: [
    { titulo: "Validação da rubrica de conduta clínica", desc: "Argumento de validade em etapas: verificação prévia com alunos sintéticos, concordância entre dois juízes de IA e concordância com o docente.", refs: ["kane", "zheng"] },
    { titulo: "Efeito do treino com paciente virtual", desc: "Comparação pré e pós, ou entre turmas, em comunicação e raciocínio clínico. A revisão sistemática da área encontrou efeito favorável em habilidades, com evidência de qualidade baixa e muita heterogeneidade.", refs: ["kononowicz", "cooktriola"] },
    { titulo: "Perfil das perguntas do aluno", desc: "Frequência de perguntas abertas, investigação de segurança e acolhimento, por codificação com revisão humana e kappa.", refs: ["oconnor"] },
  ],
  limites: [
    "O segundo juiz cobre o IDCG. A nota final de 0 a 10 não tem segundo juiz.",
    "O paciente é uma IA e pode responder fora do roteiro. Por isso a proveniência de cada resposta é registrada.",
    "O livro de códigos inicial não foi validado. Cabe ao pesquisador revisá-lo.",
    "O aluno sintético verifica a rubrica; não substitui participantes reais.",
    "Nenhum desses recursos foi usado com dados reais ainda.",
  ],
  refs: ["kononowicz", "cooktriola", "zheng", "bland", "shrout", "koo", "cohen68", "kottner", "kane", "oconnor"],
};

/** Módulos que aparecem no hub; os que ainda não têm página própria mostram "em preparação". */
export const MODULOS_HUB: PaginaPesquisa[] = [
  PACIENTE_VIRTUAL,
  { ...TRANSVERSAL },
  ...[
    ["anamnese", "Anamnese realística", "Registro pontuado e correção por IA."],
    ["soap", "SOAP", "Notas clínicas corrigidas por rubrica, com segundo juiz."],
    ["reconciliacao", "Reconciliação de medicamentos", "Erros de reconciliação por rubrica."],
    ["documentacao", "Documentação clínica", "Correção por IA e revisão cruzada entre pares."],
    ["juri", "Júri simulado", "Avaliação entre pares e concordância com a IA."],
    ["provas", "Provas", "Confiança por item e calibração."],
  ].map(([slug, titulo, resumo]) => ({
    slug, titulo, resumo, pronto: false, intro: "", aluno: [], coleta: [], nunca: [], analises: [], estudos: [], limites: [], refs: [],
  })),
];

export const PAGINAS: Record<string, PaginaPesquisa> = Object.fromEntries(MODULOS_HUB.filter((p) => p.pronto).map((p) => [p.slug, p]));
