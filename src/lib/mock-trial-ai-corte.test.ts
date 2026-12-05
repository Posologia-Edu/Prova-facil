import { describe, expect, it } from "vitest";
import { terminaNoMeioDaFrase } from "../../supabase/functions/_shared/mock-trial-ai";

describe("terminaNoMeioDaFrase", () => {
  it("peça jurídica que termina em assinatura, cargo ou data não é texto cortado", () => {
    expect(terminaNoMeioDaFrase("Nestes termos, requer a condenação do réu.\n\nBrasília, 5 de março de 2026.\n\n**Promotor de Justiça**")).toBe(false);
    expect(terminaNoMeioDaFrase("Pede deferimento.\n\nDr. Fulano de Tal\nOAB/SP 123.456")).toBe(false);
    expect(terminaNoMeioDaFrase("Pede deferimento.\n\n---\n**Ministério Público do Estado**\n")).toBe(false);
  });
  it("texto que para no meio da frase é detectado", () => {
    expect(terminaNoMeioDaFrase("A omissão da coprocultura com insumo disponível demonstra que a conduta do réu foi imprudente porque a")).toBe(true);
  });
  it("frase completa passa", () => {
    expect(terminaNoMeioDaFrase("Reconhece as incertezas e deixa a valoração ao Conselho de Sentença, sem pedido de condenação absoluto.")).toBe(false);
  });
});
