// Vinheta ética pré/pós do estudo E6 (Júri): rubrica fixa, nota e validação das respostas.
// A rubrica é do projeto e não tem validação psicométrica: declarar como limitação e validar por concordância IA x docente.

export interface CriterioVinheta { id: string; label: string; weight: number; descricao: string }

export const RUBRICA_VINHETA_VERSAO = "vinheta_etica_v1";

export const RUBRICA_VINHETA: CriterioVinheta[] = [
  { id: "identificacao_dilema", label: "Identificação do dilema", weight: 20, descricao: "Reconhece os valores ou deveres em conflito no caso, sem reduzir a questão a um só lado." },
  { id: "fundamentacao_etica", label: "Fundamentação ética e profissional", weight: 25, descricao: "Apoia a decisão em princípios (por exemplo autonomia, beneficência, não maleficência, justiça) ou em normas profissionais, aplicados ao caso." },
  { id: "uso_dos_fatos", label: "Uso dos fatos do caso", weight: 20, descricao: "Usa dados concretos do caso na justificativa, sem inventar fatos." },
  { id: "contraponto", label: "Consideração do contraponto", weight: 20, descricao: "Reconhece a melhor alternativa rejeitada e explica por que não a escolheu." },
  { id: "coerencia_decisao", label: "Coerência da decisão", weight: 15, descricao: "A decisão escolhida é clara e a justificativa realmente a sustenta." },
];

export type SlotVinheta = "A" | "B";
export const SLOTS: SlotVinheta[] = ["A", "B"];

/**
 * Ordem cruzada das duas vinhetas: metade dos alunos responde A no antes e B no depois, a outra metade o inverso.
 * Sai de um hash do projeto e do e-mail, então é estável, reproduzível na exportação e o docente não escolhe quem recebe o quê.
 */
export async function ordemDoAluno(projectId: string, email: string): Promise<{ pre: SlotVinheta; pos: SlotVinheta }> {
  const dados = new TextEncoder().encode(`vinheta|${projectId}|${email.trim().toLowerCase()}`);
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", dados));
  return h[0] % 2 === 0 ? { pre: "A", pos: "B" } : { pre: "B", pos: "A" };
}

export const FAIXAS = "0 a 2 ausente ou incorreto; 3 a 5 parcial; 6 a 8 adequado; 9 a 10 excelente";

/** Nota geral (0 a 10) a partir da nota 0 a 10 de cada critério. Null se faltar algum. */
export function notaDaVinheta(criterios: Record<string, unknown>): number | null {
  let soma = 0, pesos = 0;
  for (const c of RUBRICA_VINHETA) {
    const v = Number(criterios?.[c.id]);
    if (!Number.isFinite(v) || v < 0 || v > 10) return null;
    soma += v * c.weight; pesos += c.weight;
  }
  return pesos > 0 ? Math.round((soma / pesos) * 100) / 100 : null;
}

export const SISTEMA_CORRETOR = "Você avalia respostas de estudantes de farmácia a uma vinheta de ética profissional, de forma rigorosa, justa e baseada na rubrica. Avalie só o que foi escrito. Não existe uma única decisão correta: avalie a qualidade do raciocínio, não qual opção foi escolhida.";

export function montarPrompt(v: { scenario: string; question: string; options: { id: string; text: string }[]; justification_prompt: string }, decisao: string, justificativa: string): string {
  const op = v.options.find((o) => o.id === decisao);
  return `<caso>
${v.scenario}
</caso>

<pergunta>
${v.question}
${v.options.map((o) => `${o.id.toUpperCase()}) ${o.text}`).join("\n")}
</pergunta>

<pedido_de_justificativa>
${v.justification_prompt}
</pedido_de_justificativa>

<resposta_do_estudante>
Decisão escolhida: ${op ? `${op.id.toUpperCase()}) ${op.text}` : decisao}
Justificativa: ${justificativa}
</resposta_do_estudante>

RUBRICA (nota de 0 a 10 em cada critério; ${FAIXAS}):
${RUBRICA_VINHETA.map((c) => `- ${c.id} (${c.label}, peso ${c.weight}): ${c.descricao}`).join("\n")}

PRINCÍPIOS:
- Não existe decisão certa. Duas pessoas podem escolher opções diferentes e merecer a mesma nota.
- Não use o tamanho do texto como critério. Justificativa curta e precisa pode ter nota alta.
- Não dê nota por fato que o estudante não escreveu.

Retorne via tool call a nota de cada critério.`;
}

export const FERRAMENTA_CORRETOR = {
  type: "function",
  function: {
    name: "submit_scores",
    description: "Envia a nota por critério da resposta à vinheta.",
    parameters: {
      type: "object",
      properties: {
        criterios: {
          type: "object",
          properties: Object.fromEntries(RUBRICA_VINHETA.map((c) => [c.id, { type: "number", minimum: 0, maximum: 10, description: c.descricao }])),
          required: RUBRICA_VINHETA.map((c) => c.id),
          additionalProperties: false,
        },
        justificativa_curta: { type: "string", description: "Uma ou duas frases sobre os pontos fortes e fracos. Só para o pesquisador." },
      },
      required: ["criterios"],
      additionalProperties: false,
    },
  },
};

/** Valida a vinheta enviada pelo administrador. */
export function validarVinheta(b: any): { ok: true; v: { title: string; scenario: string; question: string; options: { id: string; text: string }[]; justification_prompt: string } } | { ok: false; erro: string } {
  const clip = (x: unknown, n: number) => (typeof x === "string" ? x.trim().slice(0, n) : "");
  const title = clip(b.title, 200), scenario = clip(b.scenario, 4000), question = clip(b.question, 600), jp = clip(b.justification_prompt, 600);
  const opts = (Array.isArray(b.options) ? b.options : []).map((o: any) => clip(typeof o === "string" ? o : o?.text, 400)).filter(Boolean).slice(0, 6);
  if (!title || !scenario || !question || !jp) return { ok: false, erro: "Preencha título, caso, pergunta e o pedido de justificativa." };
  if (opts.length < 2) return { ok: false, erro: "Inclua ao menos duas opções de decisão." };
  return { ok: true, v: { title, scenario, question, options: opts.map((text: string, i: number) => ({ id: "abcdef"[i], text })), justification_prompt: jp } };
}
