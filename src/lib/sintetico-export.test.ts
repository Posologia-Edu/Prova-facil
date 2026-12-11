import { describe, it, expect } from "vitest";
import { tabelasSintetico, scriptRSintetico, montarZipSintetico } from "./sintetico-export";

const runs = [{ id: "r1", created_at: "2026-12-11", patient_id: "p1", patient_name: "Caso", level: "fraco", planted: false, turns: 4, student_forced: "google", status: "ok", manipulation: { falas: 4, perguntas: 1, alergias: false }, transcript: [{ role: "user", content: "oi, tudo bem?" }, { role: "assistant", content: "tudo" }] }];
const correcoes = [{ run_id: "r1", grader_provider: "anthropic", repetition: 1, idcg_score: 2.4, idcg_output: { idcg_empathy: 2, unsafe_conducts: [{ description: "x", severity: 2 }] }, isc_count: 1, status: "ok" }];
const humanas = [{ run_id: "r1", ordem: 1, rated_at: "2026-12-12", idcg_score: 2, unsafe_conducts: [], isc_count: 0 }];

describe("exportação do aluno sintético", () => {
  it("cada linha tem o mesmo número de colunas do cabeçalho", () => {
    const t = tabelasSintetico({ runs, correcoes, humanas });
    for (const tab of Object.values(t)) for (const l of tab.linhas) expect(l.length).toBe(tab.colunas.length);
    expect(t.conversas.linhas.length).toBe(2);
    expect(t.execucoes.linhas[0][t.execucoes.colunas.indexOf("na_subamostra_humana")]).toBe(true);
  });
  it("monta o zip e o script R não traz interpolação perdida", async () => {
    expect(scriptRSintetico()).not.toContain("${");
    expect((await montarZipSintetico({ runs, correcoes, humanas })).size).toBeGreaterThan(500);
  });
});
