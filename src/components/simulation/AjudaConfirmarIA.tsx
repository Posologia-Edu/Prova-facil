import { Info } from "lucide-react";

/** Texto de apoio ao professor antes de confirmar a sugestão da IA (D11 do plano da rubrica). */
export default function AjudaConfirmarIA() {
  return (
    <details className="rounded-md border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
      <summary className="flex cursor-pointer items-center gap-1.5 font-medium text-foreground"><Info className="h-3.5 w-3.5" />Como usar a sugestão da IA</summary>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        <li>A IA é uma segunda leitura. Só vale a nota que você confirma.</li>
        <li>Leia o trabalho do aluno antes de olhar a sugestão: a nota da IA tende a ancorar a sua.</li>
        <li>Compare cada critério com os níveis da rubrica (0 a 4). Ajuste sempre que discordar da justificativa.</li>
        <li>Desconfie das notas todas iguais e das extremas (0 ou 4) sem uma frase do aluno que as sustente.</li>
        <li>Marque “não se aplica” só quando o caso realmente não pede o critério.</li>
      </ul>
    </details>
  );
}
