import { describe, expect, it } from "vitest";
import { emailJaNaSala, emailValido, normalizarEmail, resumoImportacao, separarImportaveis } from "@/lib/aluno-email";

describe("aluno-email", () => {
  it("normaliza e valida", () => {
    expect(normalizarEmail("  Ana@X.com ")).toBe("ana@x.com");
    expect(emailValido("ana@x.com")).toBe(true);
    expect(emailValido("ana@x")).toBe(false);
    expect(emailValido("")).toBe(false);
  });
  it("detecta e-mail repetido na sala sem diferenciar maiúsculas", () => {
    expect(emailJaNaSala([{ student_email: "Ana@x.com" }], "ana@X.com ")).toBe(true);
    expect(emailJaNaSala([{ student_email: "b@x.com" }], "ana@x.com")).toBe(false);
    expect(emailJaNaSala([{ student_email: "" }], "")).toBe(false);
  });
  it("separa importáveis: pula repetidos (na sala e na própria lista) e conta quem está sem e-mail", () => {
    const r = separarImportaveis(
      [{ student_email: "a@x.com" }, { student_email: "A@x.com" }, { student_email: "b@x.com" }, { student_email: "" }, { student_email: null }],
      [{ student_email: "b@X.com" }],
    );
    expect(r.novos).toHaveLength(3); // a@x.com, "" e null
    expect(r.repetidos).toBe(2);
    expect(r.semEmail).toBe(2);
    expect(resumoImportacao(3, r)).toContain("sem e-mail");
  });
});
