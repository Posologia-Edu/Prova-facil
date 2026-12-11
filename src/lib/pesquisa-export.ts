import JSZip from "jszip";

/** Resposta da função pesquisa-exportar. */
export interface ExportResposta {
  ok: boolean;
  projeto: { titulo: string; parecer: string | null; aprovado_em: string; situacao: string; termo_versao: number };
  gerado_em: string;
  incluiu_texto: boolean;
  limpeza_substituicoes: number;
  alunos: { total: number; aceitos: number; recusaram: number; revogaram: number; pendentes: number };
  exclusoes: Record<string, Record<string, number>>;
  instrumentos: { chave: string; titulo: string; modulo: string; momentos: string[]; itens: { id: string; text: string; reverse?: boolean }[]; escala: number[]; rotulos: Record<string, string> | null; referencia: string | null; validada: boolean }[];
  turmas: { modulos: string[]; condicao: string }[];
  vinheta?: { vinhetas: { vinheta: string; titulo: string; caso: string; pergunta: string; opcoes: { id: string; text: string }[]; pedido_de_justificativa: string }[]; rubrica_versao: string; rubrica: { id: string; label: string; weight: number; descricao: string }[] };
  tabelas: Record<string, { colunas: string[]; linhas: unknown[][]; descricoes: Record<string, string> }>;
}

const csvCelula = (v: unknown): string => {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const csv = (colunas: string[], linhas: unknown[][]) => "\uFEFF" + [colunas, ...linhas].map((l) => l.map(csvCelula).join(",")).join("\r\n") + "\r\n";

const MOTIVOS: Record<string, string> = {
  antes_da_aprovacao_do_cep: "atividade anterior à data de aprovação do CEP",
  sem_aceite_ou_revogado: "aluno sem aceite do termo vigente, ou que revogou",
  integrante_sem_aceite: "algum integrante do grupo ou da dupla sem aceite ou com consentimento revogado",
};

export function dicionarioCsv(r: ExportResposta): string {
  const linhas: unknown[][] = [];
  for (const [tabela, t] of Object.entries(r.tabelas)) for (const c of t.colunas) linhas.push([`${tabela}.csv`, c, t.descricoes[c] || ""]);
  return csv(["arquivo", "coluna", "descricao"], linhas);
}

export function leiame(r: ExportResposta): string {
  const ex = Object.entries(r.exclusoes).flatMap(([mod, m]) => Object.entries(m).map(([mot, n]) => `- ${mod}: ${n} registro(s) fora, ${MOTIVOS[mot] || mot}`));
  const tabelas = Object.entries(r.tabelas).map(([n, t]) => `- ${n}.csv: ${t.linhas.length} linha(s)`);
  const instr = r.instrumentos.map((i) => `- ${i.titulo} (chave ${i.chave}; ${i.validada ? "validada, ver referência" : "instrumento do projeto, sem validação"})${i.referencia ? `: ${i.referencia}` : ""}`);
  return `# Pacote de dados: ${r.projeto.titulo}

Gerado em ${r.gerado_em}. Parecer do CEP: ${r.projeto.parecer || "não informado"}; aprovação em ${r.projeto.aprovado_em}. Termo de consentimento, versão ${r.projeto.termo_versao}.

## Quem entra
Alunos das turmas vinculadas: ${r.alunos.total}. Aceitaram a versão vigente do termo: ${r.alunos.aceitos}. Recusaram: ${r.alunos.recusaram}. Revogaram: ${r.alunos.revogaram}. Sem resposta: ${r.alunos.pendentes}.
Só entram atividades de quem aceitou e não revogou, feitas a partir da data de aprovação do CEP. Em atividade de grupo ou dupla, todos os integrantes precisam ter aceitado.

## Exclusões
${ex.length ? ex.join("\n") : "- nenhum registro foi excluído por essas regras."}

## Identificação
Nomes e e-mails não aparecem. Cada aluno tem um código (id_pesq) calculado só para este projeto; o mesmo aluno tem outro código em outro projeto. Quem tem a chave do projeto e a lista de e-mails consegue refazer os códigos. Guarde este pacote como dado de pesquisa, não o publique como está.
${r.incluiu_texto ? `\n## Texto livre\nO pacote inclui conversas e respostas escritas. Nomes e e-mails dos alunos e colegas das turmas foram trocados automaticamente por [NOME] e [EMAIL] (${r.limpeza_substituicoes} troca(s)). A limpeza não é perfeita: nomes de terceiros, apelidos e dados indiretos podem permanecer. Revise antes de compartilhar.\n` : "\n## Texto livre\nNão incluído: conversas e respostas escritas ficaram de fora, só tamanhos e metadados.\n"}
## Arquivos
${tabelas.join("\n")}
- dicionario.csv: descrição de cada coluna
- analise.R: script em R com as análises-base
- metadados.json: dados deste pacote em formato de máquina

## Instrumentos
${instr.length ? instr.join("\n") : "- nenhum instrumento aplicado."}

## Notas sobre as notas
- nota_ia e nota_humana estão em 0 a 10. Em vp, nota_ia é a nota final antes de qualquer ajuste do docente e nota_humana é a nota vigente; se o docente não ajustou, as duas são iguais (ajustada_pelo_docente = FALSE) e isso NÃO prova concordância ativa.
- Em doc, nota_ia é recalculada da resposta bruta da IA e dos critérios guardados; fica vazia quando os critérios não foram guardados.
- Júri: juri_avaliacoes traz a nota vigente (nota) e, em nota_original_ia, a nota geral que a IA deu antes de qualquer edição do docente. A nota original só existe nas correções feitas depois de esse campo existir; nas anteriores fica vazia.
- Júri, colegas: juri_pares.csv traz a avaliação entre colegas (preparação, atuação e colaboração, 0 a 5). Cada integrante avalia os OUTROS do próprio grupo, então mede contribuição individual dentro do grupo, não o desempenho do grupo. Comparar a média dos colegas com a nota do grupo é uma associação, não uma concordância entre avaliadores. A sessao_id liga com juri_avaliacoes.csv. Em todas as tabelas do Júri, grupo_cod é o código estável do grupo (use como agrupador no modelo; a unidade de análise é o grupo) e papel é o papel do grupo no caso (acusação, defesa ou júri). A rubrica da IA do Júri (pesos e critérios) está em ia_registros pela versão da rubrica.
- Júri, argumentos escritos: juri_argumentos.csv traz uma linha por resposta longa (30 caracteres ou mais) de cada campo dos formulários do Júri, com papel, pergunta, tamanho e, se você pediu o texto limpo, o texto. codigo_ia é o código dado pela IA no livro de códigos de argumentos e codigo_humano o do revisor (só nas unidades revisadas na amostra); livro_versao diz qual versão do livro valeu. O livro inicial é um ponto de partida do projeto, SEM validação na literatura; o kappa IA × revisor da tela de codificação é a evidência de confiabilidade. A unidade de análise continua sendo o grupo.
- Vinheta ética (estudo do Júri): vinheta_respostas.csv traz uma linha por resposta, antes (pre) e depois (pos), com a nota da IA, a do segundo juiz e a do docente (só na subamostra cega). Os dois casos (A e B), as opções e a rubrica estão em vinheta.json. A rubrica é do projeto e NÃO tem validação psicométrica: a validade da nota vem da concordância IA × docente (pares_ia_humano.csv) e IA × IA (pares_ia_ia.csv), módulo "vinheta". A IA e o docente não viram o momento (antes ou depois) nem a turma. Há duas vinhetas equivalentes (coluna vinheta: A ou B) e cada aluno responde uma no antes e a outra no depois, em ordem cruzada (coluna ordem: AB ou BA), o que separa a diferença entre as vinhetas da mudança do aluno. NÃO há turma de comparação: o desenho é antes e depois no mesmo grupo e não permite afirmar que o Júri causou a mudança (efeito de ter estudado o processo, de repetir a tarefa e de amadurecimento ficam misturados).
- Anamnese: o par IA × docente cobre só o registro escrito. nota_humana é a pontuação que o docente confirmou; nota_ia é a sugestão da IA e fica vazia nas respostas pontuadas à mão ou corrigidas antes de a saída ser registrada por resposta.
- Paciente Virtual: o segundo juiz (pares_ia_ia) tem duas escalas separadas: vp (IDCG, 1 a 5) e vp_nota (nota final, 0 a 10).
- Provas: provas_sessoes e provas_respostas trazem acerto, pontos e a confiança por item (1 pouca, 2 média, 3 muita). A confiança só existe nas provas em que o docente ligou a opção e só em questões objetivas.
- Experimento de correção (cego x assistido): correcoes.csv traz, por registro e por corretor, o braço sorteado, a nota antes de ver a IA, a nota final, a primeira sugestão da IA (nota_ia_original) e os horários. O sorteio vale para a turma toda; só entram registros de quem aceitou. A subamostra comum (origem = subamostra) é sempre cega e deve ser analisada à parte, porque o cegamento nela não foi sorteado. pares_docente_docente.csv traz a nota do docente e a do segundo corretor (por link) nessa subamostra.
- Provas: nas dissertativas, pares_ia_humano.csv traz os pontos normalizados para 0 a 10 (nota_ia = primeira sugestão da IA; nota_humana = nota final do docente); provas_respostas.csv traz nota_ia, nota_docente e situacao_correcao.
- Feedback da anamnese (E6): feedback_ia.csv traz o braço sorteado (Claude ou Gemini), o provedor que respondeu, as tentativas e a proporção de palavras do texto da IA mantidas no texto final do professor. feedback_avaliacoes.csv traz a avaliação cega por avaliador, e feedback_percepcao.csv a percepção do aluno. O professor e o aluno não sabiam qual IA escreveu, mas o estilo pode ter denunciado.
- O modelo de IA de cada correção está em ia_registros.csv e em pares_ia_humano.csv (provedor, modelo, rubrica_versao).
`;
}

export function scriptR(r: ExportResposta): string {
  const tem = (n: string) => !!r.tabelas[n]?.linhas.length;
  return `# Análises-base do projeto "${r.projeto.titulo}"
# Rode com a pasta do pacote como diretório de trabalho. Pacotes: readr, dplyr, tidyr, irr, lme4, ggplot2.
suppressPackageStartupMessages({ library(readr); library(dplyr); library(tidyr) })
ler <- function(f) if (file.exists(f)) read_csv(f, show_col_types = FALSE) else NULL

# 1. Participantes por condição e semestre
part <- ler("participantes.csv")
if (!is.null(part)) print(part |> count(condicao_turma, semestre))
${tem("pares_ia_humano") ? `
# 2. Concordância IA x docente (E2)
pares <- ler("pares_ia_humano.csv") |> filter(!is.na(nota_ia), !is.na(nota_humana))
resumo <- pares |> group_by(modulo, provedor) |>
  summarise(n = n(), vies = mean(nota_ia - nota_humana), dp_dif = sd(nota_ia - nota_humana),
            lim_inf = vies - 1.96 * dp_dif, lim_sup = vies + 1.96 * dp_dif,
            dentro_de_1 = mean(abs(nota_ia - nota_humana) <= 1),
            rho = suppressWarnings(cor(nota_ia, nota_humana, method = "spearman")), .groups = "drop")
print(resumo)
# Correlação intraclasse (2 avaliadores, concordância absoluta), por módulo
if (requireNamespace("irr", quietly = TRUE)) {
  for (m in unique(pares$modulo)) {
    d <- pares |> filter(modulo == m)
    if (nrow(d) >= 5) { cat("\\nICC (", m, ")\\n"); print(irr::icc(cbind(d$nota_ia, d$nota_humana), model = "twoway", type = "agreement", unit = "single")$value) }
  }
}
# Atenção: linhas com ajustada_pelo_docente == FALSE podem ser aceite sem revisão; faça também a análise só com as ajustadas.
` : ""}${tem("correcoes") ? `
# 2b. Experimento de correção: o braço muda a nota final? (modelo misto; docente como efeito aleatório)
cor <- ler("correcoes.csv") |> filter(papel == "principal", !is.na(nota_final), origem == "sorteio")
if (nrow(cor) >= 10 && requireNamespace("lme4", quietly = TRUE)) {
  cor <- cor |> mutate(nota_final_10 = ifelse(escala == "pontos", 10 * nota_final / pontos_max, nota_final),
                       ia_10 = ifelse(escala == "pontos", 10 * nota_ia_original / pontos_max, nota_ia_original),
                       dif_abs = abs(nota_final_10 - ia_10)) |> filter(!is.na(dif_abs))
  # Quanto a nota final se afasta da IA em cada braço (esperado: menor no assistido, por ancoragem)
  # Efeitos aleatórios só entram quando há mais de um nível e repetição (com um único docente, lmer recusa (1 | avaliador)).
  ef <- c(if (n_distinct(cor$avaliador) > 1) "(1 | avaliador)", if (n_distinct(cor$id_pesq) < nrow(cor)) "(1 | id_pesq)")
  efx <- c("braco", if (n_distinct(cor$modulo) > 1) "modulo")
  fm <- as.formula(paste("dif_abs ~", paste(c(efx, ef), collapse = " + ")))
  m <- tryCatch(if (length(ef)) lme4::lmer(fm, data = cor) else lm(fm, data = cor), error = function(e) { message("Modelo não ajustado: ", conditionMessage(e)); NULL })
  if (!is.null(m)) print(summary(m))
}
# Subamostra comum (sempre cega): confiabilidade entre os dois docentes
dd <- ler("pares_docente_docente.csv")
if (!is.null(dd) && nrow(dd) >= 5 && requireNamespace("irr", quietly = TRUE)) {
  for (m in unique(dd$modulo)) {
    d <- dd |> filter(modulo == m, !is.na(nota_docente1), !is.na(nota_docente2))
    if (nrow(d) >= 5) { cat("\\nICC docente 1 x docente 2 (", m, ")\\n"); print(irr::icc(cbind(d$nota_docente1, d$nota_docente2), model = "twoway", type = "agreement", unit = "single")$value) }
  }
}
` : ""}${tem("feedback_ia") ? `
# 2c. Feedback da anamnese (E6): Claude x Gemini
fb <- ler("feedback_ia.csv")
print(fb |> group_by(braco) |> summarise(n = n(), mantidas_media = mean(palavras_mantidas, na.rm = TRUE), tentativas_media = mean(tentativas)))
av <- ler("feedback_avaliacoes.csv")
if (!is.null(av) && nrow(av) > 0) {
  print(av |> group_by(braco) |> summarise(n = n(), across(c(fidelidade, ausencias, tom), mean)))
  print(av |> count(braco, invencao))
  # Concordância entre os avaliadores cegos (fidelidade)
  largo <- av |> select(rodada_id, avaliador, fidelidade) |> pivot_wider(names_from = avaliador, values_from = fidelidade)
  if (requireNamespace("irr", quietly = TRUE) && ncol(largo) >= 3) { mm <- as.matrix(largo[, -1]); mm <- mm[complete.cases(mm), , drop = FALSE]; if (nrow(mm) >= 5) print(irr::icc(mm, model = "twoway", type = "agreement", unit = "single")$value) }
}
pc <- ler("feedback_percepcao.csv")
if (!is.null(pc) && nrow(pc) > 0) print(pc |> group_by(braco) |> summarise(n = n(), across(c(descreveu, util, justo, motivou, mudaria), mean)))
` : ""}${tem("instrumentos_escores") ? `
# 3. Instrumentos antes e depois (escore por aluno)
esc <- ler("instrumentos_escores.csv")
largo <- esc |> select(id_pesq, instrumento, momento, escore) |> pivot_wider(names_from = momento, values_from = escore)
if (all(c("pre", "pos") %in% names(largo))) {
  for (i in unique(largo$instrumento)) {
    d <- largo |> filter(instrumento == i, !is.na(pre), !is.na(pos))
    if (nrow(d) >= 5) { cat("\\n", i, ": n =", nrow(d), "\\n"); print(wilcox.test(d$pos, d$pre, paired = TRUE, exact = FALSE)) }
  }
}
` : ""}${tem("vinheta_respostas") ? `
# 3b. Vinheta ética antes e depois (estudo do Júri), nota da IA com rubrica fixa
vg <- ler("vinheta_respostas.csv") |> filter(!is.na(nota_ia))
vl <- vg |> select(id_pesq, momento, vinheta, ordem, nota_ia) |> pivot_wider(names_from = momento, values_from = c(nota_ia, vinheta)) |> filter(!is.na(nota_ia_pre), !is.na(nota_ia_pos))
cat("\\nVinheta: alunos com antes e depois =", nrow(vl), "\\n")
print(vl |> summarise(n = n(), pre = mean(nota_ia_pre), pos = mean(nota_ia_pos), mudanca = mean(nota_ia_pos - nota_ia_pre)))
# Sem turma de comparação: antes e depois no MESMO grupo. A ordem cruzada (AB x BA) separa a dificuldade das vinhetas da mudança do aluno.
vl$ordem <- factor(vl$ordem)
if (nrow(vl) >= 10) {
  print(t.test(vl$nota_ia_pos, vl$nota_ia_pre, paired = TRUE))
  # Mudança (depois - antes) por ordem: se AB e BA mudam em sentidos opostos, a diferença entre as vinhetas pesa mais que o Júri.
  print(vl |> group_by(ordem) |> summarise(n = n(), mudanca = mean(nota_ia_pos - nota_ia_pre)))
  if (n_distinct(vl$ordem) > 1) print(summary(lm(I(nota_ia_pos - nota_ia_pre) ~ ordem, data = vl)))
}
# Validade da nota da IA: IA x docente na subamostra cega e IA x segundo juiz (ver pares_ia_humano.csv e pares_ia_ia.csv, modulo "vinheta").
` : ""}${tem("eventos") ? `
# 4. Eventos: passos por aluno e módulo
ev <- ler("eventos.csv")
print(ev |> count(modulo, evento) |> arrange(modulo, desc(n)))
# Para ENA ou análise de padrões sequenciais, use id_pesq, modulo, evento e em (ordenados por tempo).
` : ""}${tem("vp_mensagens") ? `
# 5. Paciente virtual: tamanho das falas do aluno por sessão
msg <- ler("vp_mensagens.csv")
print(msg |> filter(papel == "user") |> group_by(sessao_id) |> summarise(falas = n(), caracteres_medios = mean(caracteres)))
` : ""}`;
}

export async function montarZip(r: ExportResposta): Promise<Blob> {
  const zip = new JSZip();
  for (const [nome, t] of Object.entries(r.tabelas)) zip.file(`${nome}.csv`, csv(t.colunas, t.linhas));
  zip.file("dicionario.csv", dicionarioCsv(r));
  zip.file("LEIA-ME.md", leiame(r));
  zip.file("analise.R", scriptR(r));
  if (r.vinheta) zip.file("vinheta.json", JSON.stringify(r.vinheta, null, 2));
  zip.file("metadados.json", JSON.stringify({ projeto: r.projeto, gerado_em: r.gerado_em, incluiu_texto: r.incluiu_texto, alunos: r.alunos, exclusoes: r.exclusoes, instrumentos: r.instrumentos, turmas: r.turmas }, null, 2));
  return zip.generateAsync({ type: "blob" });
}
