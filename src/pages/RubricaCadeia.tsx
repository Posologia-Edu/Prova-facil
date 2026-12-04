import { useNavigate } from "react-router-dom";
import { ArrowLeft, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/page-header";
import type { ConteudoRubrica } from "@/components/simulation/RubricaMetodologia";
import { RUBRICA_ANAMNESE } from "@/lib/rubrica-metodologia/anamnese";
import { RUBRICA_SOAP } from "@/lib/rubrica-metodologia/soap";
import { RUBRICA_RECON } from "@/lib/rubrica-metodologia/recon";
import { RUBRICA_DOC } from "@/lib/rubrica-metodologia/doc";
import { MATRIZ_COMPETENCIAS } from "@/lib/rubrica-metodologia/matriz";

const MODULOS: { conteudo: ConteudoRubrica; entrega: string; recebe: string }[] = [
  { conteudo: RUBRICA_ANAMNESE, recebe: "Caso e roteiro do paciente virtual", entrega: "Entrega o registro ao SOAP" },
  { conteudo: RUBRICA_SOAP, recebe: "Registro da anamnese (ou a ficha do paciente reserva)", entrega: "Entrega o paciente e os problemas à Reconciliação" },
  { conteudo: RUBRICA_RECON, recebe: "Caso derivado do mesmo paciente, com transição de cuidado", entrega: "Entrega a conciliação à Documentação" },
  { conteudo: RUBRICA_DOC, recebe: "Casos e conciliação da Reconciliação", entrega: "Fecha o ciclo de cuidado" },
];

const qtd = (c: ConteudoRubrica) => c.instrumentos[0].dominios.reduce((s, d) => s + d.criterios.length, 0);

/** Página-resumo da cadeia: os quatro módulos, a regra de nota de cada um e a matriz de competências. */
export default function RubricaCadeia() {
  const navigate = useNavigate();
  return (
    <div className="space-y-8">
      <Button variant="ghost" size="sm" className="-ml-2 print:hidden" onClick={() => navigate("/simulations")}><ArrowLeft className="mr-1 h-4 w-4" />Simulações</Button>
      <PageHeader
        title="Rubrica e metodologia da cadeia"
        description="Os quatro módulos da simulação realística em sequência: o que cada um cobra, como a nota fecha e o que passa de um para o seguinte. Para o método e os critérios completos, abra a aba “Rubrica e metodologia” dentro da sala de cada módulo."
        actions={<Button variant="outline" className="print:hidden" onClick={() => window.print()}><Printer className="h-4 w-4 mr-1.5" />Imprimir ou salvar em PDF</Button>}
      />

      <section className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
        {MODULOS.map((m, i) => (
          <Card key={m.conteudo.modulo} className="p-4 space-y-3">
            <div>
              <span className="text-[11px] font-mono text-muted-foreground">{i + 1} de 4</span>
              <h2 className="text-base font-semibold text-foreground">{m.conteudo.modulo}</h2>
            </div>
            <p className="text-sm text-muted-foreground">{m.conteudo.formato}</p>
            <div className="flex h-8 overflow-hidden rounded-md border text-[11px] font-medium text-primary-foreground">
              {m.conteudo.nota.partes.map((p, k) => (
                <div key={p.nome} style={{ width: `${p.pct}%` }} className={`${["bg-primary", "bg-highlight", "bg-muted-foreground"][k % 3]} grid place-content-center truncate px-1`}>{p.pct}%</div>
              ))}
            </div>
            <ul className="text-xs text-muted-foreground space-y-0.5">
              {m.conteudo.nota.partes.map((p) => <li key={p.nome}>{p.nome} ({p.pct}%)</li>)}
              <li>{qtd(m.conteudo)} critérios na rubrica principal</li>
            </ul>
            <p className="text-xs"><strong>Recebe:</strong> <span className="text-muted-foreground">{m.recebe}</span></p>
            <Badge variant="secondary" className="whitespace-normal text-left">{m.entrega}</Badge>
          </Card>
        ))}
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-semibold text-foreground">Duas regras de nota</h2>
        <p className="text-sm text-muted-foreground max-w-3xl">Na anamnese há dois avaliadores ao vivo e um registro escrito, então a nota é 70% da média do professor e do observador mais 30% do registro. Nos outros três módulos o produto é só escrito e a segunda opinião vem de colegas: 80% da rubrica confirmada pelo professor mais 20% da revisão. Sem revisão recebida, vale só a rubrica; sem a nota do professor, não existe nota final.</p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-semibold text-foreground">O que cada módulo cobra de cada competência</h2>
        <p className="text-sm text-muted-foreground max-w-3xl">Mostra a mesma competência crescendo ao longo da cadeia, para ver o que o aluno já treinou antes de chegar a cada módulo. Os números são os pesos na rubrica de cada módulo.</p>
        <div className="flex flex-wrap gap-4 text-xs text-muted-foreground">
          <span><i className="inline-block h-2.5 w-2.5 rounded-sm bg-success/20 border border-success mr-1.5" />critério próprio</span>
          <span><i className="inline-block h-2.5 w-2.5 rounded-sm bg-warning/20 border border-warning mr-1.5" />parte de outro critério</span>
          <span><i className="inline-block h-2.5 w-2.5 rounded-sm bg-muted mr-1.5" />não avaliado</span>
        </div>
        <div className="overflow-x-auto rounded-lg border bg-card">
          <table className="w-full min-w-[760px] text-sm">
            <thead><tr className="bg-muted text-left text-xs text-muted-foreground"><th className="p-2.5 font-medium">Competência</th>{MODULOS.map((m) => <th key={m.conteudo.modulo} className="p-2.5 font-medium">{m.conteudo.modulo}</th>)}</tr></thead>
            <tbody>
              {MATRIZ_COMPETENCIAS.map((r) => (
                <tr key={r.competencia} className="border-t align-top">
                  <td className="p-2.5 font-medium">{r.competencia}</td>
                  {r.celulas.map((c, i) => (
                    <td key={i} className={`p-2.5 text-xs ${c ? (c.tipo === "proprio" ? "bg-success/10" : "bg-warning/10") : "text-muted-foreground"}`}>
                      {c ? <><b className="block font-mono text-[10px] mb-0.5">{c.tipo === "proprio" ? "PRÓPRIO" : "PARTE DE OUTRO"}</b>{c.texto}</> : "—"}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
