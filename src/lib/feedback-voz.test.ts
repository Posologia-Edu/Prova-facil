import { describe, expect, it } from "vitest";
import { EXEMPLOS_DE_TOM, conferirFeedback, sistemaFeedback } from "../../supabase/functions/_shared/feedback-voz";

const [exA, exB] = EXEMPLOS_DE_TOM.split(/EXEMPLO B[^\n]*\n/).map((s) => s.replace(/^EXEMPLO A[^\n]*\n/, "").trim());

describe("guia de voz do feedback", () => {
  it("os dois exemplos aprovados passam na própria conferência", () => {
    expect(conferirFeedback(exA, 7.55)).toEqual([]);
    expect(conferirFeedback(exB, 9.75)).toEqual([]);
  });
  it("pega as marcas de texto de IA que o professor rejeitou", () => {
    const ruim = "**Resumo**\nVocês demonstraram excelente entendimento. No entanto, houve um tropeço na dose — conforme o espelho.\n- Pontos Positivos: perfeito.";
    const p = conferirFeedback(ruim, 7.5).join(" | ");
    expect(p).toMatch(/travessão/);
    expect(p).toMatch(/título, lista ou negrito/);
    expect(p).toMatch(/palavras proibidas/);
  });
  it("não deixa citar a nota nem a IA", () => {
    expect(conferirFeedback("A IA deu nota 7,5 a vocês. ".repeat(10), 7.5).join(" ")).toMatch(/IA|nota numérica/);
  });
  it("confere o tamanho pela nota", () => {
    expect(conferirFeedback("Texto curto demais para uma nota baixa.", 5).join(" ")).toMatch(/curto demais/);
  });
  it("o pedido muda o tratamento entre dupla e aluno", () => {
    expect(sistemaFeedback("dupla")).toMatch(/vocês/);
    expect(sistemaFeedback("aluno")).toMatch(/você/);
  });
});
