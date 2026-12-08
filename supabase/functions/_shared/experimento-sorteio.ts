// Sorteio por blocos permutados, determinístico a partir de uma semente (HMAC-SHA256).
// Sem dependência de Deno: o mesmo arquivo roda nas funções e nos testes (vitest).
//
// Como funciona: dentro de cada estrato (ex.: docente + turma) os itens recebem posições 1, 2, 3...
// Cada bloco de `blockSize` posições contém cada braço o mesmo número de vezes, em ordem embaralhada
// pela semente. Assim os braços ficam equilibrados a cada bloco e ninguém consegue prever o próximo
// sem a semente.

const enc = new TextEncoder();

async function hmacBytes(seed: string, msg: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", enc.encode(seed), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(msg)));
}

/** Inteiro uniforme em [0, n) a partir dos primeiros 4 bytes do HMAC (viés desprezível para n pequeno). */
async function inteiro(seed: string, msg: string, n: number): Promise<number> {
  const b = await hmacBytes(seed, msg);
  const v = ((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) >>> 0;
  return v % n;
}

/** Ordem dos braços em um bloco: cada braço aparece blockSize/arms.length vezes, embaralhados (Fisher-Yates). */
export async function permutacaoDoBloco(seed: string, stratum: string, bloco: number, arms: string[], blockSize: number): Promise<string[]> {
  if (arms.length < 2 || blockSize % arms.length !== 0) throw new Error("blockSize precisa ser múltiplo do número de braços");
  const v: string[] = [];
  for (let k = 0; k < blockSize / arms.length; k++) v.push(...arms);
  for (let i = v.length - 1; i > 0; i--) {
    const j = await inteiro(seed, `perm|${stratum}|${bloco}|${i}`, i + 1);
    [v[i], v[j]] = [v[j], v[i]];
  }
  return v;
}

/** Braço da posição `seq` (começa em 1) do estrato. */
export async function bracoDaPosicao(seed: string, stratum: string, seq: number, arms: string[], blockSize: number): Promise<string> {
  if (!Number.isInteger(seq) || seq < 1) throw new Error("seq precisa ser inteiro a partir de 1");
  const bloco = Math.floor((seq - 1) / blockSize);
  const perm = await permutacaoDoBloco(seed, stratum, bloco, arms, blockSize);
  return perm[(seq - 1) % blockSize];
}

/** O item cai na subamostra comum (corrigida às cegas por todos)? Determinístico por item, não por posição. */
export async function naSubamostra(seed: string, refId: string, pct: number): Promise<boolean> {
  if (!(pct > 0)) return false;
  const v = await inteiro(seed, `sub|${refId}`, 1_000_000);
  return v < pct * 10_000;
}
