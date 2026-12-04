import { describe, expect, it } from "vitest";
import { RUBRICA_RECON } from "@/lib/rubrica-metodologia/recon";
import { RUBRICA_DOC } from "@/lib/rubrica-metodologia/doc";
import { RECON_V2_CRITERIOS } from "@/lib/recon-v2-rubrica";
import { DOC_V2_CRITERIOS } from "@/lib/doc-v2-rubrica";

const crit = (i: { dominios: { criterios: any[] }[] }) => i.dominios.flatMap((d) => d.criterios);

describe("aba Rubrica e metodologia da Reconciliação e da Documentação", () => {
  it("Reconciliação cobre os critérios do código, com 5 níveis, soma 10 e revisão de 8 itens", () => {
    const [r, rev] = RUBRICA_RECON.instrumentos;
    expect(crit(r).map((c) => c.label)).toEqual(RECON_V2_CRITERIOS.map((c) => c.label));
    crit(r).forEach((c) => expect(c.niveis, c.label).toHaveLength(5));
    expect(crit(r).reduce((s, c) => s + c.peso, 0)).toBeCloseTo(10, 10);
    expect(crit(rev)).toHaveLength(8);
    expect(crit(rev).reduce((s, c) => s + c.peso, 0)).toBeCloseTo(10, 10);
  });
  it("Documentação cobre os 10 critérios, marca os de paciente virtual e soma 10", () => {
    const [r, extras, rev] = RUBRICA_DOC.instrumentos;
    expect(crit(r)).toHaveLength(DOC_V2_CRITERIOS.length);
    crit(r).forEach((c) => expect(c.niveis, c.label).toHaveLength(5));
    expect(crit(r).filter((c) => c.condicao)).toHaveLength(2);
    expect(crit(r).reduce((s, c) => s + c.peso, 0)).toBeCloseTo(10, 10);
    expect(crit(extras)).toHaveLength(4);
    expect(crit(rev)).toHaveLength(8);
  });
  it("as duas notas são 80/20", () => {
    expect(RUBRICA_RECON.nota.partes.map((p) => p.pct)).toEqual([80, 20]);
    expect(RUBRICA_DOC.nota.partes.map((p) => p.pct)).toEqual([80, 20]);
  });
});
