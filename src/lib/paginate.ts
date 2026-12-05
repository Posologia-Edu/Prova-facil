// O Supabase corta qualquer consulta em 1000 linhas sem avisar. Este helper lê página por página até acabar.
// Uso: const rows = await fetchAllRows((from, to) => supabase.from("question_bank").select("*").eq(...).order("id").range(from, to));
// A consulta precisa ter ORDER BY estável (ex.: created_at desc, id) para as páginas não se repetirem nem pularem linhas.

export async function fetchAllRows<T = any>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: any }>,
  pageSize = 1000,
): Promise<T[]> {
  const all: T[] = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await page(from, from + pageSize - 1);
    if (error) throw error;
    const rows = data || [];
    all.push(...rows);
    if (rows.length < pageSize) break;
  }
  return all;
}

/** Quebra uma lista de ids em lotes (o `.in()` da API aceita poucas centenas de ids por chamada). */
export function chunk<T>(items: T[], size = 100): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
