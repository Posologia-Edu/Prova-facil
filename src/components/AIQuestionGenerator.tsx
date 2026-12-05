import { useState } from "react";
import { useLanguage } from "@/i18n/LanguageContext";
import { Sparkles, Loader2, Crown } from "lucide-react";
import { useSubscription, FREE_LIMITS } from "@/hooks/use-subscription";
import { useMonthlyQuestionCount } from "@/hooks/use-monthly-usage";
import { UsageLimitGate } from "@/components/PremiumGate";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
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

export interface GeneratedQuestion {
  /** Id da questão já gravada no banco (preenchido ao salvar, para quem recebe onSaveQuestions não gravar de novo). */
  id?: string;
  /** Problemas encontrados na validação (D8); questão com problema não pode ser salva. */
  issues?: string[];
  question_text: string;
  type: string;
  difficulty: string;
  bloom_level: string;
  tags: string[];
  options?: { a: string; b: string; c: string; d: string };
  correct_answer?: string;
  explanation?: string;
  expected_answer?: string;
  grading_criteria?: string;
  column_a?: string[];
  column_b?: string[];
  correct_matches?: Record<string, number>;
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

// A IA devolve o nível de Bloom em inglês capitalizado; o formulário manual grava em minúsculas. Fica tudo igual.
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

/** Conteúdo exatamente como vai para o banco (a validação confere este mesmo objeto). */
function buildContent(q: GeneratedQuestion) {
  return {
    question_text: q.question_text,
    // V/F: mesmas alternativas fixas do formulário manual, para a tela do banco mostrar o gabarito
    options: q.type === "true_false" ? { a: "Verdadeiro", b: "Falso" } : q.options,
    correct_answer: q.correct_answer,
    explanation: q.explanation,
    expected_answer: q.expected_answer,
    grading_criteria: q.grading_criteria,
    column_a: q.column_a,
    column_b: q.column_b,
    correct_matches: q.correct_matches,
  };
}

/** Mensagens de erro de validação (as de aviso não bloqueiam). */
function problemsOf(q: GeneratedQuestion): string[] {
  return validateQuestion(q.type, buildContent(q)).filter((i) => i.severity === "error").map((i) => i.message);
}

export function AIQuestionGenerator({ open, onOpenChange, onSaveQuestions }: AIQuestionGeneratorProps) {
  const { toast } = useToast();
  const { language } = useLanguage();
  const { isPremium } = useSubscription();
  const { count: monthlyCount, refresh: refreshCount } = useMonthlyQuestionCount();
  const [step, setStep] = useState<"config" | "review">("config");
  const [loading, setLoading] = useState(false);
  const [topic, setTopic] = useState("");
  const [context, setContext] = useState("");
  const [difficulty, setDifficulty] = useState("medium");
  const [questionType, setQuestionType] = useState("multiple_choice");
  const [count, setCount] = useState([3]);
  const [generated, setGenerated] = useState<GeneratedQuestion[]>([]);

  // Remaining quota for free users
  const remaining = isPremium ? Infinity : Math.max(0, FREE_LIMITS.questionsPerMonth - monthlyCount);
  const maxSlider = isPremium ? 10 : Math.min(10, remaining);

  // Clamp count to maxSlider when quota changes
  const effectiveCount = Math.min(count[0], maxSlider || 1);

  const handleGenerate = async () => {
    if (!topic.trim()) {
      toast({ title: "Informe um tópico", description: "O campo de tópico é obrigatório.", variant: "destructive" });
      return;
    }

    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("generate-questions", {
        body: { topic, context, difficulty, questionType, count: effectiveCount, language },
      });

      if (error) throw error;

      if (data?.error) {
        toast({ title: "Erro ao gerar", description: data.error, variant: "destructive" });
        return;
      }

      // Cada questão passa pela validação antes de aparecer na revisão; a inválida fica desmarcada e bloqueada
      const questions: GeneratedQuestion[] = (data.questions || []).map((raw: any) => {
        const q = normalizeMatches({
          ...raw,
          type: questionType,
          difficulty,
          bloom_level: normalizeBloom(raw.bloom_level),
        });
        const issues = problemsOf(q);
        return { ...q, issues, selected: issues.length === 0 };
      });

      setGenerated(questions);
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
    }
  };

  const toggleQuestion = (index: number) => {
    setGenerated((prev) =>
      prev.map((q, i) => (i === index && !(q.issues && q.issues.length > 0) ? { ...q, selected: !q.selected } : q))
    );
  };

  const handleSave = async () => {
    const selected = generated.filter((q) => q.selected);
    if (selected.length === 0) {
      toast({ title: "Nenhuma questão selecionada", variant: "destructive" });
      return;
    }
    // Segunda conferência na hora de salvar: nada inválido chega ao banco
    const invalid = selected.filter((q) => hasErrors(validateQuestion(q.type, buildContent(q))));
    if (invalid.length > 0) {
      toast({ title: "Há questão com problema", description: "Desmarque as questões com aviso em vermelho para salvar.", variant: "destructive" });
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

    try {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) {
        toast({ title: "Faça login primeiro.", variant: "destructive" });
        return;
      }

      // Save each question to question_bank
      const inserts = selected.map((q) => ({
        user_id: userData.user!.id,
        type: q.type,
        difficulty: q.difficulty,
        bloom_level: normalizeBloom(q.bloom_level),
        tags: q.tags || [],
        content_json: buildContent(q),
      }));

      const { data: inserted, error } = await supabase.from("question_bank").insert(inserts).select("id");
      if (error) throw error;

      // devolve o id de cada questão gravada, na mesma ordem
      const saved = selected.map((q, i) => ({ ...q, id: inserted?.[i]?.id }));
      onSaveQuestions(saved);
      refreshCount();
      handleClose();
      toast({ title: `${selected.length} questão(ões) salva(s)`, description: "Adicionadas ao banco de questões." });
    } catch (e: any) {
      console.error(e);
      toast({ title: "Erro ao salvar", description: e.message || "Tente novamente.", variant: "destructive" });
    }
  };

  const handleClose = () => {
    setStep("config");
    setGenerated([]);
    setTopic("");
    setContext("");
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-hidden flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-secondary" />
            {step === "config" ? "Gerador de Questões com IA" : "Revisar Questões Geradas"}
          </DialogTitle>
          <DialogDescription>
            {step === "config"
              ? "Configure os parâmetros e a IA gerará questões de alta qualidade."
              : `${generated.length} questões geradas${generated.some((q) => q.issues && q.issues.length > 0) ? ` (${generated.filter((q) => q.issues && q.issues.length > 0).length} com problema, bloqueadas)` : ""}. Revise, selecione e salve.`}
          </DialogDescription>
        </DialogHeader>

        {step === "config" && (
          <div className="space-y-5 py-2">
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
            <div className="space-y-2">
              <Label>Quantidade de questões: {count[0]}{!isPremium && ` (restam ${remaining} este mês)`}</Label>
              <Slider value={count} onValueChange={setCount} min={1} max={maxSlider} step={1} disabled={maxSlider === 0} />
            </div>
          </div>
        )}

        {step === "review" && (
          <div className="flex-1 overflow-auto space-y-3 py-2 pr-1">
            {generated.map((q, i) => (
              <Card
                key={i}
                className={`p-4 transition-all ${q.selected ? "border-primary/40 bg-primary/5" : "opacity-60"}`}
              >
                <div className="flex items-start gap-3">
                  <Checkbox
                    checked={q.selected}
                    disabled={!!(q.issues && q.issues.length > 0)}
                    onCheckedChange={() => toggleQuestion(i)}
                    className="mt-1"
                  />
                  <div className="flex-1 min-w-0 space-y-2">
                    <p className="text-sm font-medium leading-snug">{q.question_text}</p>
                    {q.issues && q.issues.length > 0 && (
                      <div className="rounded border border-destructive/40 bg-destructive/10 p-2 text-xs text-destructive">
                        <strong>Não pode ser salva:</strong> {q.issues.join(" ")}
                      </div>
                    )}

                    {q.type === "multiple_choice" && q.options && (
                      <div className="grid grid-cols-2 gap-1.5 text-xs">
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
                    )}

                    {q.type === "true_false" && (
                      <p className="text-xs text-muted-foreground">
                        Resposta: <span className="font-medium">{q.correct_answer === "true" ? "Verdadeiro" : "Falso"}</span>
                      </p>
                    )}

                    {q.type === "open_ended" && q.expected_answer && (
                      <div className="text-xs text-muted-foreground bg-muted/50 p-2 rounded">
                        <strong>Resposta esperada:</strong> {q.expected_answer}
                      </div>
                    )}

                    {q.type === "matching" && q.column_a && q.column_b && (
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
                    )}

                    {q.explanation && (
                      <p className="text-xs text-muted-foreground italic">💡 {q.explanation}</p>
                    )}

                    <div className="flex items-center gap-2 flex-wrap">
                      <Badge variant={q.difficulty as "easy" | "medium" | "hard"} className="text-[10px]">
                        {q.difficulty}
                      </Badge>
                      <span className="text-[10px] text-muted-foreground">{typeLabels[q.type]}</span>
                      <span className="text-[10px] text-muted-foreground">· {q.bloom_level}</span>
                      {q.tags?.map((tag) => (
                        <Badge key={tag} variant="outline" className="text-[10px]">{tag}</Badge>
                      ))}
                    </div>
                  </div>
                </div>
              </Card>
            ))}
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
                    Gerando...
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
              <Button variant="outline" onClick={() => setStep("config")}>
                Voltar e Regenerar
              </Button>
              <Button onClick={handleSave}>
                Salvar {generated.filter((q) => q.selected).length} Selecionada(s)
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
