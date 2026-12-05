// Leitura dos arquivos de questões de outras plataformas (Moodle XML, QTI e CSV) para o formato do banco de questões.
// Cada função devolve questões já no formato final (question_text, options{a,b,..}, correct_answer, ...) mais o motivo
// de a questão ter sido ignorada, quando for o caso. A validação (validateQuestion) é feita por quem chama.

export type ImportType = "multiple_choice" | "true_false" | "open_ended";

export interface ParsedImportQuestion {
  /** Nome ou rótulo da questão no arquivo (só para o relatório). */
  name: string;
  type: ImportType | null;
  content: Record<string, any>;
  /** Preenchido quando a questão não pôde ser lida (tipo não suportado, vários corretos...). */
  skipReason?: string;
}

const LETTERS = "abcdefghij";

function htmlToText(html: string): string {
  if (!html) return "";
  const withBreaks = html.replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li|h[1-6])>/gi, "\n");
  let text: string;
  try {
    text = new DOMParser().parseFromString(withBreaks, "text/html").body.textContent || "";
  } catch {
    text = withBreaks.replace(/<[^>]+>/g, "");
  }
  return text.replace(/ /g, " ").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

function optionsObject(texts: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  texts.forEach((t, i) => { out[LETTERS[i]] = t; });
  return out;
}

const child = (el: Element, tag: string) => Array.from(el.children).find((c) => c.tagName === tag) || null;
const childrenOf = (el: Element, tag: string) => Array.from(el.children).filter((c) => c.tagName === tag);
const textOf = (el: Element | null) => (el ? (el.textContent || "").trim() : "");
/** <questiontext><text>…</text></questiontext>: o texto fica dentro de <text>. */
const nestedText = (el: Element, tag: string) => {
  const holder = child(el, tag);
  return holder ? htmlToText(textOf(child(holder, "text")) || textOf(holder)) : "";
};

// ─── Moodle XML ───────────────────────────────────────────────────────────

export function parseMoodleXml(xml: string): ParsedImportQuestion[] {
  const doc = new DOMParser().parseFromString(xml, "text/xml");
  if (doc.querySelector("parsererror")) throw new Error("O arquivo não é um XML válido.");
  const out: ParsedImportQuestion[] = [];

  for (const q of Array.from(doc.getElementsByTagName("question"))) {
    const kind = q.getAttribute("type") || "";
    if (kind === "category") continue;
    const name = nestedText(q, "name");
    const text = nestedText(q, "questiontext");
    const explanation = nestedText(q, "generalfeedback");
    const label = name || text.slice(0, 60) || "(sem nome)";

    if (kind === "multichoice") {
      const answers = childrenOf(q, "answer");
      const texts = answers.map((a) => htmlToText(textOf(child(a, "text")) || ""));
      const correct = answers.map((a, i) => ({ i, f: parseFloat(a.getAttribute("fraction") || "0") })).filter((x) => x.f >= 99.9);
      if (answers.length < 2) { out.push({ name: label, type: null, content: {}, skipReason: "menos de duas alternativas" }); continue; }
      if (correct.length !== 1) {
        out.push({ name: label, type: null, content: {}, skipReason: correct.length === 0 ? "nenhuma alternativa com 100% de nota (sem gabarito)" : "mais de uma alternativa correta (o sistema aceita uma só)" });
        continue;
      }
      out.push({
        name: label,
        type: "multiple_choice",
        content: { question_text: text || name, options: optionsObject(texts), correct_answer: LETTERS[correct[0].i], explanation: explanation || undefined },
      });
    } else if (kind === "truefalse") {
      const answers = childrenOf(q, "answer");
      const right = answers.find((a) => parseFloat(a.getAttribute("fraction") || "0") >= 99.9);
      const v = (textOf(right ? child(right, "text") : null) || "").toLowerCase();
      const tf = v === "true" || v === "verdadeiro" ? "true" : v === "false" || v === "falso" ? "false" : null;
      if (!tf) { out.push({ name: label, type: null, content: {}, skipReason: "verdadeiro ou falso sem resposta correta" }); continue; }
      out.push({
        name: label,
        type: "true_false",
        content: { question_text: text || name, options: { a: "Verdadeiro", b: "Falso" }, correct_answer: tf, explanation: explanation || undefined },
      });
    } else if (kind === "essay") {
      const graderinfo = nestedText(q, "graderinfo");
      out.push({
        name: label,
        type: "open_ended",
        // "Informações para o avaliador" do Moodle vira a resposta esperada; sem isso a questão não tem referência de correção
        content: { question_text: text || name, expected_answer: graderinfo || undefined, explanation: explanation || undefined },
      });
    } else {
      out.push({ name: label, type: null, content: {}, skipReason: `tipo "${kind}" não é suportado` });
    }
  }
  return out;
}

// ─── QTI (escolha única) ──────────────────────────────────────────────────

export function parseQti(xml: string): ParsedImportQuestion[] {
  const doc = new DOMParser().parseFromString(xml, "text/xml");
  if (doc.querySelector("parsererror")) throw new Error("O arquivo não é um XML válido.");
  const out: ParsedImportQuestion[] = [];

  // QTI 2.x
  for (const item of Array.from(doc.getElementsByTagName("assessmentItem"))) {
    const label = item.getAttribute("title") || item.getAttribute("identifier") || "(sem nome)";
    const interaction = item.getElementsByTagName("choiceInteraction")[0];
    if (!interaction) { out.push({ name: label, type: null, content: {}, skipReason: "só questões de escolha única são suportadas" }); continue; }
    const decl = item.getElementsByTagName("responseDeclaration")[0];
    if (decl && decl.getAttribute("cardinality") === "multiple") { out.push({ name: label, type: null, content: {}, skipReason: "resposta múltipla não é suportada" }); continue; }
    const choices = Array.from(interaction.getElementsByTagName("simpleChoice"));
    const ids = choices.map((c) => c.getAttribute("identifier") || "");
    const correctId = textOf(decl?.getElementsByTagName("correctResponse")[0]?.getElementsByTagName("value")[0] || null);
    const idx = ids.indexOf(correctId);
    if (choices.length < 2) { out.push({ name: label, type: null, content: {}, skipReason: "menos de duas alternativas" }); continue; }
    if (idx < 0) { out.push({ name: label, type: null, content: {}, skipReason: "sem gabarito (correctResponse)" }); continue; }
    const body = item.getElementsByTagName("itemBody")[0];
    const prompt = textOf(interaction.getElementsByTagName("prompt")[0] || null);
    let stem = "";
    if (body) {
      const clone = body.cloneNode(true) as Element;
      clone.getElementsByTagName("choiceInteraction")[0]?.remove();
      stem = htmlToText(clone.textContent || "");
    }
    const text = [stem, prompt].filter(Boolean).join("\n\n");
    out.push({
      name: label,
      type: "multiple_choice",
      content: { question_text: text || label, options: optionsObject(choices.map((c) => htmlToText(c.textContent || ""))), correct_answer: LETTERS[idx] },
    });
  }

  // QTI 1.2
  for (const item of Array.from(doc.getElementsByTagName("item"))) {
    const label = item.getAttribute("title") || item.getAttribute("ident") || "(sem nome)";
    const lid = item.getElementsByTagName("response_lid")[0];
    if (!lid) { out.push({ name: label, type: null, content: {}, skipReason: "só questões de escolha única são suportadas" }); continue; }
    const labels = Array.from(lid.getElementsByTagName("response_label"));
    const ids = labels.map((l) => l.getAttribute("ident") || "");
    let correctId = "";
    for (const rc of Array.from(item.getElementsByTagName("respcondition"))) {
      const set = rc.getElementsByTagName("setvar")[0];
      const eq = rc.getElementsByTagName("varequal")[0];
      if (set && eq && parseFloat(textOf(set)) > 0) { correctId = textOf(eq); break; }
    }
    const idx = ids.indexOf(correctId);
    if (labels.length < 2) { out.push({ name: label, type: null, content: {}, skipReason: "menos de duas alternativas" }); continue; }
    if (idx < 0) { out.push({ name: label, type: null, content: {}, skipReason: "sem gabarito (resprocessing)" }); continue; }
    const pres = item.getElementsByTagName("presentation")[0];
    const stemMat = pres ? Array.from(pres.children).find((c) => c.tagName === "material") : null;
    const stem = htmlToText(textOf(stemMat?.getElementsByTagName("mattext")[0] || null));
    out.push({
      name: label,
      type: "multiple_choice",
      content: {
        question_text: stem || label,
        options: optionsObject(labels.map((l) => htmlToText(textOf(l.getElementsByTagName("mattext")[0] || null)))),
        correct_answer: LETTERS[idx],
      },
    });
  }
  return out;
}

// ─── CSV ──────────────────────────────────────────────────────────────────

/** CSV com aspas (RFC 4180): vírgulas, ponto e vírgula e quebras de linha dentro de aspas ficam no texto. */
export function parseCsvRows(text: string, sep: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (inQuotes) {
      if (c === '"') {
        if (src[i + 1] === '"') { cell += '"'; i++; } else inQuotes = false;
      } else cell += c;
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === sep) {
      row.push(cell); cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((x) => x.trim() !== "")) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim() !== "")) rows.push(row);
  return rows;
}

const slug = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

export const CSV_HELP =
  "Cabeçalho na primeira linha, com as colunas: tipo (opcional: multipla, vf ou dissertativa), enunciado, a, b, c, d, e (alternativas), correta (letra, ou verdadeiro/falso no V/F), resposta_esperada (dissertativa) e explicacao (opcional). Textos com vírgula ficam entre aspas.";

export function parseCsvQuestions(text: string): ParsedImportQuestion[] {
  const firstLine = text.replace(/^﻿/, "").split(/\r?\n/)[0] || "";
  const sep = [";", "\t", ","].map((s) => ({ s, n: firstLine.split(s).length })).sort((a, b) => b.n - a.n)[0].s;
  const rows = parseCsvRows(text, sep);
  if (rows.length < 2) throw new Error("O CSV precisa do cabeçalho e de pelo menos uma questão.");

  const header = rows[0].map(slug);
  const find = (...names: string[]) => header.findIndex((h) => names.includes(h));
  const iText = find("enunciado", "pergunta", "questao", "texto", "statement", "questiontext");
  if (iText < 0) throw new Error("Não achei a coluna \"enunciado\" no cabeçalho do CSV.");
  const iType = find("tipo", "type");
  const iCorrect = find("correta", "gabarito", "resposta", "respostacorreta", "correct", "correctanswer");
  const iExpected = find("respostaesperada", "esperada", "expectedanswer");
  const iExplanation = find("explicacao", "justificativa", "comentario", "explanation");
  const optionCols = LETTERS.slice(0, 8).split("").map((l) => find(l, `alternativa${l}`, `opcao${l}`, `alt${l}`)).filter((i) => i >= 0);
  const optionAt = (row: string[]) => optionCols.map((i) => (row[i] || "").trim()).filter((t) => t !== "");

  const out: ParsedImportQuestion[] = [];
  rows.slice(1).forEach((row, n) => {
    const statement = (row[iText] || "").trim();
    const label = statement.slice(0, 60) || `linha ${n + 2}`;
    if (!statement) { out.push({ name: label, type: null, content: {}, skipReason: "enunciado vazio" }); return; }

    const typeRaw = slug(iType >= 0 ? row[iType] || "" : "");
    const opts = optionAt(row);
    const correctRaw = (iCorrect >= 0 ? row[iCorrect] || "" : "").trim();
    const explanation = (iExplanation >= 0 ? row[iExplanation] || "" : "").trim() || undefined;
    const expected = (iExpected >= 0 ? row[iExpected] || "" : "").trim();

    let type: ImportType;
    if (/^(vf|verdadeirofalso|truefalse|tf|vouf)$/.test(typeRaw)) type = "true_false";
    else if (/dissert|aberta|open|essay/.test(typeRaw)) type = "open_ended";
    else if (/multipla|multiple|mc|objetiva/.test(typeRaw)) type = "multiple_choice";
    else type = opts.length >= 2 ? "multiple_choice" : /^(verdadeiro|falso|true|false|v|f)$/.test(slug(correctRaw)) ? "true_false" : "open_ended";

    if (type === "multiple_choice") {
      const c = slug(correctRaw);
      let idx = c.length === 1 && LETTERS.includes(c) ? LETTERS.indexOf(c) : /^\d+$/.test(c) ? Number(c) - 1 : -1;
      if (idx < 0) idx = opts.findIndex((o) => slug(o) === c && c !== "");
      out.push({
        name: label,
        type,
        content: {
          question_text: statement,
          options: optionsObject(opts),
          correct_answer: idx >= 0 && idx < opts.length ? LETTERS[idx] : undefined,
          explanation,
        },
      });
    } else if (type === "true_false") {
      const c = slug(correctRaw);
      const tf = ["verdadeiro", "true", "v"].includes(c) ? "true" : ["falso", "false", "f"].includes(c) ? "false" : undefined;
      out.push({ name: label, type, content: { question_text: statement, options: { a: "Verdadeiro", b: "Falso" }, correct_answer: tf, explanation } });
    } else {
      out.push({ name: label, type, content: { question_text: statement, expected_answer: expected || undefined, explanation } });
    }
  });
  return out;
}
