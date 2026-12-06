import type { ExportResposta } from "./pesquisa-export";

const MODULO: Record<string, string> = { vp: "Paciente Virtual", anamnese: "anamnese realística entre pares", soap: "SOAP", recon: "reconciliação medicamentosa", doc: "documentação clínica", juri: "Júri Simulado", osce: "OSCE", prova: "provas" };
const lista = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} e ${xs[xs.length - 1]}`);
const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : "0%");

function linhas(t?: { colunas: string[]; linhas: unknown[][] }): Record<string, any>[] {
  if (!t) return [];
  return t.linhas.map((l) => Object.fromEntries(t.colunas.map((c, i) => [c, l[i]])));
}

/**
 * Rascunho da seção de Métodos montado por regras a partir dos dados do pacote. Não usa IA: todo número vem do projeto.
 * O que depende do desenho do estudo fica marcado como [A PREENCHER] e aparece na lista de lacunas.
 */
export function rascunhoMetodos(r: ExportResposta): { texto: string; lacunas: string[] } {
  const lacunas: string[] = [];
  const A = r.alunos;
  const modulos = [...new Set(r.turmas.flatMap((t) => t.modulos))].map((m) => MODULO[m] || m);
  const condicoes = [...new Set(r.turmas.map((t) => t.condicao).filter(Boolean))];
  const part = linhas(r.tabelas.participantes);
  const porCond = condicoes.map((c) => `${c} (n = ${part.filter((p) => p.condicao_turma === c).length})`);
  const semestres = [...new Set(part.map((p) => p.semestre).filter(Boolean))];
  const comExp = part.filter((p) => p.experiencia).length;
  const comIa = part.filter((p) => p.uso_ia).length;

  const ia = linhas(r.tabelas.ia_registros);
  const porModelo = new Map<string, { n: number; reserva: number; de: string; ate: string; modulos: Set<string> }>();
  for (const o of ia) {
    const k = `${o.provedor || "?"}|${o.modelo || "?"}`;
    const e = porModelo.get(k) || { n: 0, reserva: 0, de: "9999", ate: "", modulos: new Set<string>() };
    e.n++; if (o.reserva) e.reserva++;
    const d = String(o.criada_em || "").slice(0, 10);
    if (d && d < e.de) e.de = d; if (d > e.ate) e.ate = d;
    e.modulos.add(String(o.modulo));
    porModelo.set(k, e);
  }
  const prompts = new Set(ia.map((o) => o.prompt_sha256).filter(Boolean));
  const rubricas = new Set(ia.map((o) => o.rubrica_versao).filter(Boolean));
  const nEventos = r.tabelas.eventos?.linhas.length || 0;
  const pares = linhas(r.tabelas.pares_ia_humano);

  const exTexto = Object.entries(r.exclusoes).flatMap(([mod, m]) => Object.entries(m).map(([mot, n]) => `${n} registro(s) de ${MODULO[mod] || mod} (${mot === "antes_da_aprovacao_do_cep" ? "anteriores à aprovação do CEP" : mot === "integrante_sem_aceite" ? "com integrante do grupo ou da dupla sem consentimento" : "sem consentimento vigente"})`));

  const T: string[] = [];
  T.push("## Delineamento e participantes");
  T.push(`Estudo [A PREENCHER: tipo de estudo, por exemplo observacional, quase-experimental por turma ou semestre] realizado com estudantes de [A PREENCHER: curso e instituição], em ${r.turmas.length} turma(s)${semestres.length ? `, nos semestres ${lista(semestres)}` : ""}. As atividades avaliadas foram: ${lista(modulos) || "[A PREENCHER]"}, realizadas no sistema prova.facil.`);
  if (condicoes.length) T.push(`As turmas foram atribuídas às condições: ${lista(porCond)}.`); else lacunas.push("condições do estudo (nenhuma turma tem condição registrada)");
  T.push(`Dos ${A.total} estudantes das turmas vinculadas, ${A.aceitos} (${pct(A.aceitos, A.total)}) aceitaram participar; ${A.recusaram} recusaram, ${A.revogaram} retiraram o consentimento e ${A.pendentes} não responderam. Entram na análise apenas atividades de quem aceitou, realizadas a partir da aprovação do comitê de ética. Em atividades em grupo ou em dupla, os dados só foram usados quando todos os integrantes consentiram.`);
  if (exTexto.length) T.push(`Foram excluídos por essas regras: ${lista(exTexto)}.`);
  lacunas.push("critérios de inclusão e exclusão do estudo e cálculo do tamanho da amostra");

  T.push("## Aspectos éticos");
  T.push(`O projeto foi aprovado pelo Comitê de Ética em Pesquisa (parecer ${r.projeto.parecer || "[A PREENCHER]"}, em ${r.projeto.aprovado_em}). O consentimento foi coletado dentro do próprio sistema, antes das atividades, com termo versionado (versão ${r.projeto.termo_versao}) e possibilidade de retirada a qualquer momento. A recusa não alterava nota, acesso ou correção. Os registros incluem a data e a versão do termo aceito.`);

  T.push("## Instrumentos");
  if (r.instrumentos.length) {
    for (const i of r.instrumentos) T.push(`- ${i.titulo}: ${i.itens.length} afirmações, resposta de ${i.escala[0]} a ${i.escala[1]}, aplicada ${i.momentos.map((m) => (m === "pre" ? "antes" : "depois")).join(" e ")} da atividade (${MODULO[i.modulo] || i.modulo}). ${i.validada ? `Escala com validação em português: ${i.referencia || "[A PREENCHER: referência]"}.` : `Instrumento elaborado pelos pesquisadores, sem validação prévia${i.referencia ? ` (${i.referencia})` : ""}.`}`);
  } else T.push("Nenhum instrumento de autorrelato foi aplicado neste projeto.");
  if (comExp || comIa) T.push(`Foram coletadas, de forma opcional, covariáveis de curso, experiência prévia (${comExp} respondentes) e uso prévio de inteligência artificial para estudar (${comIa} respondentes).`);

  T.push("## Sistemas de inteligência artificial");
  if (porModelo.size) {
    T.push(`As correções e avaliações automáticas usaram modelos de linguagem registrados a cada chamada (provedor, modelo, hash da instrução e da entrada, versão da rubrica e resposta bruta). ${prompts.size} versão(ões) distinta(s) de instrução de sistema e ${rubricas.size} versão(ões) de rubrica foram usadas no período.`);
    for (const [k, e] of porModelo) { const [prov, mod] = k.split("|"); T.push(`- ${prov === "anthropic" ? "Anthropic" : prov === "google" ? "Google" : prov} ${mod}: ${e.n} chamada(s)${e.de !== "9999" ? ` entre ${e.de} e ${e.ate}` : ""}${e.reserva ? `, das quais ${e.reserva} atendidas pelo provedor de reserva` : ""}.`); }
    T.push("Os textos dos estudantes foram enviados aos provedores sem nome nem e-mail. [A PREENCHER: temperatura, política de retenção dos provedores e versões de modelo, conforme o contrato de uso]");
  } else T.push("Não há registros de IA neste pacote. [A PREENCHER]");
  lacunas.push("parâmetros de geração e política de dados dos provedores de IA");
  if (pares.length) T.push(`A concordância entre a nota da IA e a nota final do docente foi avaliada em ${pares.filter((p) => p.nota_ia !== "" && p.nota_humana !== "").length} pares.`);

  T.push("## Coleta, pseudonimização e análise");
  T.push(`Além das produções dos estudantes, foi registrado o log de eventos pedagógicos (${nEventos} eventos: tipo do passo, horário, tamanho e intervalo; sem tecla por tecla e sem o conteúdo digitado). Nomes e e-mails foram substituídos por um código por estudante, calculado por HMAC-SHA256 com chave secreta específica do projeto; o mesmo estudante tem códigos diferentes em projetos diferentes. ${r.incluiu_texto ? "O texto livre foi incluído após limpeza automática de nomes e e-mails." : "O texto livre não foi incluído na base de análise."}`);
  T.push("Análise estatística: [A PREENCHER: desfechos primário e secundários, testes, ajustes por covariáveis, software]. Para a concordância usam-se viés e limites de concordância de Bland-Altman, correlação intraclasse ICC(2,1) e kappa ponderado.");
  lacunas.push("hipóteses, desfechos e plano de análise estatística", "declaração de disponibilidade de dados e de uso de IA na redação");

  return { texto: T.join("\n\n"), lacunas };
}
