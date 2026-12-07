import { useState, useEffect, useCallback, useRef } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { StatusBadge } from "@/components/ui/status-badge";
import { Separator } from "@/components/ui/separator";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Clock, ChevronLeft, ChevronRight, Send, Loader2, AlertTriangle, FileText, Save } from "lucide-react";
import AccessibilityPanel, { useA11ySettings, getA11yClasses, getA11yStyle, ReadingMask } from "@/components/AccessibilityPanel";
import { toast } from "sonner";
import RichTextRenderer from "@/components/RichTextRenderer";
import ExamProctoring, { type ProctoringConfig } from "@/components/ExamProctoring";
import { ProjetoConsentDialog } from "@/components/vp-room/PesquisaConsent";
import { pesquisaAlunoCred, type ProjetoConsent } from "@/lib/pesquisa-aluno";

const FUNCTION_URL = `https://${import.meta.env.VITE_SUPABASE_PROJECT_ID}.supabase.co/functions/v1/student-exam-access`;

interface Question {
  id: string;
  type: string;
  content_json: Record<string, unknown>;
  position: number;
  points: number;
  section_name: string;
  /** Enunciado-base desta questão, definido pelo servidor (sobrevive ao embaralhamento). */
  stem_id?: string | null;
}

interface Answer {
  question_id: string;
  answer_text: string;
  answer_json: Record<string, unknown>;
}

export default function StudentExam() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const [currentIdx, setCurrentIdx] = useState(0);
  const [timeLeft, setTimeLeft] = useState<number | null>(null);
  const [examTitle, setExamTitle] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [showSubmitDialog, setShowSubmitDialog] = useState(false);
  const [showTimeWarning, setShowTimeWarning] = useState(false);
  const [proctoringConfig, setProctoringConfig] = useState<ProctoringConfig>({});
  const [submissionHash, setSubmissionHash] = useState<string | null>(null);
  const timerRef = useRef<NodeJS.Timeout | null>(null);
  const autoSaveRef = useRef<NodeJS.Timeout | null>(null);
  const autoSubmittedRef = useRef(false);
  // O prazo vem do servidor: o relógio da tela é calculado pela data final, não por contagem de ticks
  const deadlineRef = useRef<number | null>(null);
  const warnedRef = useRef(false);
  const submitRetriesRef = useRef(0);
  const submitRef = useRef<(auto?: boolean) => void>(() => {});
  const [violationCount, setViolationCount] = useState(0);
  const [a11y, setA11y] = useA11ySettings();
  const lastSavedRef = useRef<string>("");

  const studentEmail = sessionStorage.getItem("student_email");

  // Pesquisa: se a turma está em um projeto que inclui provas, o termo é perguntado ANTES de a prova abrir.
  // O relógio da prova só começa quando a prova é carregada, então esta etapa não gasta tempo do aluno.
  // Qualquer falha aqui libera a prova: a pesquisa nunca impede o aluno de fazer a avaliação.
  const [termoChecado, setTermoChecado] = useState(false);
  const [projetosTermo, setProjetosTermo] = useState<ProjetoConsent[]>([]);
  const credProva = sessionId && studentEmail ? { modulo: "prova" as const, pin: "", email: studentEmail, sessionId } : null;
  const verificarTermo = useCallback(async () => {
    if (!credProva) { setTermoChecado(true); return; }
    try {
      const r = await pesquisaAlunoCred(credProva, { action: "pendentes" });
      setProjetosTermo(r?.ok ? (r.projetos as ProjetoConsent[]) : []);
    } catch { setProjetosTermo([]); }
    setTermoChecado(true);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, studentEmail]);
  useEffect(() => { void verificarTermo(); }, [verificarTermo]);
  const termoPendente = projetosTermo.find((p) => p.decisao === "pendente") || null;
  const termoLiberado = termoChecado && !termoPendente;

  const getStatement = (content: Record<string, unknown>): string => {
    return (content.question_text as string) || (content.statement as string) || (content.title as string) || "Questão sem enunciado";
  };

  const getAlternatives = (content: Record<string, unknown>): Array<{ letter: string; text: string }> => {
    if (Array.isArray(content.alternatives)) {
      return (content.alternatives as Array<Record<string, unknown>>).map(a => ({
        letter: String(a.letter),
        text: String(a.text),
      }));
    }
    if (content.options && typeof content.options === "object" && !Array.isArray(content.options)) {
      const opts = content.options as Record<string, string>;
      return Object.entries(opts).map(([letter, text]) => ({ letter, text }));
    }
    return [];
  };

  const submitExam = useCallback(async (auto = false) => {
    if (submitting || autoSubmittedRef.current) return;
    if (auto) autoSubmittedRef.current = true;
    setSubmitting(true);

    try {
      const res = await fetch(FUNCTION_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "submit", sessionId, email: studentEmail, answers }),
      });

      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Erro ao enviar prova.");
        setSubmitting(false);
        // envio automático por tempo: tenta de novo (o servidor só fecha a sessão uma vez)
        if (auto && submitRetriesRef.current < 5) {
          submitRetriesRef.current += 1;
          autoSubmittedRef.current = false;
          setTimeout(() => submitRef.current(true), 4000);
        }
        return;
      }

      toast.success(data.expired || auto ? "Tempo esgotado! Prova enviada automaticamente." : data.alreadySubmitted ? "Esta prova já tinha sido enviada." : "Prova enviada com sucesso!");
      
      // Generate submission hash (digital receipt)
      try {
        const hashPayload = JSON.stringify({ sessionId, answers, ts: new Date().toISOString() });
        const hashBuffer = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(hashPayload));
        const hashArray = Array.from(new Uint8Array(hashBuffer));
        const hashHex = hashArray.map(b => b.toString(16).padStart(2, "0")).join("");
        setSubmissionHash(hashHex);
      } catch {
        // fallback
      }

      navigate(`/student/results/${sessionId}`);
    } catch {
      toast.error("Erro ao enviar prova. Tente novamente.");
      setSubmitting(false);
      if (auto && submitRetriesRef.current < 5) {
        submitRetriesRef.current += 1;
        autoSubmittedRef.current = false;
        setTimeout(() => submitRef.current(true), 4000);
      }
    }
  }, [submitting, sessionId, studentEmail, answers, navigate]);
  submitRef.current = submitExam;

  useEffect(() => {
    if (!termoLiberado) return;
    const loadExam = async () => {
      if (!sessionId || !studentEmail) {
        navigate("/student/auth");
        return;
      }

      try {
        const res = await fetch(FUNCTION_URL, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "load", sessionId, email: studentEmail }),
        });

        const data = await res.json();
        if (!res.ok || data.error) {
          if (data.status === "finished") {
            navigate(`/student/results/${sessionId}`);
            return;
          }
          toast.error(data.error || "Erro ao carregar prova.");
          navigate("/student/auth");
          return;
        }

        setExamTitle(data.examTitle);
        deadlineRef.current = Date.now() + Number(data.timeLeft) * 1000;
        setTimeLeft(data.timeLeft);
        setViolationCount(Number(data.violationCount) || 0);
        setQuestions(data.questions);
        if (data.proctoringConfig) {
          setProctoringConfig(data.proctoringConfig);
        }

        if (data.timeLeft <= 0) {
          submitExam(true);
          return;
        }

        // Restore existing answers
        if (data.existingAnswers?.length) {
          const ansMap: Record<string, Answer> = {};
          for (const a of data.existingAnswers) {
            ansMap[a.question_id] = {
              question_id: a.question_id,
              answer_text: a.answer_text || "",
              answer_json: a.answer_json || {},
            };
          }
          setAnswers(ansMap);
        }

        setLoading(false);
      } catch {
        toast.error("Erro de conexão.");
        navigate("/student/auth");
      }
    };

    loadExam();
  }, [sessionId, studentEmail, navigate, termoLiberado]);

  useEffect(() => {
    if (timeLeft === null || timeLeft <= 0) return;

    timerRef.current = setInterval(() => {
      if (deadlineRef.current == null) return;
      const next = Math.max(0, Math.ceil((deadlineRef.current - Date.now()) / 1000));
      setTimeLeft(next);
      if (next <= 60 && next > 0 && !warnedRef.current) {
        warnedRef.current = true;
        setShowTimeWarning(true);
      }
      if (next <= 0) {
        if (timerRef.current) clearInterval(timerRef.current);
        setShowTimeWarning(false);
        submitRef.current(true);
      }
    }, 1000);

    return () => { if (timerRef.current) clearInterval(timerRef.current); };
  }, [timeLeft !== null]);

  // Auto-save progress every 30 seconds
  useEffect(() => {
    if (!sessionId || !studentEmail) return;

    autoSaveRef.current = setInterval(async () => {
      const answersSnapshot = JSON.stringify(answers);
      if (answersSnapshot === lastSavedRef.current || answersSnapshot === "{}") return;

      try {
        const res = await fetch(FUNCTION_URL, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "save-progress", sessionId, email: studentEmail, answers }),
        });
        const data = await res.json().catch(() => ({}));
        if (data.expired || data.status === "finished") {
          // o servidor já fechou a prova (tempo esgotado ou envio feito em outra aba)
          navigate(`/student/results/${sessionId}`);
          return;
        }
        if (res.ok) {
          lastSavedRef.current = answersSnapshot;
          if (typeof data.timeLeft === "number") deadlineRef.current = Date.now() + data.timeLeft * 1000;
        }
      } catch {
        // Silently fail - will retry on next interval
      }
    }, 30000);

    return () => { if (autoSaveRef.current) clearInterval(autoSaveRef.current); };
  }, [sessionId, studentEmail, answers, navigate]);

  // Save on page unload
  useEffect(() => {
    const handleBeforeUnload = () => {
      if (Object.keys(answers).length > 0 && sessionId && studentEmail) {
        navigator.sendBeacon(
          FUNCTION_URL,
          JSON.stringify({ action: "save-progress", sessionId, email: studentEmail, answers })
        );
      }
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [answers, sessionId, studentEmail]);

  const setAnswer = (questionId: string, text: string, json: Record<string, unknown> = {}) => {
    setAnswers(prev => {
      // A confiança marcada pelo aluno acompanha a resposta: trocar a alternativa não apaga a confiança.
      const confianca = (prev[questionId]?.answer_json as Record<string, unknown> | undefined)?.confidence;
      return {
        ...prev,
        [questionId]: { question_id: questionId, answer_text: text, answer_json: confianca ? { ...json, confidence: confianca } : json },
      };
    });
  };

  // N2 (pesquisa): confiança do aluno na resposta, 1 baixa, 2 média, 3 alta. Só aparece quando o docente liga a opção na prova.
  const setConfianca = (questionId: string, nivel: number) => {
    setAnswers(prev => {
      const atual = prev[questionId] || { question_id: questionId, answer_text: "", answer_json: {} };
      return { ...prev, [questionId]: { ...atual, answer_json: { ...(atual.answer_json || {}), confidence: nivel } } };
    });
  };

  const formatTime = (seconds: number) => {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    if (h > 0) return `${h}:${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
    return `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
  };

  const isCaseStemQuestion = (q: Question) => q.type === "case_stem" || Number(q.points) === 0;

  // Separate case_stem context blocks from answerable questions.
  // Each answerable question is associated with the most recent preceding stem (within same section).
  const answerableQuestions: Question[] = [];
  const stemForQuestion: Record<string, Question | null> = {};
  {
    const stemsById = new Map<string, Question>();
    for (const q of questions) if (isCaseStemQuestion(q)) stemsById.set(q.id, q);
    let lastStem: Question | null = null;
    let lastStemSection: string | null = null;
    for (const q of questions) {
      if (isCaseStemQuestion(q)) {
        lastStem = q;
        lastStemSection = q.section_name;
      } else {
        // o servidor diz qual é o enunciado-base de cada questão; sem essa informação, vale o último da seção
        stemForQuestion[q.id] = q.stem_id !== undefined
          ? (q.stem_id ? stemsById.get(q.stem_id) || null : null)
          : (lastStem && lastStemSection === q.section_name ? lastStem : null);
        answerableQuestions.push(q);
      }
    }
  }
  const currentQ = answerableQuestions[currentIdx];
  const currentStem = currentQ ? stemForQuestion[currentQ.id] : null;

  // Keyboard shortcuts for accessibility
  useEffect(() => {
    if (loading) return;
    const handler = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

      if (e.key === "ArrowLeft") {
        e.preventDefault();
        setCurrentIdx(prev => Math.max(0, prev - 1));
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        setCurrentIdx(prev => Math.min(answerableQuestions.length - 1, prev + 1));
      } else if (e.key === "r" || e.key === "R") {
        if (!("speechSynthesis" in window) || !currentQ) return;
        window.speechSynthesis.cancel();
        let text = getStatement(currentQ.content_json || {});
        const alts = getAlternatives(currentQ.content_json || {});
        if (alts.length) text += ". Alternativas: " + alts.map(a => `${a.letter}: ${a.text}`).join(". ");
        const u = new SpeechSynthesisUtterance(text);
        u.lang = "pt-BR";
        u.rate = 0.9;
        window.speechSynthesis.speak(u);
      } else if (/^[1-5]$/.test(e.key) && currentQ) {
        const alts = getAlternatives(currentQ.content_json || {});
        const idx = parseInt(e.key) - 1;
        if (idx < alts.length) {
          setAnswer(currentQ.id, alts[idx].letter, { selected: alts[idx].letter });
        }
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [loading, answerableQuestions.length, currentQ]);

  if (termoChecado && termoPendente && credProva) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <p className="max-w-sm px-4 text-center text-sm text-muted-foreground">Antes de abrir a prova, uma pergunta sobre uma pesquisa. O tempo da prova só começa depois.</p>
        <ProjetoConsentDialog chamar={(body) => pesquisaAlunoCred(credProva, body)} projeto={termoPendente} onDecided={() => { void verificarTermo(); }} />
      </div>
    );
  }

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="text-center space-y-3">
          <Loader2 className="h-10 w-10 animate-spin text-primary mx-auto" />
          <p className="text-sm text-muted-foreground">Carregando prova...</p>
        </div>
      </div>
    );
  }

  const content = currentQ?.content_json || {};
  const statement = getStatement(content);
  const alternatives = getAlternatives(content);
  const answeredCount = answerableQuestions.filter(q => {
    const a = answers[q.id];
    return a && (a.answer_text || (a.answer_json as Record<string, string>)?.selected);
  }).length;
  const isTimeLow = timeLeft !== null && timeLeft < 300;
  const progressPercent = answerableQuestions.length > 0 ? (answeredCount / answerableQuestions.length) * 100 : 0;

  return (
    <ExamProctoring
      config={proctoringConfig}
      sessionId={sessionId || ""}
      studentName={sessionStorage.getItem("student_name") || ""}
      studentEmail={studentEmail || ""}
      initialViolationCount={violationCount}
    >
    <div className={`min-h-screen bg-sunken flex flex-col ${getA11yClasses(a11y)}`} style={getA11yStyle(a11y)}>
      {/* Top bar */}
      <header className="bg-card border-b sticky top-0 z-20">
        <div className="max-w-5xl mx-auto px-4 sm:px-6">
          <div className="flex items-center justify-between h-16">
            <div className="min-w-0">
              <h1 className="font-heading text-lg font-medium leading-tight truncate">{examTitle}</h1>
              <p className="label-mono mt-1.5">
                Questão {currentIdx + 1} de {answerableQuestions.length}
              </p>
            </div>

            <div className="flex items-center gap-3">
              {timeLeft !== null && (
                <div
                  role="timer"
                  aria-live="polite"
                  aria-label={`Tempo restante: ${formatTime(timeLeft)}`}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-mono text-sm font-medium ${
                    isTimeLow
                      ? "bg-destructive/10 text-destructive animate-pulse border border-destructive/20"
                      : "bg-sunken text-foreground"
                  }`}>
                  {isTimeLow ? <AlertTriangle className="h-4 w-4" /> : <Clock className="h-4 w-4" />}
                  {formatTime(timeLeft)}
                </div>
              )}
              <Button
                size="sm"
                onClick={() => setShowSubmitDialog(true)}
                disabled={submitting}
                className="gap-1.5"
              >
                <Send className="h-3.5 w-3.5" />
                Entregar
              </Button>
            </div>
          </div>
        </div>

        {/* Progress bar */}
        <div className="h-1 bg-muted">
          <div
            className="h-full bg-primary transition-all duration-300 ease-out"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      </header>

      {/* Main content */}
      <main className="flex-1 max-w-5xl mx-auto w-full px-4 sm:px-6 py-6">
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_220px] gap-6">
          {/* Question card */}
          <div className="space-y-4">
            {currentStem && (
              <div className="rounded-xl border border-highlight/40 border-l-4 border-l-highlight bg-highlight/10 overflow-hidden">
                <div className="px-6 py-3 border-b border-highlight/30 flex items-center gap-2">
                  <FileText className="h-4 w-4 text-warning-ink" />
                  <span className="label-mono text-warning-ink">Enunciado base</span>
                </div>
                <div className="px-6 py-4">
                  <div className="leading-relaxed text-foreground" style={{ fontSize: 'inherit' }}>
                    <RichTextRenderer text={getStatement(currentStem.content_json || {})} />
                  </div>
                  {(() => {
                    const imgs = (currentStem.content_json as Record<string, unknown>)?.images as string[] | undefined;
                    return imgs && imgs.length > 0 ? (
                      <div className="mt-3 flex gap-3 flex-wrap">
                        {imgs.map((url, i) => (
                          <img key={i} src={url} alt={`Imagem ${i + 1}`} className="max-h-60 w-auto rounded-lg border object-contain" />
                        ))}
                      </div>
                    ) : null;
                  })()}
                </div>
              </div>
            )}
            {currentQ && (
              <div className="bg-card rounded-xl border overflow-hidden">
                <div className="px-6 py-4 bg-sunken border-b flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <span className="font-heading text-2xl font-medium tabular-nums leading-none">
                      {currentIdx + 1}
                    </span>
                    {currentQ.section_name && <StatusBadge tone="neutral">{currentQ.section_name}</StatusBadge>}
                  </div>
                  <span className="label-mono">
                    {currentQ.points} {currentQ.points === 1 ? "ponto" : "pontos"}
                  </span>
                </div>

                <div className="px-6 py-5">
                  <div className="leading-relaxed text-foreground" style={{ fontSize: 'inherit' }}>
                    <RichTextRenderer text={statement} />
                  </div>
                  {/* Show attached images */}
                  {(() => {
                    const imgs = (content.images as string[]) || [];
                    return imgs.length > 0 ? (
                      <div className="mt-4 flex gap-3 flex-wrap">
                        {imgs.map((url, i) => (
                          <img key={i} src={url} alt={`Imagem ${i + 1}`} className="max-h-60 w-auto rounded-lg border object-contain" />
                        ))}
                      </div>
                    ) : null;
                  })()}
                </div>

                <Separator />

                <div className="px-6 py-5">
                  {currentQ.type === "multiple_choice" && alternatives.length > 0 && (
                    <RadioGroup
                      value={(answers[currentQ.id]?.answer_json as Record<string, string>)?.selected || ""}
                      onValueChange={(val) => setAnswer(currentQ.id, val, { selected: val })}
                      className="space-y-2"
                    >
                      {alternatives.map((alt, i) => {
                        const isSelected = (answers[currentQ.id]?.answer_json as Record<string, string>)?.selected === alt.letter;
                        return (
                          <label
                            key={i}
                            htmlFor={`alt-${currentQ.id}-${i}`}
                            className={`flex items-start gap-3 p-3.5 rounded-lg border cursor-pointer transition-colors focus-within:ring-2 focus-within:ring-ring ${
                              isSelected
                                ? "border-primary bg-brand-soft"
                                : "border-border bg-card hover:bg-sunken"
                            }`}
                          >
                            <RadioGroupItem value={alt.letter} id={`alt-${currentQ.id}-${i}`} className="sr-only" />
                            <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full border font-mono text-xs font-medium ${isSelected ? "border-primary bg-primary text-primary-foreground" : "bg-sunken text-muted-foreground"}`}>
                              {alt.letter.toUpperCase()}
                            </span>
                            <span className="leading-relaxed pt-0.5" style={{ fontSize: 'inherit' }}>
                              <RichTextRenderer text={alt.text} />
                            </span>
                          </label>
                        );
                      })}
                    </RadioGroup>
                  )}

                  {currentQ.type === "true_false" && (
                    <RadioGroup
                      value={(answers[currentQ.id]?.answer_json as Record<string, string>)?.selected || ""}
                      onValueChange={(val) => setAnswer(currentQ.id, val, { selected: val })}
                      className="grid grid-cols-1 gap-2 sm:grid-cols-2"
                    >
                      {[
                        { value: "true", label: "Verdadeiro" },
                        { value: "false", label: "Falso" },
                      ].map((opt) => {
                        const isSelected = (answers[currentQ.id]?.answer_json as Record<string, string>)?.selected === opt.value;
                        return (
                          <label
                            key={opt.value}
                            htmlFor={`tf-${currentQ.id}-${opt.value}`}
                            className={`flex items-center justify-center gap-3 p-4 rounded-lg border cursor-pointer transition-colors focus-within:ring-2 focus-within:ring-ring ${
                              isSelected
                                ? "border-primary bg-brand-soft"
                                : "border-border bg-card hover:bg-sunken"
                            }`}
                          >
                            <RadioGroupItem value={opt.value} id={`tf-${currentQ.id}-${opt.value}`} className="sr-only" />
                            <span className={`font-medium ${isSelected ? "text-brand-text" : ""}`} style={{ fontSize: 'inherit' }}>{opt.label}</span>
                          </label>
                        );
                      })}
                    </RadioGroup>
                  )}

                  {currentQ.type === "matching" && (() => {
                    const colA = (content.column_a as string[]) || [];
                    const colB = (content.column_b as string[]) || [];
                    const currentMatches = (answers[currentQ.id]?.answer_json as Record<string, string>)?.matches || {};
                    return (
                      <div className="space-y-3">
                        <p className="text-xs text-muted-foreground mb-2">Associe cada item da Coluna A com o item correspondente da Coluna B:</p>
                        {colA.map((itemA, i) => (
                          <div key={i} className="flex flex-col sm:flex-row sm:items-start gap-2 p-3 rounded-lg bg-sunken border">
                            <div className="flex-1 text-sm font-medium min-w-0">
                              <span className="font-mono text-primary mr-1.5">{i + 1}.</span>
                              {itemA}
                            </div>
                            <Select
                              value={currentMatches[String(i)] || ""}
                              onValueChange={(val) => {
                                const newMatches = { ...currentMatches, [String(i)]: val };
                                const matchText = colA.map((_, idx) => `${idx + 1}-${newMatches[String(idx)] || "?"}`).join(", ");
                                setAnswer(currentQ.id, matchText, { matches: newMatches, selected: "matched" });
                              }}
                            >
                              <SelectTrigger className="sm:w-[280px] w-full bg-background">
                                <SelectValue placeholder="Selecione..." />
                              </SelectTrigger>
                              <SelectContent>
                                {colB.map((itemB, j) => (
                                  <SelectItem key={j} value={String(j)}>
                                    <span className="font-mono mr-1">{String.fromCharCode(65 + j)})</span> {itemB.length > 80 ? itemB.slice(0, 80) + "..." : itemB}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                        ))}
                        {colB.length > 0 && (
                          <div className="mt-4 p-3 rounded-lg border">
                            <p className="label-mono mb-2">Coluna B · opções</p>
                            <div className="space-y-1.5">
                              {colB.map((itemB, j) => (
                                <p key={j} className="text-xs text-muted-foreground">
                                  <span className="font-mono text-foreground">{String.fromCharCode(65 + j)})</span> {itemB}
                                </p>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {currentQ.type === "open_ended" && (
                    <Textarea
                      placeholder="Digite sua resposta aqui..."
                      value={answers[currentQ.id]?.answer_text || ""}
                      onChange={(e) => setAnswer(currentQ.id, e.target.value)}
                      rows={6}
                      className="resize-none"
                    />
                  )}
                </div>
                {proctoringConfig.askConfidence && (currentQ.type === "multiple_choice" || currentQ.type === "true_false") && (
                  <div className="border-t px-6 py-4">
                    <p className="mb-2 text-sm text-muted-foreground">Quão confiante você está nesta resposta?</p>
                    <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Confiança na resposta">
                      {[[1, "Pouca"], [2, "Média"], [3, "Muita"]].map(([nivel, rotulo]) => {
                        const marcado = (answers[currentQ.id]?.answer_json as Record<string, unknown> | undefined)?.confidence === nivel;
                        return (
                          <Button key={nivel as number} type="button" size="sm" variant={marcado ? "default" : "outline"} role="radio" aria-checked={marcado}
                            onClick={() => setConfianca(currentQ.id, nivel as number)}>{rotulo}</Button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Navigation */}
            <div className="flex items-center justify-between">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setCurrentIdx(Math.max(0, currentIdx - 1))}
                disabled={currentIdx === 0}
                className="gap-1"
              >
                <ChevronLeft className="h-4 w-4" />
                Anterior
              </Button>
              <span className="text-xs text-muted-foreground">
                <span className="font-mono text-foreground">{answeredCount}/{answerableQuestions.length}</span> respondidas
              </span>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setCurrentIdx(Math.min(answerableQuestions.length - 1, currentIdx + 1))}
                disabled={currentIdx === answerableQuestions.length - 1}
                className="gap-1"
              >
                Próxima
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </div>

          {/* Question navigator sidebar */}
          <div className="hidden lg:block">
            <div className="bg-card rounded-xl border p-4 sticky top-24">
              <p className="label-mono mb-3">Navegação</p>
              <div className="grid grid-cols-5 gap-1.5">
                {answerableQuestions.map((q, i) => {
                  const answered = !!(answers[q.id]?.answer_text || (answers[q.id]?.answer_json as Record<string, string>)?.selected);
                  return (
                    <button
                      key={q.id}
                      onClick={() => setCurrentIdx(i)}
                      aria-label={`Questão ${i + 1}${answered ? " respondida" : " em branco"}`}
                      aria-current={i === currentIdx ? "true" : undefined}
                      className={`h-8 w-8 rounded-md font-mono text-xs font-medium transition-colors ${
                        i === currentIdx
                          ? "bg-primary text-primary-foreground"
                          : answered
                          ? "bg-brand-soft text-brand-text border border-primary/30"
                          : "bg-sunken text-muted-foreground hover:bg-muted"
                      }`}
                    >
                      {i + 1}
                    </button>
                  );
                })}
              </div>
              <div className="mt-4 space-y-1.5 border-t pt-3 text-[11px] text-muted-foreground">
                <div className="flex items-center gap-2"><span className="h-3 w-3 rounded-sm bg-primary" />Atual</div>
                <div className="flex items-center gap-2"><span className="h-3 w-3 rounded-sm border border-primary/30 bg-brand-soft" />Respondida</div>
                <div className="flex items-center gap-2"><span className="h-3 w-3 rounded-sm bg-sunken border" />Em branco</div>
              </div>
            </div>
          </div>
        </div>
      </main>

      {/* Submit dialog */}
      <AlertDialog open={showSubmitDialog} onOpenChange={setShowSubmitDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Entregar prova?</AlertDialogTitle>
            <AlertDialogDescription>
              Você respondeu {answeredCount} de {answerableQuestions.length} questões.
              {answeredCount < answerableQuestions.length && " Algumas questões não foram respondidas."}
              {" "}Esta ação não pode ser desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Continuar respondendo</AlertDialogCancel>
            <AlertDialogAction onClick={() => submitExam(false)} disabled={submitting}>
              {submitting ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Send className="h-4 w-4 mr-2" />}
              Entregar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Accessibility */}
      <AccessibilityPanel
        settings={a11y}
        onChange={setA11y}
        currentQuestionText={statement}
        currentAlternatives={alternatives}
      />
      {a11y.readingMask && <ReadingMask />}

      {/* Time expiring warning overlay */}
      {showTimeWarning && timeLeft !== null && timeLeft <= 60 && timeLeft > 0 && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center">
          <div className="bg-card border-2 border-destructive rounded-2xl p-8 max-w-md mx-4 text-center shadow-2xl animate-in fade-in zoom-in-95">
            <AlertTriangle className="h-16 w-16 text-destructive mx-auto mb-4 animate-pulse" />
            <h2 className="font-heading text-2xl font-medium text-foreground mb-2">Tempo quase esgotado!</h2>
            <p className="text-muted-foreground mb-4">
              Sua prova será enviada automaticamente em
            </p>
            <div className="text-5xl font-mono font-medium text-destructive mb-4">
              {timeLeft}s
            </div>
            <p className="text-sm text-muted-foreground mb-6">
              Suas respostas serão salvas e enviadas para correção.
            </p>
            <Button onClick={() => { setShowTimeWarning(false); submitExam(false); }} className="w-full gap-2">
              <Send className="h-4 w-4" />
              Entregar agora
            </Button>
          </div>
        </div>
      )}
    </div>
    </ExamProctoring>
  );
}
