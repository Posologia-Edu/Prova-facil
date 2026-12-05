import { useMemo } from "react";
import { AlertTriangle } from "lucide-react";
import { Card } from "@/components/ui/card";
import { buildBlueprint, type BlueprintItem, type BucketCount } from "@/lib/exam-blueprint";

function Bars({ title, buckets, total }: { title: string; buckets: BucketCount[]; total: number }) {
  if (buckets.length === 0) return null;
  return (
    <div>
      <div className="label-mono mb-2">{title}</div>
      <div className="space-y-1.5">
        {buckets.map((b) => (
          <div key={b.key} className="grid grid-cols-[minmax(0,9rem)_1fr_auto] items-center gap-2 text-xs">
            <span className="truncate" title={b.label}>{b.label}</span>
            <div className="h-1.5 overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full bg-primary/70" style={{ width: `${total > 0 ? (b.count / total) * 100 : 0}%` }} />
            </div>
            <span className="tabular-nums text-muted-foreground">{b.count} · {String(b.points).replace(".", ",")} pts</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Resumo do que a prova cobre: conteúdo (tags), dificuldade, nível de Bloom, tipos e equilíbrio do gabarito. */
export default function ExamBlueprintCard({ items }: { items: BlueprintItem[] }) {
  const bp = useMemo(() => buildBlueprint(items), [items]);
  if (bp.total === 0) return null;

  return (
    <Card className="space-y-5 p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-heading text-lg font-medium">Blueprint da prova</h3>
        <span className="text-xs text-muted-foreground">{bp.total} questões · {String(bp.totalPoints).replace(".", ",")} pontos</span>
      </div>

      {bp.warnings.length > 0 && (
        <div className="space-y-1.5 rounded-md border border-warning/40 bg-warning/10 p-3">
          {bp.warnings.map((w) => (
            <p key={w} className="flex items-start gap-2 text-xs">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning-ink" />
              <span>{w}</span>
            </p>
          ))}
        </div>
      )}

      <div className="grid gap-6 md:grid-cols-2">
        <Bars title="Conteúdo (tags)" buckets={bp.byTag} total={bp.total} />
        <Bars title="Dificuldade" buckets={bp.byDifficulty} total={bp.total} />
        <Bars title="Nível de Bloom" buckets={bp.byBloom} total={bp.total} />
        <Bars title="Tipo de questão" buckets={bp.byType} total={bp.total} />
      </div>

      {bp.letters.total > 0 && (
        <div>
          <div className="label-mono mb-2">Letras do gabarito (múltipla escolha)</div>
          <div className="flex flex-wrap gap-2 text-xs">
            {bp.letters.counts.map((l) => (
              <span key={l.letter} className="rounded-md border px-2 py-1 tabular-nums">
                <strong>{l.letter.toUpperCase()}</strong> · {l.count}
              </span>
            ))}
          </div>
          <p className="mt-1.5 text-[11px] text-muted-foreground">A tabela mostra a letra correta de cada questão na ordem original, antes de qualquer embaralhamento.</p>
        </div>
      )}
    </Card>
  );
}
