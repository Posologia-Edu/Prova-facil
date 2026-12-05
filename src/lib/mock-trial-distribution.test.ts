import { describe, expect, it } from "vitest";
import { balanceStudents, generateDistribution, shuffle } from "./mock-trial-distribution";
import { parseBatchStudents } from "./mock-trial-utils";

const grupos = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `g${i + 1}`, group_number: i + 1 }));
const casos = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `c${i + 1}`, position: i }));

describe("generateDistribution", () => {
  it("com 3 grupos, os papéis giram entre os processos", () => {
    const d = generateDistribution(grupos(3), casos(3));
    const papelDoG1 = d.map((c) => c.assignments.find((a) => a.groupId === "g1")!.role);
    expect(new Set(papelDoG1).size).toBe(3);
    for (const c of d) expect(new Set(c.assignments.map((a) => a.role)).size).toBe(3);
  });
  it("cada processo tem um grupo em cada papel, sem grupo repetido", () => {
    for (const n of [3, 4, 6, 7]) {
      for (const c of generateDistribution(grupos(n), casos(5))) {
        expect(new Set(c.assignments.map((a) => a.groupId)).size).toBe(3);
        expect(new Set(c.assignments.map((a) => a.role)).size).toBe(3);
      }
    }
  });
  it("mantém o padrão de referência com 5 grupos e até 4 processos", () => {
    const d = generateDistribution(grupos(5), casos(1));
    expect(d[0].assignments.find((a) => a.role === "prosecution")!.groupId).toBe("g3");
  });
});

describe("balanceStudents", () => {
  it("equilibra contando quem já está nos grupos", () => {
    const out = balanceStudents(["a", "b", "c", "d"], grupos(3), { g1: 3, g2: 0, g3: 0 }, () => 0.5);
    const novos: Record<string, number> = { g1: 3, g2: 0, g3: 0 };
    for (const g of Object.values(out)) novos[g]++;
    expect(Math.max(...Object.values(novos)) - Math.min(...Object.values(novos))).toBeLessThanOrEqual(1);
  });
  it("shuffle preserva os itens", () => {
    expect(shuffle([1, 2, 3, 4, 5]).sort()).toEqual([1, 2, 3, 4, 5]);
  });
});

describe("parseBatchStudents", () => {
  it("aceita ponto e vírgula, tab e vírgula antes do e-mail", () => {
    const r = parseBatchStudents("Ana Lima;ana@x.com\nBeto\tbeto@x.com\nSilva, João, joao@x.com\nCarla", new Set());
    expect(r.students.map((s) => s.name)).toEqual(["Ana Lima", "Beto", "Silva, João", "Carla"]);
    expect(r.students[2].email).toBe("joao@x.com");
    expect(r.students[3].email).toBeNull();
  });
  it("separa duplicados (na lista e já cadastrados) e e-mails inválidos", () => {
    const r = parseBatchStudents("A;a@x.com\nB;A@X.com\nC;c@x.com\nD;d-sem-arroba", new Set(["c@x.com"]));
    expect(r.students.map((s) => s.name)).toEqual(["A"]);
    expect(r.duplicates).toEqual(["a@x.com", "c@x.com"]);
    expect(r.invalid).toEqual(["D;d-sem-arroba"]);
  });
});
