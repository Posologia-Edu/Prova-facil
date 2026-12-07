// Páginas públicas de pesquisa educacional: tipos, referências (iguais nos 3 idiomas) e o seletor de conteúdo.
// Os textos ficam em pesquisa-publica-pt.ts, -en.ts e -es.ts. Regras: cada recurso tem um selo de maturidade;
// cada referência foi buscada e conferida; nada de resultados de estudos, só desenhos de estudo possíveis.
import type { Language } from "@/i18n/LanguageContext";
import { PESQUISA_PT } from "./pesquisa-publica-pt";
import { PESQUISA_EN } from "./pesquisa-publica-en";
import { PESQUISA_ES } from "./pesquisa-publica-es";

export type Selo = "disponivel" | "teste" | "autorizacao";
export const CONTATO = "srfernandesaraujo@gmail.com";

export type Ref = { id: string; texto: string; url?: string };
export const REFS: Record<string, Ref> = {
  kononowicz: { id: "kononowicz", texto: "Kononowicz AA, et al. Virtual patient simulations in health professions education: systematic review and meta-analysis by the Digital Health Education Collaboration. J Med Internet Res. 2019;21(7):e14676.", url: "https://doi.org/10.2196/14676" },
  cooktriola: { id: "cooktriola", texto: "Cook DA, Triola MM. Virtual patients: a critical literature review and proposed next steps. Med Educ. 2009;43(4):303-311.", url: "https://doi.org/10.1111/j.1365-2923.2008.03286.x" },
  kaplonyi: { id: "kaplonyi", texto: "Kaplonyi J, et al. Understanding the impact of simulated patients on health care learners' communication skills: a systematic review. Med Educ. 2017;51(12):1209-1219.", url: "https://doi.org/10.1111/medu.13387" },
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
  andrus: { id: "andrus", texto: "Andrus MR, et al. Development and validation of a rubric to evaluate diabetes SOAP note writing in APPE. Am J Pharm Educ. 2018;82(9):6725.", url: "https://doi.org/10.5688/ajpe6725" },
  jonsson: { id: "jonsson", texto: "Jönsson A, Svingby G. The use of scoring rubrics: reliability, validity and educational consequences. Educ Res Rev. 2007;2(2):130-144." },
  tam: { id: "tam", texto: "Tam VC, et al. Frequency, type and clinical importance of medication history errors at admission to hospital: a systematic review. CMAJ. 2005;173(5):510-515.", url: "https://doi.org/10.1503/cmaj.045311" },
  topping: { id: "topping", texto: "Topping K. Peer assessment between students in colleges and universities. Rev Educ Res. 1998;68(3):249-276.", url: "https://doi.org/10.3102/00346543068003249" },
  berner: { id: "berner", texto: "Berner ES, Graber ML. Overconfidence as a cause of diagnostic error in medicine. Am J Med. 2008;121(5 Suppl):S2-S23.", url: "https://doi.org/10.1016/j.amjmed.2008.01.001" },
  kruger: { id: "kruger", texto: "Kruger J, Dunning D. Unskilled and unaware of it: how difficulties in recognizing one's own incompetence lead to inflated self-assessments. J Pers Soc Psychol. 1999;77(6):1121-1134.", url: "https://doi.org/10.1037/0022-3514.77.6.1121" },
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
  intro: string;
  aluno: string[];
  coleta: string[];
  nunca: string[];
  analises: Recurso[];
  estudos: Estudo[];
  limites: string[];
  refs: string[];
};

export type UiPesquisa = {
  voltar: string; eyebrow: string; criar: string; verModulos: string;
  cicloEyebrow: string; cicloTitulo: string; porqueEyebrow: string; porqueTitulo: string;
  modulosEyebrow: string; modulosTitulo: string; modulosSub: string; todosModulos: string; abrir: string;
  selosTitulo: string; selosNota: string; selos: Record<Selo, { rotulo: string; texto: string }>;
  eticaTitulo: string; naoFazTitulo: string; refsPagina: string;
  ctaTitulo: string; ctaSub: string; ctaModulo: string; verTodos: string;
  oAluno: string; oColetado: string; nuncaColetado: string; comoAnalisa: string; estudosTitulo: string; estudosNota: string; limitesTitulo: string; refsTitulo: string;
  consultaLink: string; // texto do link nos módulos
};

export type ConteudoPesquisa = {
  ui: UiPesquisa;
  hub: {
    titulo: string; sub: string;
    ciclo: { titulo: string; texto: string }[];
    porque: string[]; naoFaz: string[]; etica: string[]; refs: string[];
  };
  /** Ordem de exibição; "transversal" é o cartão de destaque. */
  paginas: Record<string, PaginaPesquisa>;
};

export const SLUGS_MODULOS = ["paciente-virtual", "anamnese", "soap", "reconciliacao", "documentacao", "juri", "provas"] as const;
export const SLUG_TRANSVERSAL = "transversal";
export const PESQUISA_SLUGS: string[] = [...SLUGS_MODULOS, SLUG_TRANSVERSAL];

const POR_IDIOMA: Record<Language, ConteudoPesquisa> = { pt: PESQUISA_PT, en: PESQUISA_EN, es: PESQUISA_ES };
export const conteudoPesquisa = (l: Language): ConteudoPesquisa => POR_IDIOMA[l] ?? PESQUISA_PT;
