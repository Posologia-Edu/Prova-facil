import { describe, expect, it } from "vitest";
import { RUBRICA_SOAP } from "@/lib/rubrica-metodologia/soap";
import { SOAP_V2_CRITERIOS } from "@/lib/soap-v2-rubrica";

describe("aba Rubrica e metodologia do SOAP", () => {
  const [rubrica, revisao] = RUBRICA_SOAP.instrumentos;
  const criterios = (i: typeof rubrica) => i.dominios.flatMap((d) => d.criterios);
  it("cobre todos os critérios do código, com 5 níveis, e soma 10", () => {
    expect(criterios(rubrica).map((c) => c.label)).toEqual(SOAP_V2_CRITERIOS.map((c) => c.label));
    criterios(rubrica).forEach((c) => expect(c.niveis, c.label).toHaveLength(5));
    expect(criterios(rubrica).reduce((s, c) => s + c.peso, 0)).toBeCloseTo(10, 10);
  });
  it("revisão por pares: 8 itens somando 10", () => {
    expect(criterios(revisao)).toHaveLength(8);
    expect(criterios(revisao).reduce((s, c) => s + c.peso, 0)).toBeCloseTo(10, 10);
  });
  it("nota 80/20", () => expect(RUBRICA_SOAP.nota.partes.map((p) => p.pct)).toEqual([80, 20]));
});
