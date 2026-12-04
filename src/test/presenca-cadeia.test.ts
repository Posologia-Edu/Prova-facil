import { describe, expect, it } from "vitest";
import { montarPresenca } from "@/lib/presenca-cadeia";

const p = (id: string, nome: string, email: string, extra: object = {}) => ({ id, student_name: nome, student_email: email, ...extra });

describe("presença na cadeia", () => {
  it("feita, reserva, pendente, faltou e etapa sem sala", () => {
    const linhas = montarPresenca([
      { participantes: [p("a1", "Ana", "ANA@x.com"), p("b1", "Bia", "bia@x.com")], entregues: new Set(["a1"]) },
      null,
      { participantes: [p("a3", "Ana", "ana@x.com", { pair_index: 0 }), p("b3", "Bia", "bia@x.com", { pair_index: 0, paciente_reserva: true })], duplasEntregues: new Set([0]) },
      { participantes: [p("a4", "Ana", "ana@x.com", { pair_index: 0 })], duplasEntregues: new Set<number>() },
    ]);
    const ana = linhas.find((l) => l.nome === "Ana")!;
    const bia = linhas.find((l) => l.nome === "Bia")!;
    expect(ana.etapas).toEqual(["feita", null, "feita", "pendente"]);
    expect(bia.etapas).toEqual(["pendente", null, "reserva", "faltou"]);
  });
});
