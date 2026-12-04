import { describe, expect, it } from "vitest";
import { notaDeRevisao, notaFinal, notaRevisaoDoc } from "../../supabase/functions/_shared/nota-final";
import { notaDaRodada, notaDoRegistro } from "../../supabase/functions/_shared/nota-anamnese";
import { computeFormScore } from "../../supabase/functions/_shared/form-score";
import { notaFinalReconV2 } from "@/lib/recon-v2-nota";
import { notaDaRodada as notaDaRodadaFront } from "@/lib/anamnese-registro";

const campo = (id: string, max: number, na = false) => ({ id, type: "radio", max_score: max, options: ["Sim", "Parcial", "Não"], option_scores: { "0": max, "1": max / 2, "2": 0 }, ...(na ? { allow_na: true } : {}) });

describe("nota final no servidor (SOAP e Reconciliação v2)", () => {
  it("80% rubrica + 20% revisão; sem revisão vale só a rubrica; sem rubrica não há nota", () => {
    expect(notaFinal(8, 6)).toBeCloseTo(7.6);
    expect(notaFinal(8, null)).toBe(8);
    expect(notaFinal(null, 6)).toBeNull();
  });
  it("bate com a conta do front (Reconciliação)", () => {
    expect(notaFinal(7.5, 9)).toBeCloseTo(notaFinalReconV2(7.5, 9)!, 2);
  });
  it("nota da revisão sobre o checklist, com 'Sim'=tudo, 'Parcial'=metade", () => {
    const campos = [campo("a", 5), campo("b", 5)];
    expect(notaDeRevisao(campos, { a: "Sim", b: "Sim" })).toBe(10);
    expect(notaDeRevisao(campos, { a: "Sim", b: "Parcial" })).toBe(7.5);
    expect(notaDeRevisao(campos, null)).toBeNull();
  });
  it("revisão da Documentação: item em branco não tem nota", () => {
    const todos: Record<string, string> = Object.fromEntries(["rv-destino", "rv-sbar", "rv-cobertura", "rv-grade", "rv-linguagem", "rv-alertas", "rv-coerencia", "rv-usaria"].map((i) => [i, "sim"]));
    expect(notaRevisaoDoc(todos, [])).toBe(10);
    expect(notaRevisaoDoc({ ...todos, "rv-sbar": "parcial" }, [])).toBe(9.38);
    expect(notaRevisaoDoc({ ...todos, "rv-sbar": undefined as any }, [])).toBeNull();
  });
});

describe("teto da nota (servidor)", () => {
  it("escala e total não passam do máximo, e valor negativo vale 0", () => {
    const f = [{ id: "e", type: "scale", max_score: 5, scale_max: 5 }];
    expect(computeFormScore(f, { e: 999 })).toBe(5);
    expect(computeFormScore(f, { e: -3 })).toBe(0);
  });
});

describe("anamnese: servidor igual ao front", () => {
  it("registro ausente vale 0 e as duas cópias coincidem", () => {
    expect(notaDaRodada(8, 6, null, true)).toBeCloseTo(notaDaRodadaFront(8, 6, null, true).nota);
    expect(notaDaRodada(8, 6, 10)).toBeCloseTo(notaDaRodadaFront(8, 6, 10).nota);
    expect(notaDaRodada(null, null, null, true)).toBe(0);
  });
  it("só registro confirmado conta", () => {
    expect(notaDoRegistro({ score: 7, registro: { confirmado: false } })).toBeNull();
    expect(notaDoRegistro({ score: 7, registro: { confirmado: true } })).toBe(7);
  });
});
