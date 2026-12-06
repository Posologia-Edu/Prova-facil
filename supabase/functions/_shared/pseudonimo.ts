// Pseudônimo de pesquisa: HMAC-SHA256 do e-mail normalizado com o código do projeto, usando o segredo RESEARCH_HMAC_KEY.
// Um código por aluno DENTRO de cada projeto (o mesmo aluno tem códigos diferentes em projetos diferentes).
// O e-mail nunca é gravado junto do código: o código é calculado na hora da exportação.
// Quem tem a chave e a lista de e-mails consegue refazer os códigos; sem a chave, não.

const normEmail = (e: unknown) => (typeof e === "string" ? e.trim().toLowerCase() : "");

export function chaveConfigurada(): { ok: boolean; motivo?: string } {
  const k = Deno.env.get("RESEARCH_HMAC_KEY") || "";
  if (!k) return { ok: false, motivo: "O segredo RESEARCH_HMAC_KEY não está cadastrado." };
  if (k.length < 32) return { ok: false, motivo: "RESEARCH_HMAC_KEY tem menos de 32 caracteres." };
  return { ok: true };
}

export async function pseudonimo(projectId: string, email: string): Promise<string> {
  const chave = chaveConfigurada();
  if (!chave.ok) throw new Error(chave.motivo);
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(Deno.env.get("RESEARCH_HMAC_KEY")!),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${projectId}:${normEmail(email)}`));
  const hex = Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, "0")).join("");
  return `P${hex.slice(0, 20)}`;
}
