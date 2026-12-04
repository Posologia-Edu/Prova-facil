import type { FormField } from "@/components/forms/types";
import type { CriterioRubrica, DominioRubrica } from "@/components/simulation/RubricaMetodologia";

/** Quebra "0: texto. 1: texto. ... 4: texto. [Marque “não se aplica” ...]" nos 5 níveis e no aviso de "não se aplica". */
export function lerAncoras(texto?: string): { niveis?: string[]; naoSeAplica?: string } {
  if (!texto) return {};
  const partes = texto.split(/(?:^|\s)([0-4]):\s/).slice(1);
  if (partes.length !== 10) return {};
  const niveis: string[] = [];
  for (let i = 0; i < 10; i += 2) {
    if (Number(partes[i]) !== i / 2) return {};
    niveis.push(partes[i + 1].trim());
  }
  const m = niveis[4].match(/\s*(Marque “não se aplica”.*)$/);
  if (m) {
    niveis[4] = niveis[4].slice(0, m.index).trim();
    return { niveis, naoSeAplica: m[1] };
  }
  return { niveis };
}

export const niveisDeAncoras = (texto?: string) => lerAncoras(texto).niveis;

/** Critério de rubrica 0–4 a partir de um campo do formulário (a fonte que também gera a nota). */
export function criterioDeCampo(f: FormField): CriterioRubrica {
  const { niveis, naoSeAplica } = lerAncoras(f.description);
  return {
    label: f.label,
    peso: f.max_score || 0,
    niveis,
    descricao: niveis ? undefined : f.description || undefined,
    naoSeAplica: naoSeAplica ?? (f.allow_na ? "Aceita “não se aplica” quando o caso não pede este item." : undefined),
  };
}

/** Agrupa critérios (por id) em domínios, na ordem dada. Falha se um id não existir, para a aba nunca divergir do código. */
export function agrupar(campos: FormField[], defs: [string, string[]][]): DominioRubrica[] {
  return defs.map(([dominio, ids]) => ({
    dominio,
    criterios: ids.map((id) => {
      const f = campos.find((c) => c.id === id);
      if (!f) throw new Error(`Critério ausente na rubrica: ${id}`);
      return criterioDeCampo(f);
    }),
  }));
}

/** Itens com nota de um formulário de revisão (Sim, Parcial, Não), em um único domínio. */
export function itensDeRevisao(campos: FormField[], dominio: string): DominioRubrica[] {
  return [{ dominio, criterios: campos.filter((f) => f.type !== "section_header" && (f.max_score || 0) > 0).map(criterioDeCampo) }];
}
