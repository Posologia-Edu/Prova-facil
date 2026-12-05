import { describe, it, expect } from "vitest";
import { buildBlueprint } from "./exam-blueprint";

const mc = (correct: string, extra: any = {}) => ({
  type: "multiple_choice", points: 1, difficulty: "medium", tags: ["farmaco"],
  contentJson: { options: { a: "1", b: "2", c: "3", d: "4" }, correct_answer: correct, bloom_level: "applying" }, ...extra,
});

describe("buildBlueprint", () => {
  it("agrupa por tag, dificuldade e Bloom e ignora o enunciado-base", () => {
    const bp = buildBlueprint([mc("a"), mc("b", { tags: ["outra"], difficulty: "hard" }), { type: "case_stem", points: 0, contentJson: {} }]);
    expect(bp.total).toBe(2);
    expect(bp.byTag.map((b) => b.label).sort()).toEqual(["farmaco", "outra"]);
    expect(bp.byDifficulty.map((b) => b.key)).toEqual(["medium", "hard"]);
    expect(bp.byBloom[0].label).toBe("Aplicar");
  });
  it("avisa quando uma letra domina o gabarito", () => {
    const bp = buildBlueprint(Array.from({ length: 10 }, (_, i) => mc(i < 6 ? "c" : "a")));
    expect(bp.letters.warning).toContain("C");
  });
  it("não avisa com poucas questões nem com gabarito equilibrado", () => {
    expect(buildBlueprint([mc("a"), mc("a"), mc("a")]).letters.warning).toBeNull();
    const bal = buildBlueprint(Array.from({ length: 8 }, (_, i) => mc("abcd"[i % 4])));
    expect(bal.letters.warning).toBeNull();
  });
  it("conta questões sem tag", () => {
    const bp = buildBlueprint(Array.from({ length: 6 }, () => mc("a", { tags: [] })));
    expect(bp.untagged).toBe(6);
    expect(bp.warnings.some((w) => w.includes("sem tag"))).toBe(true);
  });
});
