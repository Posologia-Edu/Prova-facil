import { MessageSquareText } from "lucide-react";

/** Roteiro de debriefing em 3 fases (reação, análise, síntese) à vista do professor durante a devolutiva da anamnese. */
export default function RoteiroDevolutiva() {
  return (
    <details className="rounded-lg border bg-card px-4 py-3 text-sm">
      <summary className="flex cursor-pointer items-center gap-2 font-medium"><MessageSquareText className="h-4 w-4" />Roteiro da devolutiva em 3 fases (15 min)</summary>
      <ol className="mt-3 list-decimal space-y-2 pl-5 text-muted-foreground">
        <li><strong className="text-foreground">Reação (2 min).</strong> Como cada um se sentiu, o farmacêutico primeiro.</li>
        <li><strong className="text-foreground">Análise (8 min).</strong> O farmacêutico diz um acerto e uma melhoria. O paciente conta como se sentiu. O observador traz fatos e frases, não julgamentos. Você aprofunda 1 ou 2 pontos críticos, os de menor nota, usando os níveis da rubrica.</li>
        <li><strong className="text-foreground">Síntese (5 min).</strong> Cada um diz uma coisa que fará diferente na próxima entrevista.</li>
      </ol>
      <p className="mt-2 text-xs text-muted-foreground">Primeiro quem atendeu, depois os outros: começar pelo professor fecha a conversa dos alunos.</p>
    </details>
  );
}
