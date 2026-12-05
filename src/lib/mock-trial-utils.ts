// Utilities shared across mock trial UI components

// Format a group label avoiding "Grupo N – Grupo N" duplication when the
// custom name is itself the auto-generated "Grupo X" label.
export function formatGroupLabel(
  group: { group_number?: number | null; name?: string | null } | null | undefined,
): string {
  if (!group) return "";
  const name = (group.name || "").trim();
  const base = `Grupo ${group.group_number ?? ""}`.trim();
  if (!name) return base;
  if (/^grupo\b/i.test(name)) return name;
  return `${base} – ${name}`;
}

const NA_VALUE = "__na__";

/** Verdadeiro se a resposta de um campo tem algum conteúdo (texto, número, marcação, linha de tabela preenchida). */
export function hasAnswerValue(v: unknown): boolean {
  if (v == null) return false;
  if (typeof v === "string") return v.trim().length > 0;
  if (typeof v === "number") return Number.isFinite(v);
  if (typeof v === "boolean") return v;
  if (Array.isArray(v)) return v.some(hasAnswerValue);
  if (typeof v === "object") return Object.values(v as Record<string, unknown>).some(hasAnswerValue);
  return false;
}

/** Rótulos dos campos obrigatórios sem resposta. "Não se aplica" conta como resposta. */
export function missingRequiredFields(
  fields: { id: string; label?: string; type: string; required?: boolean }[],
  answers: Record<string, unknown>,
): string[] {
  const out: string[] = [];
  for (const f of fields || []) {
    if (!f?.required || ["section_header", "image_block", "video_block"].includes(f.type)) continue;
    const v = answers?.[f.id];
    if (v === NA_VALUE) continue;
    // escala: 0 só vale se o aluno mexeu no controle (valor numérico presente)
    if (f.type === "scale") { if (typeof v !== "number") out.push(f.label || f.id); continue; }
    if (!hasAnswerValue(v)) out.push(f.label || f.id);
  }
  return out;
}

export interface ParsedStudent { name: string; email: string | null }

/**
 * Lê a lista colada de alunos: "nome;email", "nome<tab>email" ou "nome, email" (vírgula só vale quando o último pedaço é um e-mail).
 * Ignora linhas vazias, e-mails repetidos na lista e e-mails que já existem (existingEmails, em minúsculas).
 */
export function parseBatchStudents(text: string, existingEmails: Set<string>): { students: ParsedStudent[]; duplicates: string[]; invalid: string[] } {
  const students: ParsedStudent[] = [];
  const duplicates: string[] = [];
  const invalid: string[] = [];
  const seen = new Set(existingEmails);
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    let parts: string[];
    if (line.includes(";")) parts = line.split(";");
    else if (line.includes("\t")) parts = line.split("\t");
    else if (line.includes(",") && /@/.test(line.slice(line.lastIndexOf(",") + 1))) {
      const k = line.lastIndexOf(",");
      parts = [line.slice(0, k), line.slice(k + 1)];
    } else parts = [line];
    const name = (parts[0] || "").trim();
    const email = (parts[1] || "").trim().toLowerCase() || null;
    if (!name) { invalid.push(line); continue; }
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { invalid.push(line); continue; }
    if (email && seen.has(email)) { duplicates.push(email); continue; }
    if (email) seen.add(email);
    students.push({ name, email });
  }
  return { students, duplicates, invalid };
}
