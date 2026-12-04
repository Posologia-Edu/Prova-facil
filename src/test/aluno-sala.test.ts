import { describe, expect, it } from "vitest";
import { STATUS_LEITURA, acharAluno, normEmail, salaAceitaEnvio } from "../../supabase/functions/_shared/aluno-sala";

describe("aluno-sala: e-mail e sala encerrada", () => {
  it("normaliza o e-mail sem diferenciar maiúsculas nem espaços", () => {
    expect(normEmail("  Maria.Silva@Gmail.com ")).toBe("maria.silva@gmail.com");
    expect(normEmail(undefined)).toBe("");
  });

  it("acha o aluno cadastrado com maiúscula quando o e-mail chega em minúsculas", () => {
    const lista = [{ student_email: "Maria.Silva@Gmail.com", pair_index: 0 }, { student_email: "joao@x.com", pair_index: 1 }];
    expect(acharAluno(lista, "maria.silva@gmail.com")).toBe(lista[0]);
    expect(acharAluno(lista, "  MARIA.SILVA@GMAIL.COM")).toBe(lista[0]);
    expect(acharAluno(lista, "outra@x.com")).toBeUndefined();
    expect(acharAluno(lista, "")).toBeUndefined();
  });

  it("com e-mail repetido, prefere a linha que já está em uma dupla", () => {
    const lista = [{ student_email: "a@x.com", pair_index: -1 }, { student_email: "A@x.com", pair_index: 2 }];
    expect(acharAluno(lista, "a@x.com")?.pair_index).toBe(2);
  });

  it("sala encerrada é legível, mas só a ativa aceita envio", () => {
    expect(STATUS_LEITURA).toEqual(expect.arrayContaining(["active", "completed", "finished"]));
    expect(STATUS_LEITURA).not.toContain("draft");
    expect(salaAceitaEnvio({ status: "active" })).toBe(true);
    expect(salaAceitaEnvio({ status: "completed" })).toBe(false);
    expect(salaAceitaEnvio({ status: "finished" })).toBe(false);
  });
});
