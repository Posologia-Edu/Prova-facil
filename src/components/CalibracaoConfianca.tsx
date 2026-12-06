import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card } from "@/components/ui/card";

interface Linha { nivel: 1 | 2 | 3; n: number; acertos: number }
const ROTULO: Record<number, string> = { 1: "Pouca confiança", 2: "Confiança média", 3: "Muita confiança" };

/**
 * Calibração da turma: a confiança que os alunos marcaram em cada questão objetiva contra o acerto real.
 * Só aparece se a prova pediu a confiança. Excesso de confiança = confiança média menos taxa de acerto
 * (confiança 1, 2 e 3 valem 0, 0,5 e 1). Não mexe em nota nenhuma.
 */
export function CalibracaoConfianca({ sessionIds }: { sessionIds: string[] }) {
  const [linhas, setLinhas] = useState<Linha[] | null>(null);
  const chave = sessionIds.join(",");

  useEffect(() => {
    if (!sessionIds.length) { setLinhas(null); return; }
    let vivo = true;
    (async () => {
      const acc: Record<number, Linha> = { 1: { nivel: 1, n: 0, acertos: 0 }, 2: { nivel: 2, n: 0, acertos: 0 }, 3: { nivel: 3, n: 0, acertos: 0 } };
      for (let i = 0; i < sessionIds.length; i += 60) {
        const { data } = await supabase.from("student_answers").select("answer_json, is_correct").in("session_id", sessionIds.slice(i, i + 60)).not("is_correct", "is", null).limit(10000);
        for (const a of (data as any[]) || []) {
          const c = Number(a?.answer_json?.confidence);
          if (c === 1 || c === 2 || c === 3) { acc[c].n++; if (a.is_correct) acc[c].acertos++; }
        }
      }
      if (vivo) setLinhas(Object.values(acc));
    })();
    return () => { vivo = false; };
  }, [chave]); // eslint-disable-line react-hooks/exhaustive-deps

  const total = linhas?.reduce((s, l) => s + l.n, 0) || 0;
  if (!linhas || total === 0) return null;
  const acertoGeral = linhas.reduce((s, l) => s + l.acertos, 0) / total;
  const confMedia = linhas.reduce((s, l) => s + l.n * ((l.nivel - 1) / 2), 0) / total;
  const excesso = confMedia - acertoGeral;
  const pct = (x: number) => `${Math.round(x * 100)}%`;

  return (
    <Card className="p-5">
      <div className="label-mono">Calibração: confiança × acerto</div>
      <p className="mt-1 text-xs text-muted-foreground">
        {total} respostas objetivas com confiança marcada. Uma turma bem calibrada acerta mais onde se diz mais confiante.
      </p>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        {linhas.map((l) => (
          <div key={l.nivel} className="rounded-md border p-3">
            <p className="text-xs text-muted-foreground">{ROTULO[l.nivel]}</p>
            <p className="mt-1 font-heading text-2xl font-medium tabular-nums">{l.n ? pct(l.acertos / l.n) : "—"}</p>
            <p className="text-xs text-muted-foreground">de acerto em {l.n} resposta(s)</p>
          </div>
        ))}
      </div>
      <p className="mt-3 text-sm">
        Confiança média {pct(confMedia)} contra acerto {pct(acertoGeral)}:{" "}
        <b>{Math.abs(excesso) < 0.05 ? "bem calibrada" : excesso > 0 ? `excesso de confiança de ${Math.round(excesso * 100)} pontos` : `falta de confiança de ${Math.round(-excesso * 100)} pontos`}</b>.
      </p>
    </Card>
  );
}
