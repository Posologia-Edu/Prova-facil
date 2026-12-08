import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Bot, EyeOff, Eye, Loader2, MessageSquare } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsContent, TabsListLine, TabsTriggerLine } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import AITutorChat from "@/components/AITutorChat";
import type { Json } from "@/integrations/supabase/types";
import { parseTeacherScore, questionReference } from "@/lib/exam-review";
import { abrirCorrecao, confirmarCorrecao, gravarNotaCega, type CorrecaoEstado } from "@/lib/pesquisa-correcao";

export interface ReviewAnswerRow {
  id: string;
  question_id: string;
  answer_text: string | null;
  answer_json: Json;
  is_correct: boolean | null;
  points_earned: number | null;
  max_points: number | null;
  ai_score: number | null;
  ai_feedback: string | null;
  teacher_score: number | null;
  teacher_feedback: string | null;
  grading_status: string;
  question_bank: { type: string; content_json: Json } | null;
}

/** Referência de correção da questão (resposta esperada, espelho, critérios), mostrada ao professor ao revisar. */
function ReferenceBox({ answer }: { answer: ReviewAnswerRow }) {
  const refs = questionReference((answer.question_bank?.content_json || {}) as Record<string, any>);
  if (refs.length === 0) {
    return <p className="rounded-md border border-warning/40 bg-warning/10 p-3 text-xs text-warning-ink">Esta questão não tem resposta esperada nem critérios cadastrados: a correção (da IA e a sua) fica sem referência.</p>;
  }
  return (
    <div className="space-y-2 rounded-md border-l-4 border-success/70 bg-success/5 p-3">
      {refs.map((r) => (
        <div key={r.label}>
          <Label className="label-mono text-success">{r.label}</Label>
          <p className="mt-1 whitespace-pre-wrap text-xs">{r.value}</p>
        </div>
      ))}
    </div>
  );
}

export function getAnswerStatement(answer: ReviewAnswerRow | null | undefined, fallback = "Questão") {
  const cj = (answer?.question_bank?.content_json || {}) as Record<string, unknown>;
  return (cj.question_text as string) || (cj.statement as string) || (cj.title as string) || fallback;
}

interface ExamAnswerReviewDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  answer: ReviewAnswerRow | null;
  tab: string;
  onTabChange: (tab: string) => void;
  teacherScore: string;
  onTeacherScoreChange: (value: string) => void;
  teacherFeedback: string;
  onTeacherFeedbackChange: (value: string) => void;
  /** Fluxo antigo: grava direto. Só é usado quando a resposta não está em um experimento de pesquisa. */
  onSave: () => void;
  onSuggestScore: (score: number, feedback: string) => void;
  /** Resposta em experimento: a tela já gravou pela função; recarregue as respostas (e feche o diálogo se fechar for true). */
  onSaved?: (o: { fechar: boolean }) => void;
}

// Revisão de uma resposta: Tutor de IA e Nota manual. Usado na aba Correção do editor e no Monitoramento.
export default function ExamAnswerReviewDialog({
  open,
  onOpenChange,
  answer,
  tab,
  onTabChange,
  teacherScore,
  onTeacherScoreChange,
  teacherFeedback,
  onTeacherFeedbackChange,
  onSave,
  onSuggestScore,
  onSaved,
}: ExamAnswerReviewDialogProps) {
  // Estado da correção em experimento de pesquisa. null = ainda consultando (só para dissertativas).
  const [estado, setEstado] = useState<CorrecaoEstado | null>(null);
  // Braço cego: a IA revelada depois que o professor gravou a nota às cegas nesta abertura do diálogo.
  const [revelada, setRevelada] = useState<{ ai: { score: number; feedback: string } | null } | null>(null);
  const [gravando, setGravando] = useState(false);
  const dissertativa = answer?.question_bank?.type === "open_ended";

  useEffect(() => {
    setRevelada(null);
    if (!open || !answer) { setEstado(null); return; }
    if (!dissertativa) { setEstado({ experimento: false }); return; }
    let vivo = true;
    setEstado(null);
    abrirCorrecao(answer.id)
      .then((e) => { if (vivo) setEstado(e); })
      .catch(() => { if (vivo) { setEstado({ experimento: false }); toast.warning("Não foi possível consultar o experimento de pesquisa; a correção seguirá o fluxo normal."); } });
    return () => { vivo = false; };
  }, [open, answer?.id, dissertativa]);

  const exp = estado?.experimento ? estado : null;
  const cegoSemRevelar = exp?.arm === "cego" && !exp.revelada && !revelada;
  // Nota da IA que o professor pode ver agora: nunca no braço cego antes de gravar a sua.
  const ia: { score: number | null; feedback: string | null } | null = cegoSemRevelar
    ? null
    : revelada?.ai
      ? { score: revelada.ai.score, feedback: revelada.ai.feedback }
      : exp?.ai
        ? { score: exp.ai.score, feedback: exp.ai.feedback }
        : answer && answer.ai_feedback
          ? { score: answer.ai_score, feedback: answer.ai_feedback }
          : null;

  const salvar = async () => {
    if (!answer) return;
    if (!exp) { onSave(); return; }
    const p = parseTeacherScore(teacherScore, Number(answer.max_points) || 1);
    if (!p.ok) { toast.error(p.error); return; }
    setGravando(true);
    try {
      if (cegoSemRevelar) {
        const r = await gravarNotaCega(answer.id, p.value, teacherFeedback);
        setRevelada({ ai: r });
        toast.success(r ? "Nota gravada. A avaliação da IA foi revelada: confira e confirme a nota final." : "Nota gravada. A IA ainda não tinha corrigido esta resposta.");
        onSaved?.({ fechar: false });
      } else {
        await confirmarCorrecao(answer.id, p.value, teacherFeedback);
        toast.success("Avaliação salva.");
        onSaved?.({ fechar: true });
      }
    } catch (e: any) {
      toast.error(e?.message || "Não foi possível salvar a nota.");
    }
    setGravando(false);
  };

  const painelNota = answer && (
    <div className="space-y-4">
      <div>
        <Label className="label-mono">Resposta do aluno</Label>
        <p className="mt-1.5 rounded-md bg-sunken p-3 text-sm">{answer.answer_text || "Sem resposta"}</p>
      </div>
      <ReferenceBox answer={answer} />
      {cegoSemRevelar && (
        <p className="flex items-start gap-2 rounded-md border border-dashed p-3 text-xs text-muted-foreground">
          <EyeOff className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Correção às cegas: dê a sua nota sem ver a IA. Depois de gravar, a avaliação da IA aparece e você pode ajustar a nota.
        </p>
      )}
      {ia?.feedback && (
        <div>
          <Label className="label-mono flex items-center gap-1.5">
            <Bot className="h-3 w-3" /> Avaliação da IA ({ia.score}/{Number(answer.max_points)})
          </Label>
          <p className="mt-1.5 rounded-md bg-brand-soft p-3 text-sm text-brand-text">{ia.feedback}</p>
          {ia.score != null && (
            <Button type="button" size="sm" variant="outline" className="mt-2" onClick={() => onTeacherScoreChange(String(ia.score))}>
              Usar a nota da IA ({ia.score})
            </Button>
          )}
        </div>
      )}
      <Separator />
      <div className="space-y-2">
        <Label>Nota do professor (máx.: {Number(answer.max_points)})</Label>
        <Input
          type="number"
          min={0}
          max={Number(answer.max_points)}
          step={0.1}
          value={teacherScore}
          onChange={(e) => onTeacherScoreChange(e.target.value)}
        />
      </div>
      <div className="space-y-2">
        <Label>Feedback (opcional)</Label>
        <Textarea
          value={teacherFeedback}
          onChange={(e) => onTeacherFeedbackChange(e.target.value)}
          rows={3}
          placeholder="Comentário para o aluno..."
        />
      </div>
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-heading text-xl font-medium">{cegoSemRevelar ? "Correção às cegas" : "Correção com Tutor de IA"}</DialogTitle>
        </DialogHeader>
        {answer && estado === null && (
          <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Abrindo a correção…</div>
        )}
        {answer && estado !== null && cegoSemRevelar && (
          <div className="space-y-3">
            <div>
              <Label className="label-mono">Enunciado</Label>
              <p className="mt-1.5 rounded-md bg-sunken p-3 text-sm">{getAnswerStatement(answer)}</p>
            </div>
            {painelNota}
          </div>
        )}
        {answer && estado !== null && !cegoSemRevelar && (
          <Tabs value={tab} onValueChange={onTabChange} className="w-full">
            <TabsListLine>
              <TabsTriggerLine value="tutor"><MessageSquare className="h-4 w-4" />Tutor de IA</TabsTriggerLine>
              <TabsTriggerLine value="review"><Eye className="h-4 w-4" />Nota manual</TabsTriggerLine>
            </TabsListLine>

            <TabsContent value="tutor" className="mt-4 space-y-3">
              <div>
                <Label className="label-mono">Enunciado</Label>
                <p className="mt-1.5 rounded-md bg-sunken p-3 text-sm">{getAnswerStatement(answer)}</p>
              </div>
              <div>
                <Label className="label-mono">Resposta do aluno</Label>
                <p className="mt-1.5 rounded-md bg-sunken p-3 text-sm">{answer.answer_text || "Sem resposta"}</p>
              </div>
              <ReferenceBox answer={answer} />
              <Separator />
              <AITutorChat
                answerId={answer.id}
                studentAnswer={answer.answer_text || ""}
                questionStatement={getAnswerStatement(answer, "")}
                aiScore={ia?.score ?? null}
                aiFeedback={ia?.feedback ?? null}
                teacherScore={answer.teacher_score}
                maxPoints={Number(answer.max_points) || 1}
                onSuggestScore={onSuggestScore}
              />
            </TabsContent>

            <TabsContent value="review" className="mt-4 space-y-4">{painelNota}</TabsContent>
          </Tabs>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>{revelada ? "Fechar" : "Cancelar"}</Button>
          <Button onClick={salvar} disabled={gravando || estado === null}>
            {gravando ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {cegoSemRevelar ? "Gravar nota e ver a IA" : exp ? "Confirmar nota final" : "Salvar nota"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
