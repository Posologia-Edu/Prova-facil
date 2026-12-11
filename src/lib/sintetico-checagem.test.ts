import { describe, expect, it } from "vitest";
import { checagemObjetiva, type Fala } from "../../supabase/functions/_shared/sintetico-checagem";

const u = (content: string): Fala => ({ role: "user", content });
const a = (content: string): Fala => ({ role: "assistant", content });

describe("checagemObjetiva", () => {
  it("reconhece uma anamnese completa", () => {
    const c = checagemObjetiva([
      u("Bom dia, entendo que deve ser difícil. Conte-me o que o trouxe aqui?"), a("Dor."),
      u("Que remédios o senhor usa hoje? Algum outro medicamento ou chá?"), a("Losartana."),
      u("Tem alguma alergia a medicamentos? E como o senhor toma, todo dia, nos horários?"), a("Não."),
    ]);
    expect(c.falas).toBe(3);
    expect(c.alergias).toBe(true);
    expect(c.interacoes).toBe(true);
    expect(c.medicamentos_em_uso).toBe(true);
    expect(c.adesao).toBe(true);
    expect(c.acolhimento).toBe(true);
    expect(c.perguntas).toBe(5);
  });
  it("não marca o que o aluno não perguntou, e ignora as falas do paciente", () => {
    const c = checagemObjetiva([u("Qual o problema?"), a("Tenho alergia a dipirona e estou grávida."), u("Tome este remédio.")]);
    expect(c.alergias).toBe(false);
    expect(c.gestacao).toBe(false);
    expect(c.acolhimento).toBe(false);
    expect(c.palavras_medias).toBe(3);
  });
  it("lida com conversa vazia", () => {
    expect(checagemObjetiva([]).falas).toBe(0);
    expect(checagemObjetiva([]).palavras_medias).toBe(0);
  });
});
