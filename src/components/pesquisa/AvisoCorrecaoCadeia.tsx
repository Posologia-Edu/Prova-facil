import { EyeOff } from "lucide-react";
import type { CorrecaoCadeiaEstado } from "@/lib/pesquisa-correcao";

/** Aviso da correção em experimento de pesquisa, mais a comparação critério a critério depois da revelação da IA. */
export function AvisoCorrecaoCadeia({ estado, cego }: { estado: CorrecaoCadeiaEstado | null; cego: boolean }) {
  if (!estado?.experimento || !cego) return null;
  return (
    <p className="flex items-start gap-2 rounded-md border border-dashed p-3 text-xs text-muted-foreground">
      <EyeOff className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      <span>
        Correção às cegas: pontue os critérios sem ver a IA. {estado.ia_pronta
          ? "A IA já corrigiu e está oculta. Ao gravar a sua pontuação, a sugestão aparece e você pode ajustar."
          : "Use “Corrigir com IA” para que ela corrija (a sugestão fica oculta) e depois grave a sua pontuação."}
      </span>
    </p>
  );
}

/** Depois da revelação: o que a IA sugeriu em cada critério ao lado da pontuação do docente. */
export function ComparacaoIA({ dados, criterios, respostas }: { dados: any; criterios: { id: string; label: string }[]; respostas: Record<string, any> }) {
  const ia = dados?.ai_respostas as Record<string, any> | undefined;
  if (!ia) return null;
  const fmt = (v: any) => (v === "__na__" ? "n/a" : v === undefined || v === null ? "—" : String(v));
  return (
    <details className="rounded-lg border p-3 text-sm" open>
      <summary className="cursor-pointer font-medium">A IA sugeriu (a sua pontuação às cegas já está gravada)</summary>
      <ul className="mt-2 space-y-1 text-xs">
        {criterios.map((c) => (
          <li key={c.id} className="flex justify-between gap-3">
            <span>{String(c.label).split("?")[0].slice(0, 90)}</span>
            <span className="shrink-0 font-mono">IA {fmt(ia[c.id])} · você {fmt(respostas[c.id])}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}
