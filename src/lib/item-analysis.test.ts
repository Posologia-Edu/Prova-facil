import { describe, it, expect } from "vitest";
import { analyzeItems, type ItemAnswer, type ItemSession } from "./item-analysis";

const content = { question_text: "Q", options: { a: "A", b: "B", c: "C", d: "D" }, correct_answer: "a" };

function build(n: number, pick: (i: number, total: number) => string) {
  const sessions: ItemSession[] = [];
  const answers: ItemAnswer[] = [];
  for (let i = 0; i < n; i++) {
    // sessão i tem nota total decrescente; questão de controle q2 dá a nota
    const good = i < n / 2;
    sessions.push({ id: `s${i}` });
    const letter = pick(i, n);
    answers.push({
      session_id: `s${i}`, question_id: "q1", answer_json: { selected: letter },
      points_earned: letter === "a" ? 1 : 0, max_points: 1,
      question_bank: { type: "multiple_choice", content_json: content },
    });
    answers.push({
      session_id: `s${i}`, question_id: "q2", answer_json: { selected: "a" },
      points_earned: good ? 1 : 0, max_points: 1,
      question_bank: { type: "multiple_choice", content_json: content },
    });
  }
  return { sessions, answers };
}

describe("analyzeItems", () => {
  it("item bom: discrimina e sem alerta de gabarito", () => {
    const { sessions, answers } = build(20, (i, n) => (i < n / 2 ? "a" : i % 2 ? "b" : "c"));
    const q1 = analyzeItems(sessions, answers).find((x) => x.questionId === "q1")!;
    expect(q1.p).toBeCloseTo(0.5);
    expect(q1.d).toBeCloseTo(1);
    expect(q1.flags.some((f) => f.code === "suspect_key")).toBe(false);
    expect(q1.flags.some((f) => f.code === "dead_distractor")).toBe(true); // ninguém escolheu d
  });

  it("gabarito suspeito: a errada atrai o grupo alto", () => {
    const { sessions, answers } = build(20, (i, n) => (i < n / 2 ? "b" : "a"));
    const q1 = analyzeItems(sessions, answers).find((x) => x.questionId === "q1")!;
    expect(q1.d).toBeLessThan(0);
    expect(q1.flags.map((f) => f.code)).toContain("negative_discrimination");
    expect(q1.flags.map((f) => f.code)).toContain("suspect_key");
  });

  it("traduz letra exibida pela letra original com embaralhamento", () => {
    const sessions: ItemSession[] = Array.from({ length: 12 }, (_, i) => ({ id: `s${i}`, shuffle_map: { q1: ["b", "a", "c", "d"] } }));
    const answers: ItemAnswer[] = sessions.map((s) => ({
      session_id: s.id, question_id: "q1", answer_json: { selected: "b" }, // exibida b = original a
      points_earned: 1, max_points: 1, question_bank: { type: "multiple_choice", content_json: content },
    }));
    const q1 = analyzeItems(sessions, answers)[0];
    expect(q1.alternatives.find((a) => a.letter === "a")!.count).toBe(12);
  });

  it("amostra pequena não calcula discriminação", () => {
    const { sessions, answers } = build(4, () => "a");
    const q1 = analyzeItems(sessions, answers).find((x) => x.questionId === "q1")!;
    expect(q1.d).toBeNull();
    expect(q1.flags.map((f) => f.code)).toContain("small_sample");
  });

  it("anulada não gera alertas de dificuldade", () => {
    const { sessions, answers } = build(20, () => "b");
    const q1 = analyzeItems(sessions, answers, { q1: { mode: "annul", correct_letters: null } }).find((x) => x.questionId === "q1")!;
    expect(q1.flags.map((f) => f.code)).toEqual(["annulled"]);
  });
});
