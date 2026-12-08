import { describe, expect, it } from "vitest";
import { concordancia, icBootstrap, type ParNotas } from "./pesquisa-concordancia";

const pares = (a: number[], b: number[]): ParNotas[] => a.map((x, i) => ({ a: x, b: b[i] }));

describe("concordancia", () => {
  it("notas idênticas: viés 0, ICC 1, dentro de 1 em 100%", () => {
    const c = concordancia(pares([2, 4, 6, 8, 10], [2, 4, 6, 8, 10]))!;
    expect(c.n).toBe(5);
    expect(c.viesMedio).toBe(0);
    expect(c.erroAbsolutoMedio).toBe(0);
    expect(c.dentroDe1).toBe(1);
    expect(c.icc).toBeCloseTo(1, 6);
    expect(c.kappaPonderado).toBeCloseTo(1, 6);
    expect(c.spearman).toBeCloseTo(1, 6);
  });

  it("viés positivo quando a primeira nota é sempre maior", () => {
    const c = concordancia(pares([3, 5, 7, 9], [2, 4, 6, 8]))!;
    expect(c.viesMedio).toBeCloseTo(1, 6);
    expect(c.dpDiferenca).toBeCloseTo(0, 6);
    expect(c.dentroDe1).toBe(1);
    expect(c.spearman).toBeCloseTo(1, 6);
  });

  it("ICC(2,1) cai quando os avaliadores discordam (ordem invertida)", () => {
    const c = concordancia(pares([1, 3, 5, 7, 9], [9, 7, 5, 3, 1]))!;
    expect(c.icc).toBeLessThan(0);
    expect(c.spearman).toBeCloseTo(-1, 6);
  });

  it("ignora pares com valor não finito e exige ao menos 2 pares", () => {
    expect(concordancia([{ a: 1, b: NaN }, { a: 2, b: 2 }])).toBeNull();
    expect(concordancia(pares([1, 2, NaN as number], [1, 2, 3]))!.n).toBe(2);
  });

  it("kappa só na escala 0 a 10", () => {
    expect(concordancia(pares([1, 2, 3, 4], [1, 2, 3, 4]), 5)!.kappaPonderado).toBeNull();
  });
});

describe("icBootstrap", () => {
  const icc = (p: ParNotas[]) => concordancia(p)?.icc ?? null;
  const dados = pares([2, 3, 4, 5, 6, 7, 8, 9, 5, 6], [2.5, 3, 4.5, 5, 6.5, 7, 7.5, 9, 4.5, 6]);

  it("é reprodutível com a mesma semente e muda com outra", () => {
    const a = icBootstrap(dados, icc, 500, 7)!;
    const b = icBootstrap(dados, icc, 500, 7)!;
    const c = icBootstrap(dados, icc, 500, 8)!;
    expect(a).toEqual(b);
    expect(a[0]).not.toBe(c[0]);
  });

  it("o intervalo é ordenado e contém a estimativa pontual neste caso", () => {
    const ic = icBootstrap(dados, icc, 1000)!;
    const est = icc(dados)!;
    expect(ic[0]).toBeLessThanOrEqual(ic[1]);
    expect(est).toBeGreaterThanOrEqual(ic[0] - 0.05);
    expect(est).toBeLessThanOrEqual(ic[1] + 0.05);
  });

  it("devolve null com menos de 5 pares", () => {
    expect(icBootstrap(pares([1, 2, 3], [1, 2, 3]), icc)).toBeNull();
  });
});
