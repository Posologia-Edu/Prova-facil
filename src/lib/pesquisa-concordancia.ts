// Medidas de concordância entre duas notas (IA x docente, ou IA x outra IA). Funções puras, sem dependências.

export interface ParNotas { a: number; b: number }

export interface Concordancia {
  n: number;
  viesMedio: number;          // média de (a - b): positivo = a dá nota maior
  dpDiferenca: number;
  limiteInferior: number;     // Bland-Altman: viés - 1,96 dp
  limiteSuperior: number;
  erroAbsolutoMedio: number;
  dentroDe1: number;          // fração de pares com |a - b| <= 1 ponto
  spearman: number | null;
  icc: number | null;         // ICC(2,1): efeitos aleatórios, concordância absoluta, avaliador único
  kappaPonderado: number | null; // kappa com pesos quadráticos, notas arredondadas para inteiros de 0 a 10
}

const media = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length;
const dp = (v: number[]) => { if (v.length < 2) return 0; const m = media(v); return Math.sqrt(v.reduce((s, x) => s + (x - m) ** 2, 0) / (v.length - 1)); };

function postos(v: number[]): number[] {
  const idx = v.map((x, i) => [x, i] as const).sort((p, q) => p[0] - q[0]);
  const r = new Array<number>(v.length);
  let i = 0;
  while (i < idx.length) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
    const m = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) r[idx[k][1]] = m;
    i = j + 1;
  }
  return r;
}
function pearson(x: number[], y: number[]): number | null {
  const mx = media(x), my = media(y);
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < x.length; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; syy += (y[i] - my) ** 2; }
  return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : null;
}

/** ICC(2,1) para dois avaliadores (McGraw e Wong, concordância absoluta). */
function icc21(pares: ParNotas[]): number | null {
  const n = pares.length;
  if (n < 3) return null;
  const k = 2;
  const todas = pares.flatMap((p) => [p.a, p.b]);
  const gm = media(todas);
  const mAlvo = pares.map((p) => (p.a + p.b) / 2);
  const mA = media(pares.map((p) => p.a)), mB = media(pares.map((p) => p.b));
  const ssAlvo = k * mAlvo.reduce((s, m) => s + (m - gm) ** 2, 0);
  const ssCol = n * ((mA - gm) ** 2 + (mB - gm) ** 2);
  const ssTot = todas.reduce((s, x) => s + (x - gm) ** 2, 0);
  const ssErr = ssTot - ssAlvo - ssCol;
  const msr = ssAlvo / (n - 1), msc = ssCol / (k - 1), mse = ssErr / ((n - 1) * (k - 1));
  const den = msr + (k - 1) * mse + (k * (msc - mse)) / n;
  return den !== 0 ? (msr - mse) / den : null;
}

function kappaQuadratico(pares: ParNotas[], min = 0, max = 10): number | null {
  const cat = max - min + 1;
  if (pares.length < 3) return null;
  const O = Array.from({ length: cat }, () => new Array<number>(cat).fill(0));
  const lin = new Array<number>(cat).fill(0), col = new Array<number>(cat).fill(0);
  const cl = (x: number) => Math.min(max, Math.max(min, Math.round(x))) - min;
  for (const p of pares) { const i = cl(p.a), j = cl(p.b); O[i][j]++; lin[i]++; col[j]++; }
  const n = pares.length;
  let num = 0, den = 0;
  for (let i = 0; i < cat; i++) for (let j = 0; j < cat; j++) {
    const w = ((i - j) ** 2) / ((cat - 1) ** 2);
    num += w * O[i][j];
    den += w * ((lin[i] * col[j]) / n);
  }
  return den > 0 ? 1 - num / den : null;
}

export function concordancia(pares: ParNotas[], escalaMax = 10): Concordancia | null {
  const v = pares.filter((p) => Number.isFinite(p.a) && Number.isFinite(p.b));
  if (v.length < 2) return null;
  const dif = v.map((p) => p.a - p.b);
  const vies = media(dif), d = dp(dif);
  const a = v.map((p) => p.a), b = v.map((p) => p.b);
  return {
    n: v.length, viesMedio: vies, dpDiferenca: d, limiteInferior: vies - 1.96 * d, limiteSuperior: vies + 1.96 * d,
    erroAbsolutoMedio: media(dif.map(Math.abs)), dentroDe1: dif.filter((x) => Math.abs(x) <= 1).length / dif.length,
    spearman: pearson(postos(a), postos(b)), icc: icc21(v), kappaPonderado: escalaMax === 10 ? kappaQuadratico(v) : null,
  };
}

/** Gerador pseudoaleatório com semente (mulberry32): o mesmo conjunto de pares dá sempre o mesmo intervalo. */
function gerador(semente: number) {
  let a = semente >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Intervalo de 95% por bootstrap percentil: reamostra os pares com reposição B vezes e calcula a estatística em cada amostra.
 * Devolve null com menos de 5 pares ou se a estatística não puder ser calculada na maioria das amostras.
 */
export function icBootstrap(pares: ParNotas[], estat: (p: ParNotas[]) => number | null, B = 1000, semente = 20261208): [number, number] | null {
  const v = pares.filter((p) => Number.isFinite(p.a) && Number.isFinite(p.b));
  if (v.length < 5) return null;
  const rnd = gerador(semente);
  const vals: number[] = [];
  for (let i = 0; i < B; i++) {
    const am = Array.from({ length: v.length }, () => v[Math.floor(rnd() * v.length)]);
    const e = estat(am);
    if (e !== null && Number.isFinite(e)) vals.push(e);
  }
  if (vals.length < B * 0.5) return null;
  vals.sort((x, y) => x - y);
  const q = (p: number) => vals[Math.min(vals.length - 1, Math.max(0, Math.floor(p * vals.length)))];
  return [q(0.025), q(0.975)];
}

export const fmt = (x: number | null | undefined, casas = 2) => (x === null || x === undefined || Number.isNaN(x) ? "—" : x.toFixed(casas).replace(".", ","));
