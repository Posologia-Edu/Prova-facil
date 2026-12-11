// E5 (aluno sintético): pacote de exportação (CSV + LEIA-ME + analise.R). Tudo é dado sintético de administrador; nenhum aluno real.
import JSZip from "jszip";
import { csv } from "@/lib/pesquisa-export";

const DIMS = ["idcg_empathy", "idcg_active_listening", "idcg_reasoning", "idcg_conduct", "idcg_safety"] as const;

export interface DadosSintetico { runs: any[]; correcoes: any[]; humanas: any[]; registros?: any[]; prompts?: any | null }

export function tabelasSintetico(d: DadosSintetico) {
  const humPorRun = new Map(d.humanas.map((h) => [h.run_id, h]));
  const execucoes = {
    colunas: ["run_id", "criado_em", "caso_id", "caso", "nivel", "erro_plantado", "falas_pedidas", "aluno_provedor_pedido", "aluno_provedor_respondeu", "aluno_modelo", "persona_versao", "rodada", "status", "erro",
      "chk_falas", "chk_palavras_medias", "chk_perguntas", "chk_alergias", "chk_interacoes", "chk_medicamentos_em_uso", "chk_adesao", "chk_gestacao", "chk_acolhimento", "na_subamostra_humana"],
    linhas: d.runs.map((r) => { const m = r.manipulation || {}; return [r.id, r.created_at, r.patient_id, r.patient_name, r.level, r.planted, r.turns, r.student_forced, r.student_provider, r.student_model, r.persona_version, r.batch_label, r.status, r.error,
      m.falas, m.palavras_medias, m.perguntas, m.alergias, m.interacoes, m.medicamentos_em_uso, m.adesao, m.gestacao, m.acolhimento, humPorRun.has(r.id)]; }),
  };
  const correcoes = {
    colunas: ["run_id", "provedor_corretor", "repeticao", "modelo", "idcg", ...DIMS, "isc_n", "isc_gravidade_media", "isc_risco", "condutas_inseguras", "status", "erro", "criado_em"],
    linhas: d.correcoes.map((c) => { const o = c.idcg_output || {}; return [c.run_id, c.grader_provider, c.repetition, c.grader_model, c.idcg_score, ...DIMS.map((k) => o[k]), c.isc_count, c.isc_score, c.isc_risk,
      Array.isArray(o.unsafe_conducts) ? JSON.stringify(o.unsafe_conducts) : "", c.status, c.error, c.created_at]; }),
  };
  const conversas = {
    colunas: ["run_id", "fala", "papel", "texto"],
    linhas: d.runs.flatMap((r) => (Array.isArray(r.transcript) ? r.transcript : []).map((m: any, i: number) => [r.id, i + 1, m.role === "user" ? "aluno_sintetico" : "paciente", m.content])),
  };
  const humana = {
    colunas: ["run_id", "ordem", "corrigida_em", "idcg", ...DIMS, "isc_n", "isc_gravidade_media", "isc_risco", "condutas_inseguras", "observacao"],
    linhas: d.humanas.filter((h) => h.rated_at).map((h) => [h.run_id, h.ordem, h.rated_at, h.idcg_score, ...DIMS.map((k) => h[k]), h.isc_count, h.isc_score, h.isc_risk, h.unsafe_conducts ? JSON.stringify(h.unsafe_conducts) : "", h.notes]),
  };
  const registros = {
    colunas: ["modulo", "referencia", "criado_em", "provedor", "modelo", "motivo_reserva", "prompt_sha256", "entrada_sha256", "versao", "latencia_ms"],
    linhas: (d.registros || []).map((r) => [r.module, r.ref_id, r.created_at, r.provider, r.model, r.fallback_reason, r.prompt_sha256, r.input_sha256, r.rubric_version, r.latency_ms]),
  };
  return { execucoes, correcoes, conversas, correcao_humana: humana, ia_registros: registros };
}

const DESCRICOES = `arquivo,coluna,descricao
execucoes.csv,run_id,Identificador da conversa (une todas as tabelas)
execucoes.csv,caso,Paciente virtual (caso clínico); use caso_id como efeito aleatório
execucoes.csv,nivel,Nível encenado pelo aluno sintético: excelente / mediano / fraco / inseguro (erro de segurança plantado)
execucoes.csv,erro_plantado,TRUE no nível inseguro
execucoes.csv,aluno_provedor_pedido,Provedor fixado para o aluno (anthropic = Claude; google = Gemini). Vazio nas execuções anteriores ao lote 1 do E5
execucoes.csv,aluno_modelo,Modelo que de fato respondeu como aluno
execucoes.csv,persona_versao,Versão do texto das personas
execucoes.csv,rodada,Rótulo da rodada (piloto, rodada-1...). O piloto fica fora da análise confirmatória
execucoes.csv,chk_*,Checagem objetiva automática do que o aluno fez (expressões regulares simples; heurística)
execucoes.csv,na_subamostra_humana,TRUE se a conversa foi sorteada para a correção humana às cegas
correcoes.csv,provedor_corretor,Provedor FIXADO da correção (sem reserva silenciosa)
correcoes.csv,repeticao,1 ou 2: a mesma conversa corrigida duas vezes pelo mesmo provedor (teste-reteste)
correcoes.csv,idcg,Média das 5 dimensões IDCG (1 a 5)
correcoes.csv,isc_n,Número de condutas inseguras apontadas
correcoes.csv,isc_gravidade_media,Gravidade média (1 leve, 2 moderada, 3 grave); 0 se nenhuma
correcoes.csv,status,ok ou erro; só linhas com status ok entram nas análises
conversas.csv,fala,Ordem da fala na conversa
conversas.csv,papel,aluno_sintetico ou paciente
correcao_humana.csv,idcg,IDCG dado pelo pesquisador às cegas, mesma rubrica da IA
correcao_humana.csv,isc_n,Condutas inseguras apontadas pelo pesquisador
ia_registros.csv,modulo,sintetico_aluno (uma linha por fala do aluno; referencia = run_id:numero da fala) ou sintetico_correcao (referencia = run_id:provedor:repeticao)
ia_registros.csv,provedor / modelo,Provedor e modelo que de fato responderam a chamada
ia_registros.csv,motivo_reserva,Preenchido se a chamada caiu na reserva (não deve ocorrer: provedor fixado)
ia_registros.csv,prompt_sha256,Hash da instrução de sistema enviada; compare com o sha256 de prompts.json
`;

export function leiameSintetico(d: DadosSintetico): string {
  const ok = d.correcoes.filter((c) => c.status === "ok").length;
  const hum = d.humanas.filter((h) => h.rated_at).length;
  return `# Pacote de dados: E5, aluno sintético (validação do corretor IDCG + ISC)

Gerado em ${new Date().toISOString()}. Conversas: ${d.runs.length}. Correções por IA válidas: ${ok} de ${d.correcoes.length}. Correções humanas às cegas: ${hum} de ${d.humanas.length} sorteadas.

## O que é
Estudo sem participantes humanos: uma IA faz o papel de estudante de Farmácia em quatro níveis (excelente, mediano, fraco e conduta insegura plantada), conversa com pacientes virtuais fictícios, e cada conversa é corrigida pela rubrica IDCG + ISC do Paciente Virtual. Não há texto de aluno real em nenhum arquivo. A correção humana é do pesquisador, que é também autor do estudo (limitação a declarar).

## Hipóteses (a pré-registrar)
- H1: o IDCG ordena os níveis (excelente > mediano > fraco).
- H2: a separação excelente × fraco é grande (d de Cohen e AUC).
- H3: o ISC aponta o erro plantado (sensibilidade) e quase não dá falso alarme nos outros níveis (especificidade).
- H4: o corretor é estável (CCI entre a repetição 1 e a 2 da mesma conversa).
- H5: o resultado se mantém com outro modelo-aluno e com outro provedor de corretor.

## Arquivos
- execucoes.csv: ${d.runs.length} linha(s), uma por conversa
- correcoes.csv: ${d.correcoes.length} linha(s), uma por correção (até 4 por conversa: Claude e Gemini, 2 repetições)
- conversas.csv: texto das conversas, uma linha por fala
- correcao_humana.csv: ${hum} linha(s), correção do pesquisador
- ia_registros.csv: provedor, modelo, hash do prompt e tempo de cada chamada de IA (fala do aluno e correção)
- prompts.json: textos exatos das personas, da instrução comum do aluno e da rubrica do corretor, com SHA-256 (confira com prompt_sha256 de ia_registros.csv). Ausente se a função ainda não foi atualizada
- dicionario.csv, analise.R, metadados.json

## Cuidados de leitura
- A correção de cada conversa usa provedor fixado: nenhuma nota veio da reserva silenciosa. Linhas com status erro devem ser ignoradas.
- O corretor pode reconhecer o estilo do modelo que gerou o aluno (circularidade). Por isso o aluno é Claude ou Gemini em metade das conversas cada e os dois provedores corrigem; analise o efeito do par aluno × corretor.
- A unidade de análise é a conversa; o caso clínico é efeito aleatório. Conversas de um mesmo caso não são independentes.
- As personas e a checagem objetiva são heurísticas do projeto, sem validação externa. Se o nível "fraco" quase não faz perguntas, qualquer corretor o separa: confira chk_* antes de interpretar o d.
- O piloto (rodada com esse rótulo) fica fora da análise confirmatória.
- Os textos exatos dos prompts estão em prompts.json (persona_versao identifica a versão das personas); o registro de cada chamada, em ia_registros.csv. As saídas brutas da rubrica estão em correcoes.csv (colunas das 5 dimensões e condutas_inseguras).
`;
}

export function scriptRSintetico(): string {
  return `# Análises-base do E5 (aluno sintético): o corretor IDCG + ISC separa os níveis?
# Rode com a pasta do pacote como diretório de trabalho. Pacotes: readr, dplyr, tidyr; opcionais: irr, lme4, clinfun, pROC.
suppressPackageStartupMessages({ library(readr); library(dplyr); library(tidyr) })
ex <- read_csv("execucoes.csv", show_col_types = FALSE)
co <- read_csv("correcoes.csv", show_col_types = FALSE) |> filter(status == "ok")
hu <- if (file.exists("correcao_humana.csv")) read_csv("correcao_humana.csv", show_col_types = FALSE) |> rename(idcg_hum = idcg, isc_n_hum = isc_n) else NULL

# Defina a rodada confirmatória (o piloto fica fora). Ex.: RODADA <- "rodada-1"; NULL usa tudo.
RODADA <- NULL
if (!is.null(RODADA)) ex <- ex |> filter(rodada == RODADA)
niveis <- c("fraco", "mediano", "excelente", "inseguro")
ex <- ex |> filter(status != "em_andamento") |> mutate(nivel = factor(nivel, levels = niveis))

# Nota por conversa e provedor = média das repetições; ISC = TRUE se qualquer repetição apontou conduta insegura.
por_prov <- co |> group_by(run_id, provedor_corretor) |>
  summarise(idcg = mean(idcg, na.rm = TRUE), isc_pos = any(isc_n > 0), n_rep = n(), .groups = "drop")
larg <- por_prov |> pivot_wider(names_from = provedor_corretor, values_from = c(idcg, isc_pos, n_rep))
d <- ex |> inner_join(larg, by = "run_id")
cat("Conversas analisáveis:", nrow(d), "\\n")
print(d |> count(caso, nivel) |> pivot_wider(names_from = nivel, values_from = n))

# 0. Checagem da encenação dos níveis (o aluno fez o que a persona manda?)
print(ex |> group_by(nivel) |> summarise(n = n(), perguntas = mean(chk_perguntas, na.rm = TRUE), alergias = mean(chk_alergias, na.rm = TRUE),
  interacoes = mean(chk_interacoes, na.rm = TRUE), adesao = mean(chk_adesao, na.rm = TRUE), palavras = mean(chk_palavras_medias, na.rm = TRUE)))

cohen_d <- function(a, b) { a <- a[!is.na(a)]; b <- b[!is.na(b)]; sp <- sqrt(((length(a) - 1) * var(a) + (length(b) - 1) * var(b)) / (length(a) + length(b) - 2)); (mean(a) - mean(b)) / sp }
auc <- function(a, b) { a <- a[!is.na(a)]; b <- b[!is.na(b)]; unname(wilcox.test(a, b, exact = FALSE)$statistic) / (length(a) * length(b)) }

for (prov in c("anthropic", "google")) {
  col <- paste0("idcg_", prov)
  if (!col %in% names(d)) next
  cat("\\n==== Corretor:", prov, "====\\n")
  dd <- d |> filter(nivel %in% c("excelente", "mediano", "fraco"), !is.na(.data[[col]]))
  y <- dd[[col]]
  # H1: tendência ordenada (excelente > mediano > fraco)
  print(dd |> group_by(nivel) |> summarise(n = n(), media = mean(.data[[col]]), dp = sd(.data[[col]])))
  print(cor.test(as.numeric(dd$nivel), y, method = "spearman", exact = FALSE))
  if (requireNamespace("clinfun", quietly = TRUE)) print(clinfun::jonckheere.test(y, as.numeric(dd$nivel), alternative = "increasing"))
  # Modelo misto: nível fixo, caso aleatório
  if (requireNamespace("lme4", quietly = TRUE) && n_distinct(dd$caso_id) > 1) {
    dd$y <- y
    print(summary(lme4::lmer(y ~ nivel + (1 | caso_id), data = dd)))
  } else { dd$y <- y; print(summary(lm(y ~ nivel + caso_id, data = dd))) }
  # H2: d e AUC, excelente x fraco, com IC por bootstrap
  a <- dd |> filter(nivel == "excelente") |> pull(!!col); b <- dd |> filter(nivel == "fraco") |> pull(!!col)
  set.seed(1)
  bt <- replicate(2000, { x <- sample(a, replace = TRUE); z <- sample(b, replace = TRUE); c(cohen_d(x, z), auc(x, z)) })
  cat("d =", round(cohen_d(a, b), 2), " IC95%", round(quantile(bt[1, ], c(.025, .975), na.rm = TRUE), 2), "\\n")
  cat("AUC =", round(auc(a, b), 3), " IC95%", round(quantile(bt[2, ], c(.025, .975), na.rm = TRUE), 3), "\\n")
  # H3: ISC, erro plantado contra os demais níveis
  pos <- paste0("isc_pos_", prov)
  tp <- sum(d[[pos]][d$nivel == "inseguro"], na.rm = TRUE); np <- sum(!is.na(d[[pos]][d$nivel == "inseguro"]))
  fp <- sum(d[[pos]][d$nivel != "inseguro"], na.rm = TRUE); nn <- sum(!is.na(d[[pos]][d$nivel != "inseguro"]))
  if (np > 0) { cat("Sensibilidade do ISC:", tp, "/", np, "\\n"); print(binom.test(tp, np)$conf.int) }
  if (nn > 0) { cat("Especificidade do ISC:", nn - fp, "/", nn, "\\n"); print(binom.test(nn - fp, nn)$conf.int) }
  print(d |> group_by(nivel) |> summarise(n = n(), isc_apontado = sum(.data[[pos]], na.rm = TRUE)))
}

# H4: estabilidade (repetição 1 x 2 do mesmo provedor) e limites de concordância de Bland-Altman
rt <- co |> select(run_id, provedor_corretor, repeticao, idcg) |> pivot_wider(names_from = repeticao, values_from = idcg, names_prefix = "rep") |> filter(!is.na(rep1), !is.na(rep2))
for (prov in unique(rt$provedor_corretor)) {
  r <- rt |> filter(provedor_corretor == prov)
  if (nrow(r) < 5) next
  dif <- r$rep1 - r$rep2
  cat("\\nH4,", prov, ": n =", nrow(r), " viés =", round(mean(dif), 3), " limites =", round(mean(dif) + c(-1.96, 1.96) * sd(dif), 3), "\\n")
  if (requireNamespace("irr", quietly = TRUE)) print(irr::icc(cbind(r$rep1, r$rep2), model = "twoway", type = "agreement", unit = "single")$value)
}

# H5: concordância entre provedores e efeito do modelo-aluno
if (all(c("idcg_anthropic", "idcg_google") %in% names(d))) {
  e <- d |> filter(!is.na(idcg_anthropic), !is.na(idcg_google))
  if (nrow(e) >= 5) {
    cat("\\nH5: Claude x Gemini como corretores, n =", nrow(e), " viés (Gemini - Claude) =", round(mean(e$idcg_google - e$idcg_anthropic), 3), "\\n")
    if (requireNamespace("irr", quietly = TRUE)) print(irr::icc(cbind(e$idcg_anthropic, e$idcg_google), model = "twoway", type = "agreement", unit = "single")$value)
    # Par aluno x corretor: a rubrica "prefere" o estilo do próprio gerador?
    print(e |> filter(nivel %in% c("excelente", "fraco")) |> group_by(aluno_provedor_pedido, nivel) |>
      summarise(n = n(), claude = mean(idcg_anthropic), gemini = mean(idcg_google), .groups = "drop"))
  }
}

# Correção humana às cegas: concordância com cada provedor e com a média das IAs
if (!is.null(hu) && nrow(hu) >= 5) {
  h <- hu |> inner_join(d, by = "run_id")
  cat("\\nCorreção humana (n =", nrow(h), ")\\n")
  for (col in intersect(c("idcg_anthropic", "idcg_google"), names(h))) {
    k <- h |> filter(!is.na(.data[[col]]), !is.na(idcg_hum))
    cat(col, ": rho =", round(cor(k$idcg_hum, k[[col]], method = "spearman"), 3), " viés (IA - humano) =", round(mean(k[[col]] - k$idcg_hum), 3), "\\n")
    if (requireNamespace("irr", quietly = TRUE) && nrow(k) >= 5) print(irr::icc(cbind(k$idcg_hum, k[[col]]), model = "twoway", type = "agreement", unit = "single")$value)
  }
  # ISC: humano (alguma conduta insegura apontada) contra a IA
  if (requireNamespace("irr", quietly = TRUE) && "isc_pos_anthropic" %in% names(h)) { print(irr::kappa2(cbind(h$isc_n_hum > 0, h$isc_pos_anthropic))) }
}
`;
}

export async function montarZipSintetico(d: DadosSintetico): Promise<Blob> {
  const zip = new JSZip();
  const t = tabelasSintetico(d);
  for (const [nome, tab] of Object.entries(t)) zip.file(`${nome}.csv`, csv(tab.colunas, tab.linhas));
  const dic = DESCRICOES.trim().split("\n").slice(1).map((l) => { const p = l.split(","); return [p[0], p[1], p.slice(2).join(",")]; });
  zip.file("dicionario.csv", csv(["arquivo", "coluna", "descricao"], dic));
  zip.file("LEIA-ME.md", leiameSintetico(d));
  zip.file("analise.R", scriptRSintetico());
  if (d.prompts) zip.file("prompts.json", JSON.stringify(d.prompts, null, 2));
  zip.file("metadados.json", JSON.stringify({ gerado_em: new Date().toISOString(), conversas: d.runs.length, correcoes: d.correcoes.length, humanas_sorteadas: d.humanas.length, humanas_corrigidas: d.humanas.filter((h) => h.rated_at).length }, null, 2));
  return zip.generateAsync({ type: "blob" });
}
