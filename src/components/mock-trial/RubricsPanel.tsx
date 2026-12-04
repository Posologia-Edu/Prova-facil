import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Gavel, GraduationCap, Sparkles, Users, Scale } from "lucide-react";
import {
  AI_ADVOCACY_CRITERIA,
  AI_JURY_CRITERIA,
  MT_EVALUATOR_WEIGHTS,
  MT_PEER_MIN_COHORT,
  MT_PEER_MIN_RATERS,
  MT_PEER_SPREAD,
  SCORE_BANDS,
  type RubricCriterion,
} from "@/lib/mock-trial-rubrics";
import { JUDGE_EVALUATION_TEMPLATE, TEACHER_EVALUATION_TEMPLATE } from "@/lib/mock-trial-evaluation-templates";
import { getMtPeerEvalCriteria } from "@/lib/mt-peer-eval";

/**
 * Aba "Rubricas": só leitura. Lê das mesmas constantes que a IA e o cálculo da nota usam,
 * então o que aparece aqui é exatamente o que vale.
 */

function Weight({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <div className={`rounded-md border p-3 ${tone}`}>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="text-2xl font-bold">{value}%</div>
    </div>
  );
}

function AiTable({ criteria }: { criteria: RubricCriterion[] }) {
  return (
    <div className="space-y-3">
      {criteria.map((c) => (
        <div key={c.id} className="rounded-md border p-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="font-medium text-sm">{c.label}</span>
            <Badge variant="outline">peso {c.weight}%</Badge>
          </div>
          <p className="text-xs text-muted-foreground mt-1">{c.description}</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 mt-2">
            {c.levels.map((l, i) => (
              <div key={i} className="rounded border bg-muted/30 p-2 text-xs">
                <div className="font-semibold mb-0.5">
                  {SCORE_BANDS[i].range} · {SCORE_BANDS[i].name}
                </div>
                {l}
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function FormTable({ fields }: { fields: { id: string; label: string; description?: string; type: string }[] }) {
  return (
    <div className="space-y-2">
      {fields
        .filter((f) => f.type === "scale")
        .map((f) => (
          <div key={f.id} className="rounded-md border p-3">
            <div className="font-medium text-sm">{f.label}</div>
            {f.description && <p className="text-xs text-muted-foreground mt-1">{f.description}</p>}
          </div>
        ))}
    </div>
  );
}

export function RubricsPanel() {
  const adv = MT_EVALUATOR_WEIGHTS.advocacy;
  const jur = MT_EVALUATOR_WEIGHTS.jury;
  const peer = getMtPeerEvalCriteria("prosecution");
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="font-heading text-lg font-medium flex items-center gap-2">
            <Scale className="h-4 w-4" /> Como a nota do grupo é formada
          </CardTitle>
          <p className="text-xs text-muted-foreground mt-1">
            Esta aba só mostra as regras em uso. Cada avaliador tem uma tarefa só, para o mesmo ponto não contar duas vezes.
            Se faltar um avaliador, os pesos dos presentes são recalculados e a nota mostra "x de y avaliações".
          </p>
        </CardHeader>
        <CardContent className="space-y-4">
          <div>
            <div className="text-sm font-medium mb-2">Acusação e Defesa</div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Weight label="Juiz (forma: rito, postura, testemunhas, tempo)" value={adv.judge} tone="" />
              <Weight label="Professor (o que se viu em plenário e conteúdo)" value={adv.teacher} tone="" />
              <Weight label="IA (o que foi escrito, comparado ao processo e ao gabarito)" value={adv.ai} tone="" />
            </div>
          </div>
          <div>
            <div className="text-sm font-medium mb-2">Júri Técnico</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Weight label="Professor" value={jur.teacher} tone="" />
              <Weight label="IA" value={jur.ai} tone="" />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            Depois da nota do grupo, o professor pode marcar falta, falta justificada ou lançar nota manual por aluno (a nota manual
            é a palavra final e ignora o bônus dos colegas).
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="font-heading text-base font-medium flex items-center gap-2">
            <Sparkles className="h-4 w-4" /> IA sobre Acusação e Defesa
          </CardTitle>
          <p className="text-xs text-muted-foreground mt-1">
            A IA lê o processo inteiro, o gabarito do professor, as anotações do juiz e os envios dos grupos. Devolve só as notas por critério;
            o sistema calcula a nota geral com os pesos abaixo. "Alinhamento com o júri" não vale nota: a IA só comenta, em texto, se o
            veredito foi coerente com as provas.
          </p>
        </CardHeader>
        <CardContent><AiTable criteria={AI_ADVOCACY_CRITERIA} /></CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="font-heading text-base font-medium flex items-center gap-2">
            <Gavel className="h-4 w-4" /> IA e Professor sobre o Júri Técnico
          </CardTitle>
          <p className="text-xs text-muted-foreground mt-1">
            Os mesmos três critérios valem para a IA e para a nota do professor (aba "Avaliação do Professor"). O júri não é avaliado por acertar
            o veredito, e sim por decidir com base nas provas.
          </p>
        </CardHeader>
        <CardContent><AiTable criteria={AI_JURY_CRITERIA} /></CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="font-heading text-base font-medium flex items-center gap-2">
            <Gavel className="h-4 w-4" /> Juiz (escala 0 a 10, média simples)
          </CardTitle>
        </CardHeader>
        <CardContent><FormTable fields={JUDGE_EVALUATION_TEMPLATE.fields as any} /></CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="font-heading text-base font-medium flex items-center gap-2">
            <GraduationCap className="h-4 w-4" /> Professor, sobre Acusação e Defesa (escala 0 a 10, média simples)
          </CardTitle>
        </CardHeader>
        <CardContent><FormTable fields={TEACHER_EVALUATION_TEMPLATE.fields as any} /></CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="font-heading text-base font-medium flex items-center gap-2">
            <Users className="h-4 w-4" /> Avaliação entre colegas (0 a 5)
          </CardTitle>
          <p className="text-xs text-muted-foreground mt-1">
            Ajuste individual de até ±1,0 sobre a nota do grupo. Vale com pelo menos {MT_PEER_MIN_RATERS} colegas avaliando. Com {MT_PEER_MIN_COHORT} avaliações
            ou mais no processo, o ponto neutro é a média da turma (distância de {MT_PEER_SPREAD} ponto dá o ajuste máximo); com menos, o ponto neutro é 2,5.
          </p>
        </CardHeader>
        <CardContent>
          <div className="space-y-2">
            {peer.map((c) => (
              <div key={c.key} className="rounded-md border p-3">
                <div className="font-medium text-sm">{c.label}</div>
                <p className="text-xs text-muted-foreground mt-1">{c.description}</p>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
