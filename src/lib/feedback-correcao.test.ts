import { describe, expect, it } from "vitest";
import { correcaoDeJson } from "./feedback-correcao";

describe("correcaoDeJson", () => {
  it("junta os itens com o rótulo da pergunta e o resumo geral", () => {
    const t = correcaoDeJson(
      { q1: { score: 1.25, feedback: "Listaram tudo." }, q2: { score: 0.5, feedback: "Faltou a dose." }, feedback: "Bom, mas a dose." },
      [{ id: "q1", label: "Medicamentos prévios", max_score: 1.25 }, { id: "q2", label: "item_2" }],
    );
    expect(t).toContain("Medicamentos prévios: Listaram tudo. (nota 1.25 de 1.25)");
    expect(t).toContain("Pergunta item_2: Faltou a dose. (nota 0.5)");
    expect(t).toContain("RESUMO GERAL: Bom, mas a dose.");
  });
  it("aceita texto simples e vazio", () => {
    expect(correcaoDeJson("só texto")).toBe("só texto");
    expect(correcaoDeJson(null)).toBe("");
  });
});
