import { describe, expect, it } from "vitest";
import { hasAnswerValue, missingRequiredFields } from "./mock-trial-utils";

describe("missingRequiredFields", () => {
  const fields = [
    { id: "h", type: "section_header", label: "Cabeçalho", required: true },
    { id: "a", type: "textarea", label: "Perguntas", required: true },
    { id: "b", type: "radio", label: "Veredito", required: true },
    { id: "c", type: "textarea", label: "Dúvida", required: false },
    { id: "d", type: "scale", label: "Escala", required: true },
  ];
  it("lista os obrigatórios em branco e ignora cabeçalho e opcionais", () => {
    expect(missingRequiredFields(fields, {})).toEqual(["Perguntas", "Veredito", "Escala"]);
  });
  it("texto só com espaços conta como vazio; escala 0 numérica e N/A contam como respondidos", () => {
    expect(missingRequiredFields(fields, { a: "   ", b: "Condenar", d: 0 })).toEqual(["Perguntas"]);
    expect(missingRequiredFields(fields, { a: "x", b: "Absolver", d: "__na__" })).toEqual([]);
  });
  it("tabela preenchida em alguma célula conta", () => {
    expect(hasAnswerValue([["", ""], ["", "x"]])).toBe(true);
    expect(hasAnswerValue([["", ""]])).toBe(false);
  });
});
