import { describe, expect, it } from "vitest";
import { RUBRICA_ANAMNESE, niveisDeAncoras } from "@/lib/rubrica-metodologia/anamnese";
import { observadorV2Template, professorV2Template } from "@/lib/form-templates/pharmacy-avaliacao-anamnese-v2";
import type { FormField } from "@/components/forms/types";

const pontuaveis = (fs: FormField[]) => fs.filter((f) => f.type !== "section_header" && (f.max_score || 0) > 0);

describe("aba Rubrica e metodologia da anamnese", () => {
  const [prof, obs, reg] = RUBRICA_ANAMNESE.instrumentos;
  const soma = (i: typeof prof) => i.dominios.flatMap((d) => d.criterios).reduce((s, c) => s + c.peso, 0);

  it("cada instrumento soma 10 e bate com os formulários que valem nota", () => {
    expect(soma(prof)).toBeCloseTo(10, 10);
    expect(soma(obs)).toBeCloseTo(10, 10);
    expect(soma(reg)).toBeCloseTo(10, 10);
    expect(pontuaveis(professorV2Template.content_json as FormField[]).map((f) => f.label)).toEqual(prof.dominios.flatMap((d) => d.criterios.map((c) => c.label)));
    expect(pontuaveis(observadorV2Template.content_json as FormField[]).map((f) => f.label)).toEqual(obs.dominios.flatMap((d) => d.criterios.map((c) => c.label)));
  });

  it("todos os critérios do professor e do registro têm os 5 níveis", () => {
    for (const c of [...prof.dominios, ...reg.dominios].flatMap((d) => d.criterios)) expect(c.niveis, c.label).toHaveLength(5);
  });

  it("a descrição do formulário traz os mesmos níveis da aba", () => {
    const campos = pontuaveis(professorV2Template.content_json as FormField[]);
    const criterios = prof.dominios.flatMap((d) => d.criterios);
    campos.forEach((f, i) => expect(niveisDeAncoras(f.description)).toEqual(criterios[i].niveis));
  });

  it("composição da nota soma 100%", () => {
    expect(RUBRICA_ANAMNESE.nota.partes.reduce((s, p) => s + p.pct, 0)).toBe(100);
  });
});
