import { useState } from "react";
import { useLanguage } from "@/i18n/LanguageContext";
import { Sparkles, Loader2, Pencil, Check } from "lucide-react";
import { useSubscription, FREE_LIMITS } from "@/hooks/use-subscription";
import { useMonthlyQuestionCount } from "@/hooks/use-monthly-usage";
import { UsageLimitGate } from "@/components/PremiumGate";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { StatusBadge } from "@/components/ui/status-badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Checkbox } from "@/components/ui/checkbox";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { validateQuestion, hasErrors } from "@/lib/question-validation";
import {
  BLOOM_LABELS,
  type Bloom,
  type QuestionAudit,
  type RubricCriterion,
  type GenerateRequest,
  type AuditRequest,
  type DraftQuestion,
} from "@/lib/ai-questions";

export interface GeneratedQuestion {
  /** Id da questão já gravada no banco (preenchido ao salvar, para quem recebe onSaveQuestions não gravar de novo). */
  id?: string;
  /** Problemas de validação no momento em que a questão foi salva ou gerada (a tela recalcula ao vivo). */
  issues?: string[];
  question_text: string;
  type: string;
  difficulty: string;
  bloom_level: string;
  tags: string[];
  options?: Record<string, string>;
  correct_answer?: string;
  explanation?: string;
  /** Só para o professor: erro típico de cada distrator. Vai para generation_meta, nunca para content_json. */
  distractor_notes?: Record<string, string>;
  expected_answer?: string;
  grading_criteria?: string;
  rubric?: RubricCriterion[];
  column_a?: string[];
  column_b?: string[];
  correct_matches?: Record<string, number>;
  duplicate_of?: { id?: string; text: string } | null;
  audit?: QuestionAudit;
  /** O professor editou depois da geração/auditoria. */
  edited?: boolean;
  selected?: boolean;
}

interface AIQuestionGeneratorProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaveQuestions: (questions: GeneratedQuestion[]) => void;
}

const typeLabels: Record<string, string> = {
  multiple_choice: "Múltipla Escolha",
  true_false: "Verdadeiro/Falso",
  open_ended: "Dissertativa",
  matching: "Associação de Colunas",
};

const difficultyLabels: Record<string, string> = { easy: "Fácil", medium: "Média", hard: "Difícil" };

const MAX_COUNT = 8;

// A IA pode devolver o nível de Bloom em inglês capitalizado; o formulário manual grava em minúsculas. Fica tudo igual.
const BLOOM = ["remembering", "understanding", "applying", "analyzing", "evaluating", "creating"];
const normalizeBloom = (v: unknown) => {
  const s = String(v ?? "").trim().toLowerCase();
  return BLOOM.includes(s) ? s : "understanding";
};

/** O gerador às vezes numera a associação a partir de 1; o banco usa índices a partir de 0. */
function normalizeMatches(q: GeneratedQuestion): GeneratedQuestion {
  const m = q.correct_matches;
  if (!m || typeof m !== "object" || !Array.isArray(q.column_a) || !Array.isArray(q.column_b)) return q;
  const keys = Object.keys(m).map(Number);
  const vals = Object.values(m).map(Number);
  const n = q.column_a.length;
  const oneBasedKeys = keys.length === n && !keys.includes(0) && Math.max(...keys) === n;
  const oneBasedVals = vals.length > 0 && !vals.includes(0) && Math.max(...vals) === q.column_b.length;
  if (oneBasedKeys && oneBasedVals) {
    return { ...q, correct_matches: Object.fromEntries(Object.entries(m).map(([k, v]) => [String(Number(k) - 1), Number(v) - 1])) };
  }
  return q;
}

/**
 * Conteúdo exatamente como vai para o banco (a validação confere este mesmo objeto).
 * content_json chega ao aluno durante a prova: aqui NÃO entram distractor_notes nem audit (ficam em generation_meta).
 * A chave "rubric" entra (o servidor da prova remove do que o aluno recebe).
 */
function buildContent(q: GeneratedQuestion) {
  return {
    question_text: q.question_text,
    // V/F: mesmas alternativas fixas do formulário manual, para a tela do banco mostrar o gabarito
    options: q.type === "true_false" ? { a: "Verdadeiro", b: "Falso" } : q.options,
    correct_answer: q.correct_answer,
    explanation: q.explanation,
    expected_answer: q.expected_answer,
    grading_criteria: q.grading_criteria,
    rubric: q.type === "open_ended" && q.rubric && q.rubric.length > 0 ? q.rubric : undefined,
    column_a: q.column_a,
    column_b: q.column_b,
    correct_matches: q.correct_matches,
  };
}

/** Mensagens de erro de validação (as de aviso não bloqueiam). */
function problemsOf(q: GeneratedQuestion): string[] {
  return validateQuestion(q.type, buildContent(q)).filter((i) => i.severity === "error").map((i) => i.message);
}

/** Pede atenção do professor antes de salvar (não bloqueia). */
const needsAttention = (q: GeneratedQuestion) => !!q.audit && (q.audit.needs_review || q.audit.key_check === "disagree");

/** Extrai a mensagem de erro de uma chamada de função (o supabase.invoke esconde o corpo da resposta em error.context). */
async function invokeError(error: any): Promise<string> {
  try {
    const body = await error?.context?.json?.();
    if (body?.error) return String(body.error);
  } catch {
    /* sem corpo legível */
  }
  return error?.message || "Falha na chamada.";
}

export function AIQuestionGenerator({ open, onOpenChange, onSaveQuestions }: AIQuestionGeneratorProps) {
  const { toast } = useToast();
  const { language } = useLanguage();
  const { isPremium } = useSubscription();
  const { count: monthlyCount, refresh: refreshCount } = useMonthlyQuestionCount();
  const [step, setStep] = useState<"config" | "review">("config");
  const [loading, setLoading] = useState(false);
  const [phase, setPhase] = useState<"generate" | "audit" | null>(null);
  const [topic, setTopic] = useState("");
  const [context, setContext] = useState("");
  const [difficulty, setDifficulty] = useState("medium");
  const [questionType, setQuestionType] = useState("multiple_choice");
  const [bloom, setBloom] = useState<Bloom>("applying");
  const [optionsCount, setOptionsCount] = useState<3 | 4 | 5>(4);
  const [vignette, setVignette] = useState(true);
  const [count, setCount] = useState([3]);
  const [generated, setGenerated] = useState<GeneratedQuestion[]>([]);
  const [auditFailed, setAuditFailed] = useState(false);
  const [auditPartial, setAuditPartial] = useState(false);
  const [provider, setProvider] = useState<string | undefined>(undefined);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

  // Remaining quota for free users
  const remaining = isPremium ? Infinity : Math.max(0, FREE_LIMITS.questionsPerMonth - monthlyCount);
  const maxSlider = isPremium ? MAX_COUNT : Math.min(MAX_COUNT, remaining);

  // Clamp count to maxSlider when quota changes
  const effectiveCount = Math.min(count[0], maxSlider || 1);

  const handleGenerate = async () => {
    if (!topic.trim()) {
      toast({ title: "Informe um tópico", description: "O campo de tópico é obrigatório.", variant: "destructive" });
      return;
    }

    setLoading(true);
    setAuditFailed(false);
    setAuditPartial(false);
    setPhase("generate");
    try {
      const request: GenerateRequest = {
        phase: "generate",
        topic,
        context,
        difficulty: difficulty as GenerateRequest["difficulty"],
        questionType: questionType as GenerateRequest["questionType"],
        count: effectiveCount,
        language,
        bloom,
        ...(questionType === "multiple_choice" ? { optionsCount, vignette } : {}),
      };
      const { data, error } = await supabase.functions.invoke("generate-questions", { body: request });

      if (error) throw new Error(await invokeError(error));
      if (data?.error) {
        toast({ title: "Erro ao gerar", description: data.error, variant: "destructive" });
        return;
      }

      let drafts: DraftQuestion[] = data.questions || [];
      let usedProvider: string | undefined = data.metadata?.provider;
      let failedAudit = false;
      let partialAudit = false;

      // Fase 2: uma segunda IA, que não vê o gabarito, resolve as questões e confere contra uma lista de falhas
      if (drafts.length > 0) {
        setPhase("audit");
        try {
          // vignette: o servidor avisa enunciado curto demais quando se pediu caso clínico
          const auditRequest: AuditRequest & { vignette?: boolean } = {
            phase: "audit",
            questions: drafts,
            topic,
            language,
            ...(questionType === "multiple_choice" ? { vignette } : {}),
          };
          const { data: audited, error: auditError } = await supabase.functions.invoke("generate-questions", { body: auditRequest });
          if (auditError) throw new Error(await invokeError(auditError));
          if (audited?.error || !Array.isArray(audited?.questions) || audited.questions.length === 0) {
            throw new Error(audited?.error || "Resposta da auditoria vazia.");
          }
          drafts = audited.questions;
          usedProvider = audited.metadata?.provider || usedProvider;
          if (audited.metadata?.audit_degraded) {
            partialAudit = true;
            toast({
              title: "Auditoria parcial",
              description: "Uma das conferências por IA falhou. Algumas questões podem estar sem a checagem do gabarito: revise com atenção.",
              variant: "destructive",
            });
          }
        } catch (auditErr) {
          console.error("Falha na auditoria:", auditErr);
          failedAudit = true;
          toast({
            title: "Não foi possível auditar as questões",
            description: "As questões estão sem a conferência da segunda IA. Revise com atenção.",
            variant: "destructive",
          });
        }
      }

      // Cada questão passa pela validação antes de aparecer na revisão; a inválida fica desmarcada e bloqueada
      const questions: GeneratedQuestion[] = drafts.map((raw: any) => {
        const q = normalizeMatches({
          ...raw,
          type: questionType,
          difficulty,
          bloom_level: normalizeBloom(raw.bloom_level),
        });
        const issues = problemsOf(q);
        // Questão que a auditoria contestou não vem marcada: o professor decide conscientemente
        return { ...q, issues, selected: issues.length === 0 && !needsAttention(q) };
      });

      setProvider(usedProvider);
      setAuditFailed(failedAudit);
      setAuditPartial(partialAudit);
      setGenerated(questions);
      setEditingIndex(null);
      setStep("review");
    } catch (e: any) {
      console.error(e);
      toast({
        title: "Erro",
        description: e.message || "Falha ao gerar questões. Tente novamente.",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
      setPhase(null);
    }
  };

  const updateQuestion = (index: number, patch: Partial<GeneratedQuestion>) => {
    setGenerated((prev) => prev.map((q, i) => (i === index ? { ...q, ...patch, edited: true } : q)));
  };

  const toggleQuestion = (index: number) => {
    setGenerated((prev) =>
      prev.map((q, i) => (i === index && problemsOf(q).length === 0 ? { ...q, selected: !q.selected } : q))
    );
  };

  const selectedValid = generated.filter((q) => q.selected && problemsOf(q).length === 0);

  const handleSave = async () => {
    const selected = selectedValid;
    if (selected.length === 0) {
      toast({ title: "Nenhuma questão selecionada", variant: "destructive" });
      return;
    }

    // Re-check limit before saving (prevents race conditions)
    if (!isPremium) {
      await refreshCount();
      const currentRemaining = FREE_LIMITS.questionsPerMonth - monthlyCount;
      if (selected.length > currentRemaining) {
        toast({
          title: "Limite excedido",
          description: `Você pode salvar no máximo ${Math.max(0, currentRemaining)} questão(ões) no plano gratuito este mês. Desmarque algumas ou faça upgrade.`,
          variant: "destructive",
        });
        return;
      }
    }

    setSaving(true);
    try {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) {
        toast({ title: "Faça login primeiro.", variant: "destructive" });
        return;
      }

      const generatedAt = new Date().toISOString();
      // Tudo entra como RASCUNHO: só vira questão aprovada depois que o professor revisar
      const inserts = selected.map((q) => ({
        user_id: userData.user!.id,
        type: q.type,
        difficulty: q.difficulty,
        bloom_level: normalizeBloom(q.bloom_level),
        tags: q.tags || [],
        content_json: buildContent(q),
        review_status: "draft",
        generation_meta: {
          audit: q.audit ?? null,
          distractor_notes: q.distractor_notes ?? null,
          duplicate_of: q.duplicate_of ?? null,
          edited_after_generation: !!q.edited,
          generated_at: generatedAt,
          bloom: normalizeBloom(q.bloom_level),
          provider: provider ?? null,
        },
      }));

      const { data: inserted, error } = await supabase.from("question_bank").insert(inserts as any).select("id");
      if (error) throw error;

      // devolve o id de cada questão gravada, na mesma ordem
      const saved = selected.map((q, i) => ({ ...q, id: (inserted as any)?.[i]?.id }));
      onSaveQuestions(saved);
      refreshCount();
      handleClose();
      toast({
        title: `${selected.length} questão(ões) salva(s) como RASCUNHO`,
        description: "Revise e aprove no banco de questões antes de usar em uma prova: prova com rascunho não é publicada.",
      });
    } catch (e: any) {
      console.error(e);
      toast({ title: "Erro ao salvar", description: e.message || "Tente novamente.", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const handleClose = () => {
    setStep("config");
    setGenerated([]);
    setEditingIndex(null);
    setAuditFailed(false);
    setAuditPartial(false);
    setTopic("");
    setContext("");
    onOpenChange(false);
  };

  const invalidCount = generated.filter((q) => problemsOf(q).length > 0).length;
  const isMc = questionType === "multiple_choice";

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-w-3xl max-h-[88vh] overflow-hidden flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-secondary" />
            {step === "config" ? "Gerador de Questões com IA" : "Revisar Questões Geradas"}
          </DialogTitle>
          <DialogDescription>
            {step === "config"
              ? "Configure os parâmetros. A IA escreve seguindo as boas práticas de elaboração de itens e uma segunda IA confere o gabarito."
              : `${generated.length} questões geradas${invalidCount > 0 ? ` (${invalidCount} com problema, bloqueadas)` : ""}. Revise, edite se precisar e salve: elas entram como rascunho.`}
          </DialogDescription>
        </DialogHeader>

        {step === "config" && (
          <div className="space-y-5 py-2 overflow-auto pr-1">
            {!isPremium && (
              <UsageLimitGate current={monthlyCount} limit={FREE_LIMITS.questionsPerMonth} featureLabel="questões com IA por mês">
                <span />
              </UsageLimitGate>
            )}
            <div className="space-y-2">
              <Label>Tópico *</Label>
              <Input
                placeholder="Ex: Mecanismo de ação da Diabetes Tipo 2"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label>Contexto / Texto de Apoio (opcional)</Label>
              <Textarea
                placeholder="Cole aqui um texto, artigo ou material de referência para basear as questões..."
                value={context}
                onChange={(e) => setContext(e.target.value)}
                rows={4}
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Tipo de Questão</Label>
                <Select value={questionType} onValueChange={setQuestionType}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="multiple_choice">Múltipla Escolha</SelectItem>
                    <SelectItem value="true_false">Verdadeiro / Falso</SelectItem>
                    <SelectItem value="open_ended">Dissertativa</SelectItem>
                    <SelectItem value="matching">Associação de Colunas</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Dificuldade</Label>
                <Select value={difficulty} onValueChange={setDifficulty}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="easy">Fácil</SelectItem>
                    <SelectItem value="medium">Média</SelectItem>
                    <SelectItem value="hard">Difícil</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Nível cognitivo (Bloom)</Label>
                <Select value={bloom} onValueChange={(v) => setBloom(v as Bloom)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {(Object.keys(BLOOM_LABELS) as Bloom[]).map((b) => (
                      <SelectItem key={b} value={b}>{BLOOM_LABELS[b]}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-[11px] text-muted-foreground">Aplicar e Analisar pedem casos, não definições decoradas.</p>
              </div>
              {isMc && (
                <div className="space-y-2">
                  <Label>Alternativas por questão</Label>
                  <Select value={String(optionsCount)} onValueChange={(v) => setOptionsCount(Number(v) as 3 | 4 | 5)}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="3">3 alternativas</SelectItem>
                      <SelectItem value="4">4 alternativas</SelectItem>
                      <SelectItem value="5">5 alternativas</SelectItem>
                    </SelectContent>
                  </Select>
                  <p className="text-[11px] text-muted-foreground">
                    Três alternativas bem feitas funcionam tão bem quanto quatro ou cinco (Rodriguez, 2005).
                  </p>
                </div>
              )}
            </div>
            {isMc && (
              <div className="flex items-start justify-between gap-4 rounded-lg border p-3">
                <div>
                  <Label>Questão com caso clínico (vinheta)</Label>
                  <p className="text-xs text-muted-foreground">
                    O enunciado descreve um paciente ou situação e termina numa pergunta fechada, que dá para responder sem olhar as alternativas.
                  </p>
                </div>
                <Switch checked={vignette} onCheckedChange={setVignette} aria-label="Questão com caso clínico" />
              </div>
            )}
            <div className="space-y-2">
              <Label>Quantidade de questões: {count[0]}{!isPremium && ` (restam ${remaining} este mês)`}</Label>
              <Slider value={count} onValueChange={setCount} min={1} max={Math.max(1, maxSlider)} step={1} disabled={maxSlider === 0} />
            </div>
          </div>
        )}

        {step === "review" && (
          <div className="flex-1 overflow-auto space-y-3 py-2 pr-1">
            {auditFailed && (
              <div className="rounded border border-warning/40 bg-warning/10 p-3 text-xs text-warning-ink">
                <strong>Não foi possível auditar estas questões.</strong> Elas não passaram pela conferência da segunda IA: leia cada gabarito com atenção.
              </div>
            )}
            {auditPartial && !auditFailed && (
              <div className="rounded border border-warning/40 bg-warning/10 p-3 text-xs text-warning-ink">
                <strong>A auditoria foi parcial.</strong> Uma das conferências por IA falhou: algumas questões podem não ter passado pela checagem do gabarito.
              </div>
            )}
            {generated.map((q, i) => {
              const problems = problemsOf(q);
              const blocked = problems.length > 0;
              const editing = editingIndex === i;
              const flaws = q.audit?.flaws ?? [];
              return (
                <Card
                  key={i}
                  className={`p-4 transition-all ${q.selected && !blocked ? "border-primary/40 bg-primary/5" : "opacity-80"}`}
                >
                  <div className="flex items-start gap-3">
                    <Checkbox
                      checked={!!q.selected && !blocked}
                      disabled={blocked}
                      onCheckedChange={() => toggleQuestion(i)}
                      className="mt-1"
                      aria-label={`Selecionar questão ${i + 1}`}
                    />
                    <div className="flex-1 min-w-0 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        {editing ? (
                          <Textarea
                            value={q.question_text}
                            onChange={(e) => updateQuestion(i, { question_text: e.target.value })}
                            rows={5}
                            className="text-sm"
                            aria-label="Enunciado"
                          />
                        ) : (
                          <p className="text-sm font-medium leading-snug whitespace-pre-wrap">{q.question_text}</p>
                        )}
                        <Button
                          size="sm"
                          variant={editing ? "default" : "outline"}
                          className="shrink-0"
                          onClick={() => setEditingIndex(editing ? null : i)}
                        >
                          {editing ? <Check className="h-3.5 w-3.5 mr-1" /> : <Pencil className="h-3.5 w-3.5 mr-1" />}
                          {editing ? "Concluir" : "Editar"}
                        </Button>
                      </div>

                      {blocked && (
                        <div className="rounded border border-destructive/40 bg-destructive/10 p-2 text-xs text-destructive">
                          <strong>Não pode ser salva:</strong> {problems.join(" ")}
                        </div>
                      )}

                      {/* Selos da auditoria */}
                      <div className="flex flex-wrap items-center gap-1.5">
                        {q.audit?.key_check === "agree" && <StatusBadge tone="ok">Gabarito conferido por uma segunda IA</StatusBadge>}
                        {q.audit?.key_check === "disagree" && (
                          <StatusBadge tone="bad">A segunda IA chegou em outra resposta: revise o gabarito</StatusBadge>
                        )}
                        {q.audit?.repaired && <StatusBadge tone="info">Reescrita pela auditoria</StatusBadge>}
                        {!q.audit && auditFailed && <StatusBadge tone="warn">Não auditada</StatusBadge>}
                        {q.audit?.key_check === "na" && (q.type === "multiple_choice" || q.type === "true_false") && (
                          <StatusBadge tone="warn">Gabarito ainda não conferido por uma segunda IA</StatusBadge>
                        )}
                        {q.edited && <StatusBadge tone="neutral">Editada por você depois da auditoria</StatusBadge>}
                      </div>

                      {q.audit?.needs_review && (
                        <div className="rounded border border-warning/40 bg-warning/10 p-2 text-xs text-warning-ink">
                          <strong>Continua com problema depois do conserto.</strong> Leia com atenção (ou edite) antes de salvar.
                        </div>
                      )}

                      {flaws.length > 0 && (
                        <ul className="list-disc space-y-0.5 pl-5 text-xs text-warning-ink">
                          {flaws.map((f, k) => (<li key={k}>{f.note}</li>))}
                        </ul>
                      )}

                      {q.duplicate_of && (
                        <div className="rounded border border-warning/40 bg-warning/10 p-2 text-xs text-warning-ink">
                          <strong>Parecida com uma questão que já existe:</strong> “{q.duplicate_of.text}”
                        </div>
                      )}

                      {/* Múltipla escolha */}
                      {q.type === "multiple_choice" && q.options && (
                        editing ? (
                          <div className="space-y-1.5">
                            <p className="text-[11px] text-muted-foreground">Marque a alternativa correta.</p>
                            {Object.entries(q.options).map(([key, val]) => (
                              <div key={key} className="flex items-center gap-2">
                                <input
                                  type="radio"
                                  name={`correct-${i}`}
                                  checked={q.correct_answer === key}
                                  onChange={() => updateQuestion(i, { correct_answer: key })}
                                  aria-label={`Alternativa ${key.toUpperCase()} é a correta`}
                                />
                                <span className="w-5 font-mono text-xs">{key})</span>
                                <Input
                                  value={val}
                                  onChange={(e) => updateQuestion(i, { options: { ...q.options!, [key]: e.target.value } })}
                                  className="h-8 text-xs"
                                />
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="grid grid-cols-1 gap-1.5 text-xs sm:grid-cols-2">
                            {Object.entries(q.options).map(([key, val]) => (
                              <div
                                key={key}
                                className={`px-2 py-1 rounded border ${
                                  q.correct_answer === key
                                    ? "bg-success/10 border-success/30 font-medium"
                                    : "bg-muted/50"
                                }`}
                              >
                                <span className="font-semibold mr-1">{key})</span> {val}
                              </div>
                            ))}
                          </div>
                        )
                      )}

                      {/* Verdadeiro ou falso */}
                      {q.type === "true_false" && (
                        editing ? (
                          <div className="flex items-center gap-2 text-xs">
                            <span>Resposta:</span>
                            <Select value={q.correct_answer === "false" ? "false" : "true"} onValueChange={(v) => updateQuestion(i, { correct_answer: v })}>
                              <SelectTrigger className="h-8 w-36 text-xs"><SelectValue /></SelectTrigger>
                              <SelectContent>
                                <SelectItem value="true">Verdadeiro</SelectItem>
                                <SelectItem value="false">Falso</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                        ) : (
                          <p className="text-xs text-muted-foreground">
                            Resposta: <span className="font-medium">{q.correct_answer === "true" ? "Verdadeiro" : "Falso"}</span>
                          </p>
                        )
                      )}

                      {/* Dissertativa */}
                      {q.type === "open_ended" && (
                        <div className="space-y-2">
                          {editing ? (
                            <div className="space-y-1">
                              <Label className="text-xs">Resposta esperada</Label>
                              <Textarea
                                value={q.expected_answer || ""}
                                onChange={(e) => updateQuestion(i, { expected_answer: e.target.value })}
                                rows={3}
                                className="text-xs"
                              />
                            </div>
                          ) : (
                            q.expected_answer && (
                              <div className="text-xs text-muted-foreground bg-muted/50 p-2 rounded">
                                <strong>Resposta esperada:</strong> {q.expected_answer}
                              </div>
                            )
                          )}
                          {q.rubric && q.rubric.length > 0 && (
                            <div className="rounded border bg-muted/30 p-2 text-xs">
                              <p className="mb-1 font-medium">Rubrica por critério</p>
                              <ul className="space-y-1">
                                {q.rubric.map((r, k) => (
                                  <li key={k}>
                                    <span className="font-mono text-[11px] text-muted-foreground">{r.weight}%</span>{" "}
                                    <strong>{r.criterion}</strong>
                                    {r.descriptor ? <span className="text-muted-foreground"> — {r.descriptor}</span> : null}
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Associação */}
                      {q.type === "matching" && q.column_a && q.column_b && (
                        editing ? (
                          <div className="grid grid-cols-2 gap-2 text-xs">
                            <div className="space-y-1">
                              <strong>Coluna A:</strong>
                              {q.column_a.map((item, j) => (
                                <Input
                                  key={j}
                                  value={item}
                                  className="h-8 text-xs"
                                  onChange={(e) => updateQuestion(i, { column_a: q.column_a!.map((x, k) => (k === j ? e.target.value : x)) })}
                                />
                              ))}
                            </div>
                            <div className="space-y-1">
                              <strong>Coluna B:</strong>
                              {q.column_b.map((item, j) => (
                                <Input
                                  key={j}
                                  value={item}
                                  className="h-8 text-xs"
                                  onChange={(e) => updateQuestion(i, { column_b: q.column_b!.map((x, k) => (k === j ? e.target.value : x)) })}
                                />
                              ))}
                            </div>
                          </div>
                        ) : (
                          <div className="grid grid-cols-2 gap-2 text-xs">
                            <div>
                              <strong>Coluna A:</strong>
                              {q.column_a.map((item, j) => (
                                <p key={j} className="pl-2">{j + 1}. {item}</p>
                              ))}
                            </div>
                            <div>
                              <strong>Coluna B:</strong>
                              {q.column_b.map((item, j) => (
                                <p key={j} className="pl-2">{String.fromCharCode(97 + j)}) {item}</p>
                              ))}
                            </div>
                          </div>
                        )
                      )}

                      {/* Comentário */}
                      {editing ? (
                        <div className="space-y-1">
                          <Label className="text-xs">Comentário (por que a resposta correta é a correta)</Label>
                          <Textarea
                            value={q.explanation || ""}
                            onChange={(e) => updateQuestion(i, { explanation: e.target.value })}
                            rows={2}
                            className="text-xs"
                          />
                        </div>
                      ) : (
                        q.explanation && <p className="text-xs text-muted-foreground italic">💡 {q.explanation}</p>
                      )}

                      {/* Erro típico de cada distrator (só para o professor) */}
                      {q.distractor_notes && Object.keys(q.distractor_notes).length > 0 && (
                        <details className="rounded border bg-muted/30 px-2 py-1 text-xs">
                          <summary className="cursor-pointer select-none font-medium">Erro típico que cada alternativa errada representa</summary>
                          <ul className="mt-1 space-y-0.5 pb-1">
                            {Object.entries(q.distractor_notes).map(([key, note]) => (
                              <li key={key}><span className="font-mono">{key})</span> {note}</li>
                            ))}
                          </ul>
                        </details>
                      )}

                      <div className="flex items-center gap-2 flex-wrap">
                        <Badge variant={q.difficulty as "easy" | "medium" | "hard"} className="text-[10px]">
                          {difficultyLabels[q.difficulty] || q.difficulty}
                        </Badge>
                        <span className="text-[10px] text-muted-foreground">{typeLabels[q.type]}</span>
                        <span className="text-[10px] text-muted-foreground">· {BLOOM_LABELS[q.bloom_level as Bloom] || q.bloom_level}</span>
                        {q.tags?.map((tag) => (
                          <Badge key={tag} variant="outline" className="text-[10px]">{tag}</Badge>
                        ))}
                      </div>
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        )}

        <DialogFooter className="pt-2">
          {step === "config" ? (
            <>
              <Button variant="outline" onClick={handleClose}>Cancelar</Button>
              <Button onClick={handleGenerate} disabled={loading || (!isPremium && monthlyCount >= FREE_LIMITS.questionsPerMonth)}>
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    {phase === "audit" ? "Auditando e conferindo gabaritos…" : "Gerando questões…"}
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4 mr-2" />
                    Gerar Questões
                  </>
                )}
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" onClick={() => setStep("config")} disabled={saving}>
                Voltar e Regenerar
              </Button>
              <Button onClick={handleSave} disabled={saving || selectedValid.length === 0}>
                {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                Salvar {selectedValid.length} como rascunho
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
