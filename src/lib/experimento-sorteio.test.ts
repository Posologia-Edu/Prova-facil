import { describe, expect, it } from "vitest";
import { bracoDaPosicao, naSubamostra, permutacaoDoBloco } from "../../supabase/functions/_shared/experimento-sorteio";

const ARMS = ["cego", "assistido"];

describe("sorteio por blocos permutados", () => {
  it("cada bloco tem os braços em número igual", async () => {
    for (let bloco = 0; bloco < 20; bloco++) {
      const p = await permutacaoDoBloco("semente-a", "docente1:turmaA", bloco, ARMS, 4);
      expect(p.filter((x) => x === "cego").length).toBe(2);
      expect(p.filter((x) => x === "assistido").length).toBe(2);
    }
  });

  it("é determinístico para a mesma semente e muda com outra", async () => {
    const a = await permutacaoDoBloco("semente-a", "s", 3, ARMS, 8);
    const b = await permutacaoDoBloco("semente-a", "s", 3, ARMS, 8);
    expect(a).toEqual(b);
    let diferentes = 0;
    for (let bloco = 0; bloco < 30; bloco++) {
      const x = await permutacaoDoBloco("semente-a", "s", bloco, ARMS, 8);
      const y = await permutacaoDoBloco("semente-b", "s", bloco, ARMS, 8);
      if (x.join() !== y.join()) diferentes++;
    }
    expect(diferentes).toBeGreaterThan(20);
  });

  it("estratos diferentes não repetem a mesma sequência", async () => {
    let iguais = 0;
    for (let bloco = 0; bloco < 30; bloco++) {
      const x = await permutacaoDoBloco("semente-a", "d1:t1", bloco, ARMS, 8);
      const y = await permutacaoDoBloco("semente-a", "d2:t1", bloco, ARMS, 8);
      if (x.join() === y.join()) iguais++;
    }
    expect(iguais).toBeLessThan(10);
  });

  it("a posição segue a permutação do bloco e fica equilibrada em 100 itens", async () => {
    const lista: string[] = [];
    for (let seq = 1; seq <= 100; seq++) lista.push(await bracoDaPosicao("semente-a", "s", seq, ARMS, 4));
    expect(lista.filter((x) => x === "cego").length).toBe(50);
    const bloco2 = await permutacaoDoBloco("semente-a", "s", 1, ARMS, 4);
    expect(lista.slice(4, 8)).toEqual(bloco2);
  });

  it("funciona com três braços e recusa tamanho de bloco que não divide", async () => {
    const p = await permutacaoDoBloco("s", "x", 0, ["a", "b", "c"], 6);
    expect(p.length).toBe(6);
    await expect(permutacaoDoBloco("s", "x", 0, ARMS, 5)).rejects.toThrow();
    await expect(bracoDaPosicao("s", "x", 0, ARMS, 4)).rejects.toThrow();
  });
});

describe("subamostra comum", () => {
  it("0% nunca, 100% não é permitido pelo banco mas a função aceita; 20% fica perto de 20%", async () => {
    expect(await naSubamostra("s", "item-1", 0)).toBe(false);
    let dentro = 0;
    for (let i = 0; i < 2000; i++) if (await naSubamostra("semente-a", `item-${i}`, 20)) dentro++;
    expect(dentro / 2000).toBeGreaterThan(0.16);
    expect(dentro / 2000).toBeLessThan(0.24);
  });

  it("é estável para o mesmo item", async () => {
    const a = await naSubamostra("s", "abc", 30);
    const b = await naSubamostra("s", "abc", 30);
    expect(a).toBe(b);
  });
});
