import { describe, it, expect } from "vitest";
import { answerKeyText, bubbleCount, escapeHtml, openAnswerLines, seededRandom, shuffleKeepingStems } from "./exam-pdf-utils";

const q = (type: string, contentJson: any, extra: any = {}) => ({ type, title: "t", points: 1, contentJson, ...extra });

describe("escapeHtml", () => {
  it("neutraliza marcação vinda do marketplace", () => {
    expect(escapeHtml('<img src=x onerror="alert(1)">')).toBe("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
  });
});

describe("answerKeyText", () => {
  it("múltipla escolha nos três formatos", () => {
    expect(answerKeyText(q("multiple_choice", { options: { a: "X", b: "Y" }, correct_answer: "b" }))).toBe("B) Y");
    expect(answerKeyText(q("multiple_choice", { alternatives: [{ letter: "a", text: "X" }, { letter: "b", text: "Y", correct: true }] }))).toBe("B) Y");
    expect(answerKeyText(q("multiple_choice", { options: [{ text: "X" }, { text: "Y", isCorrect: true }] }))).toBe("B) Y");
  });
  it("associação lê correct_matches", () => {
    const t = answerKeyText(q("matching", { column_a: ["1", "2"], column_b: ["x", "y"], correct_matches: { "0": 1, "1": 0 } }));
    expect(t).toContain("1 → B");
    expect(t).toContain("2 → A");
  });
  it("verdadeiro/falso aceita booleano e a/b legado", () => {
    expect(answerKeyText(q("true_false", { correct_answer: true }))).toBe("Verdadeiro");
    expect(answerKeyText(q("true_false", { correct_answer: "b" }))).toBe("Falso");
  });
  it("dissertativa traz resposta esperada e critérios", () => {
    const t = answerKeyText(q("open_ended", { expected_answer: "R", rubric: [{ criterion: "C1", weight: 100, descriptor: "d" }] }));
    expect(t).toContain("R");
    expect(t).toContain("C1");
  });
  it("sem gabarito avisa", () => {
    expect(answerKeyText(q("multiple_choice", { options: { a: "X", b: "Y" } }))).toContain("sem gabarito");
  });
});

describe("embaralhamento", () => {
  const list = [
    { type: "case_stem", id: "S1" }, { type: "multiple_choice", id: "a" }, { type: "multiple_choice", id: "b" },
    { type: "multiple_choice", id: "c" }, { type: "case_stem", id: "S2" }, { type: "multiple_choice", id: "d" },
    { type: "multiple_choice", id: "e" },
  ];
  it("é reproduzível e não separa o enunciado-base", () => {
    const a = shuffleKeepingStems(list, seededRandom("x"));
    const b = shuffleKeepingStems(list, seededRandom("x"));
    expect(a.map((i) => i.id)).toEqual(b.map((i) => i.id));
    expect(a).toHaveLength(list.length);
    const ids = a.map((i) => i.id);
    for (const [stem, kids] of [["S1", ["a", "b", "c"]], ["S2", ["d", "e"]]] as const) {
      const at = ids.indexOf(stem);
      expect([...ids.slice(at + 1, at + 1 + kids.length)].sort()).toEqual([...kids]);
    }
  });
});

describe("cartão-resposta e linhas", () => {
  it("bolhas seguem o número de alternativas", () => {
    expect(bubbleCount(q("multiple_choice", { options: { a: "1", b: "2", c: "3" } }))).toBe(3);
    expect(bubbleCount(q("multiple_choice", {}))).toBe(5);
  });
  it("linhas da dissertativa crescem com os pontos, limitadas", () => {
    expect(openAnswerLines(1)).toBe(4);
    expect(openAnswerLines(100)).toBe(12);
  });
});
