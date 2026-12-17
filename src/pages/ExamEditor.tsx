import { useState, useEffect, useMemo } from "react";
import { useParams, useNavigate } from "react-router-dom";
import {
  Plus,
  ChevronDown,
  ChevronUp,
  Trash2,
  MoreVertical,
  Eye,
  Copy,
  Save,
  CheckCircle2,
  HelpCircle,
  AlignLeft,
  ArrowLeftRight,
  Search,
  ListPlus,
  Sparkles,
  Loader2,
  Share2,
  Clock,
  Users,
  Bot,
  MessageSquare,
  BarChart3,
  AlertTriangle,
  TrendingUp,
  Shield,
  MessageSquareQuote,
  ArrowLeft,
  Lock,
  Ban,
  Scale,
} from "lucide-react";
import ModuleHelpGuide from "@/components/ModuleHelpGuide";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsContent, TabsListLine, TabsTriggerLine } from "@/components/ui/tabs";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell,
} from "recharts";
import { supabase } from "@/integrations/supabase/client";
import RichTextRenderer from "@/components/RichTextRenderer";
import { AIQuestionGenerator, type GeneratedQuestion } from "@/components/AIQuestionGenerator";
import ExamAnswerReviewDialog, { getAnswerStatement } from "@/components/ExamAnswerReviewDialog";
import { PageHeader } from "@/components/ui/page-header";
import { StatusBadge } from "@/components/ui/status-badge";
import { useLanguage } from "@/i18n/LanguageContext";
import type { Json } from "@/integrations/supabase/types";
import { computeExamStatus, examStatusConfig } from "@/lib/exam-status";
import { checkExamForPublish, splitPoints, validateQuestion, mcAlternatives, hasErrors, type QuestionIssue } from "@/lib/question-validation";
import { fetchAllRows, chunk } from "@/lib/paginate";
import ExamBlueprintCard from "@/components/ExamBlueprintCard";
import { analyzeItems, difficultyLabel, formatIndex, MIN_SAMPLE_DISCRIMINATION } from "@/lib/item-analysis";
import { parseTeacherScore, saveTeacherReview, recalcSessionTotalDb } from "@/lib/exam-review";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";

const REGRADE_URL = `https://${import.meta.env.VITE_SUPABASE_PROJECT_ID}.supabase.co/functions/v1/exam-regrade`;

// Types
interface BankQuestion {
  id: string;
  type: string;
  title: string;
  difficulty: string;
  tags: string[];
  content_json: any;
  /** "draft" = questão gerada por IA ainda não aprovada; prova com rascunho não é publicada. */
  reviewStatus?: string;
}

interface ExamQuestion {
  id: string;
  questionId: string;
  title: string;
  type: string;
  points: number;
  section?: string | null;
  content_json?: any;
  reviewStatus?: string;
}

interface ClassStudent {
  id: string;
  student_name: string;
  student_email: string | null;
  student_registration: string | null;
}

interface SessionRow {
  id: string;
  student_email: string | null;
  student_name: string | null;
  status: string;
  total_score: number | null;
  max_score: number | null;
  started_at: string;
  finished_at: string | null;
  publication_id: string;
}

interface AnswerRow {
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

const typeIcons: Record<string, React.ReactNode> = {
  multiple_choice: <CheckCircle2 className="h-3.5 w-3.5" />,
  true_false: <HelpCircle className="h-3.5 w-3.5" />,
  open_ended: <AlignLeft className="h-3.5 w-3.5" />,
  matching: <ArrowLeftRight className="h-3.5 w-3.5" />,
};

const typeLabels: Record<string, string> = {
  multiple_choice: "Múltipla Escolha",
  true_false: "Verdadeiro ou Falso",
  open_ended: "Dissertativa",
  matching: "Associação de Colunas",
};

const createQuestionTypes = [
  { value: "multiple_choice", label: "Múltipla Escolha" },
  { value: "true_false", label: "Verdadeiro ou Falso" },
  { value: "open_ended", label: "Dissertativa" },
  { value: "matching", label: "Associação de Colunas" },
];

const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join("") || "?";

const sessionStatus = (status: string): { label: string; tone: "ok" | "warn" | "bad" | "info" | "brand" | "neutral" } => {
  switch (status) {
    case "in_progress": return { label: "Fazendo", tone: "info" };
    case "submitted": return { label: "Enviada", tone: "brand" };
    case "finished": return { label: "Finalizada", tone: "ok" };
    case "blocked": return { label: "Bloqueada", tone: "bad" };
    default: return { label: "Corrigida", tone: "ok" };
  }
};

function SettingRow({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div>
        <div className="text-sm font-medium">{title}</div>
        {hint && <div className="text-xs text-muted-foreground">{hint}</div>}
      </div>
      {children}
    </div>
  );
}

export default function ExamEditorPage() {
  const { examId } = useParams();
  const navigate = useNavigate();
  const { language } = useLanguage();

  // Exam state
  const [examTitle, setExamTitle] = useState("Nova Prova");
  const [examStatus, setExamStatus] = useState<string>("draft");
  const [questions, setQuestions] = useState<ExamQuestion[]>([]);
  const [activeTab, setActiveTab] = useState("questions");
  const [feedbackMode, setFeedbackMode] = useState(false);
  const [shownKeys, setShownKeys] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  // Total da prova (D7) e trava depois que alunos abriram a prova (D6)
  const [totalTarget, setTotalTarget] = useState("10");
  const [headerExtra, setHeaderExtra] = useState<Record<string, any>>({});
  const [lockedBy, setLockedBy] = useState(0);
  const locked = lockedBy > 0;
  const [overrides, setOverrides] = useState<Record<string, { mode: string; correct_letters: string[] | null; note: string | null }>>({});
  const [adjustQ, setAdjustQ] = useState<ExamQuestion | null>(null);
  const [adjustMode, setAdjustMode] = useState<"annul" | "set_correct">("set_correct");
  const [adjustLetters, setAdjustLetters] = useState<string[]>([]);
  const [adjustNote, setAdjustNote] = useState("");
  const [adjusting, setAdjusting] = useState(false);
  const [deletePubOpen, setDeletePubOpen] = useState(false);

  // Config state
  const [institution, setInstitution] = useState("");
  const [professor, setProfessor] = useState("");
  const [showPreInstructions, setShowPreInstructions] = useState(false);
  const [preInstructions, setPreInstructions] = useState("");
  const [showDuringInstructions, setShowDuringInstructions] = useState(false);
  const [duringInstructions, setDuringInstructions] = useState("");

  // Proctoring config
  const [proctoringFullscreen, setProctoringFullscreen] = useState(false);
  const [proctoringBlockCopy, setProctoringBlockCopy] = useState(false);
  const [proctoringShuffleQ, setProctoringShuffleQ] = useState(false);
  const [proctoringShuffleAlt, setProctoringShuffleAlt] = useState(false);
  const [askConfidence, setAskConfidence] = useState(false);
  const [proctoringPhoto, setProctoringPhoto] = useState(false);
  const [proctoringPeriodicPhotos, setProctoringPeriodicPhotos] = useState(false);
  const [proctoringPhotoInterval, setProctoringPhotoInterval] = useState("5");
  const [proctoringRetentionDays, setProctoringRetentionDays] = useState("30");
  const [proctoringWatermark, setProctoringWatermark] = useState(false);
  const [proctoringMaxViolations, setProctoringMaxViolations] = useState("3");
  const [classId, setClassId] = useState<string | null>(null);
  const [classes, setClasses] = useState<{ id: string; name: string }[]>([]);

  // Application state
  const [startAt, setStartAt] = useState("");
  const [endAt, setEndAt] = useState("");
  const [duration, setDuration] = useState("60");
  const [classStudents, setClassStudents] = useState<ClassStudent[]>([]);
  const [publishing, setPublishing] = useState(false);
  const [publication, setPublication] = useState<{ id: string; access_code: string; is_active: boolean } | null>(null);

  // Grading state
  const [gradingSearch, setGradingSearch] = useState("");
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [selectedSession, setSelectedSession] = useState<string | null>(null);
  const [selectedAnswers, setSelectedAnswers] = useState<AnswerRow[]>([]);
  const [loadingAnswers, setLoadingAnswers] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reviewAnswer, setReviewAnswer] = useState<AnswerRow | null>(null);
  const [teacherScore, setTeacherScore] = useState("");
  const [reviewTab, setReviewTab] = useState("tutor");

  const [teacherFeedback, setTeacherFeedback] = useState("");

  // Stats
  const [statsAnswers, setStatsAnswers] = useState<AnswerRow[]>([]);

  // Bank questions from DB
  const [bankQuestions, setBankQuestions] = useState<BankQuestion[]>([]);

  // Question picker dialog
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerMode, setPickerMode] = useState<"single" | "combo">("single");
  const [selectedBankIds, setSelectedBankIds] = useState<Set<string>>(new Set());
  const [pickerSearch, setPickerSearch] = useState("");
  const [pickerTypeFilter, setPickerTypeFilter] = useState("all");
  const [pickerDiffFilter, setPickerDiffFilter] = useState("all");

  // Create question dialog
  const [createOpen, setCreateOpen] = useState(false);
  const [createType, setCreateType] = useState("multiple_choice");
  const [createTitle, setCreateTitle] = useState("");
  const [createDifficulty, setCreateDifficulty] = useState("medium");
  const [createTags, setCreateTags] = useState("");
  const [createBloom, setCreateBloom] = useState("understanding");
  const [createOptions, setCreateOptions] = useState<string[]>(["", "", "", ""]);
  const [createCorrectIdx, setCreateCorrectIdx] = useState<number | null>(null);
  const [createTF, setCreateTF] = useState("true");
  const [createExpected, setCreateExpected] = useState("");
  const [createPairs, setCreatePairs] = useState<{ left: string; right: string }[]>([{ left: "", right: "" }, { left: "", right: "" }]);

  // AI generator
  const [aiOpen, setAiOpen] = useState(false);

  // Menus
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [createMenuOpen, setCreateMenuOpen] = useState(false);

  const usedIds = useMemo(() => new Set(questions.map((q) => q.questionId)), [questions]);
  const totalPoints = questions.reduce((s, q) => s + q.points, 0);
  const formatPoints = (n: number) => n.toFixed(2).replace(".", ",");
  const hasSections = questions.some((q) => q.section);
  const targetNumber = (() => {
    const n = Number(String(totalTarget).replace(",", "."));
    return Number.isFinite(n) && n > 0 ? n : null;
  })();
  // Conferência ao vivo: o que impede publicar (questão sem gabarito, pontos que não somam o total...)
  const examCheck = useMemo(
    () => checkExamForPublish(questions.map((q) => ({ title: q.title, type: q.type, points: q.points, content_json: q.content_json, reviewStatus: q.reviewStatus })), targetNumber),
    [questions, targetNumber]
  );
  const issuesByNumber = useMemo(() => {
    const m = new Map<number, QuestionIssue[]>();
    examCheck.perQuestion.forEach((pq) => m.set(pq.number, pq.issues));
    return m;
  }, [examCheck]);

  // Agrupa por seção, na ordem em que aparecem; questões sem seção ficam num grupo sem nome
  const questionGroups = useMemo(() => {
    const map = new Map<string, ExamQuestion[]>();
    questions.forEach((q) => {
      const key = q.section || "";
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(q);
    });
    return Array.from(map, ([name, items]) => ({ name, items }));
  }, [questions]);

  const toggleShownKey = (id: string) =>
    setShownKeys((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const getAnswerKey = (q: ExamQuestion) => {
    const cj: any = q.content_json || {};
    const parts: { label: string; value: string }[] = [];

    if (q.type === "multiple_choice" && cj.correct_answer) {
      const opts = cj.options;
      let text = "";
      if (opts && typeof opts === "object" && !Array.isArray(opts)) {
        text = (opts as Record<string, string>)[cj.correct_answer] || "";
      } else if (Array.isArray(opts)) {
        const idx = String(cj.correct_answer).length === 1
          ? String(cj.correct_answer).toLowerCase().charCodeAt(0) - 97
          : Number(cj.correct_answer);
        const o = opts[idx];
        text = typeof o === "string" ? o : o?.text || "";
      }
      parts.push({ label: "Alternativa correta", value: `${String(cj.correct_answer).toUpperCase()}) ${text}`.trim() });
    } else if (q.type === "true_false" && cj.correct_answer != null) {
      const v = String(cj.correct_answer).toLowerCase();
      parts.push({ label: "Resposta correta", value: v === "true" || v === "v" || v === "verdadeiro" ? "Verdadeiro" : "Falso" });
    } else if (q.type === "matching" && cj.correct_matches) {
      const value = typeof cj.correct_matches === "string"
        ? cj.correct_matches
        : Object.entries(cj.correct_matches as Record<string, string>).map(([a, b]) => `${a} → ${b}`).join("  |  ");
      parts.push({ label: "Associações corretas", value });
    }

    if (cj.expected_answer) parts.push({ label: "Resposta esperada", value: String(cj.expected_answer) });
    if (cj.answer_key) parts.push({ label: "Espelho de correção", value: String(cj.answer_key) });
    if (cj.explanation) parts.push({ label: "Comentário / justificativa", value: String(cj.explanation) });

    return parts;
  };

  // Load exam data
  useEffect(() => {
    const loadExam = async () => {
      if (!examId) return;
      setLoading(true);

      const { data: exam } = await supabase
        .from("exams")
        .select("*")
        .eq("id", examId)
        .single();

      if (exam) {
        setExamTitle(exam.title);
        setExamStatus(exam.status);
        setClassId(exam.class_id || null);
        if ((exam as any).total_points != null) setTotalTarget(String((exam as any).total_points));
        const hc = exam.header_config_json as any;
        if (hc) {
          setHeaderExtra(hc);
          setInstitution(hc.institution || "");
          setProfessor(hc.professor || "");
          setShowPreInstructions(!!hc.preInstructions);
          setPreInstructions(hc.preInstructions || "");
          setShowDuringInstructions(!!hc.duringInstructions);
          setDuringInstructions(hc.duringInstructions || "");
        }
        // Load proctoring config
        const pc = (exam as any).proctoring_config as any;
        if (pc && typeof pc === "object") {
          setProctoringFullscreen(!!pc.fullscreen);
          setProctoringBlockCopy(!!pc.blockCopyPaste);
          setProctoringShuffleQ(!!pc.shuffleQuestions);
          setProctoringShuffleAlt(!!pc.shuffleAlternatives);
          setAskConfidence(!!pc.askConfidence);
          setProctoringPhoto(!!pc.requirePhoto);
          setProctoringPeriodicPhotos(!!pc.periodicPhotos);
          setProctoringPhotoInterval(String(pc.photoIntervalMinutes || 5));
          setProctoringRetentionDays(String(pc.photoRetentionDays || 30));
          setProctoringWatermark(!!pc.watermark);
          setProctoringMaxViolations(String(pc.maxViolations || 3));
        }
      }

      // Load exam questions
      const { data: eqs } = await supabase
        .from("exam_questions")
        .select("id, question_id, position, points, section_name")
        .eq("exam_id", examId)
        .order("position", { ascending: true });

      if (eqs && eqs.length > 0) {
        const qIds = eqs.map((eq) => eq.question_id);
        const { data: qBank } = await (supabase.from("question_bank") as any)
          .select("id, type, content_json, review_status")
          .in("id", qIds);

        const qMap: Record<string, any> = {};
        ((qBank as any[]) || []).forEach((q) => { qMap[q.id] = q; });

        setQuestions(
          eqs.map((eq) => {
            const bq = qMap[eq.question_id];
            const cj = bq?.content_json as any;
            return {
              id: eq.id,
              questionId: eq.question_id,
              title: cj?.question_text || cj?.title || "Questão",
              type: bq?.type || "multiple_choice",
              points: eq.points != null ? Number(eq.points) : 0.6,
              section: eq.section_name || null,
              content_json: cj,
              reviewStatus: bq?.review_status,
            };
          })
        );
      }

      // Quantos alunos já abriram esta prova (em qualquer publicação): se houver, questões e pontos ficam travados
      const { data: pubIds } = await supabase.from("exam_publications").select("id").eq("exam_id", examId);
      if (pubIds && pubIds.length > 0) {
        const { count } = await supabase
          .from("exam_sessions")
          .select("id", { count: "exact", head: true })
          .in("publication_id", pubIds.map((x) => x.id));
        setLockedBy(count || 0);
      } else {
        setLockedBy(0);
      }

      setLoading(false);
    };

    loadExam();
  }, [examId]);

  // Load classes
  useEffect(() => {
    const loadClasses = async () => {
      const { data: user } = await supabase.auth.getUser();
      if (!user.user) return;
      const { data } = await supabase
        .from("classes")
        .select("id, name")
        .eq("user_id", user.user.id)
        .is("deleted_at", null)
        .order("name");
      setClasses((data || []).map(c => ({ id: c.id, name: c.name })));
    };
    loadClasses();
  }, []);

  // Load bank questions
  useEffect(() => {
    const loadBank = async () => {
      const { data: user } = await supabase.auth.getUser();
      if (!user.user) return;

      let data: any[] = [];
      try {
        data = await fetchAllRows((from, to) =>
          supabase
            .from("question_bank")
            .select("id, type, content_json, difficulty, tags, review_status")
            .eq("user_id", user.user!.id)
            .is("deleted_at", null)
            .order("created_at", { ascending: false })
            .order("id")
            .range(from, to)
        );
      } catch {
        toast.error("Não foi possível carregar o banco de questões.");
      }

      setBankQuestions(
        data.map((q) => {
          const cj = q.content_json as any;
          return {
            id: q.id,
            type: q.type,
            title: cj?.question_text || cj?.title || "Questão",
            difficulty: q.difficulty,
            tags: q.tags || [],
            content_json: q.content_json,
            reviewStatus: q.review_status,
          };
        })
      );
    };
    loadBank();
  }, []);

  // Load class students when classId changes
  useEffect(() => {
    const loadClassStudents = async () => {
      if (!classId) { setClassStudents([]); return; }
      const { data } = await supabase
        .from("class_students")
        .select("id, student_name, student_email, student_registration")
        .eq("class_id", classId)
        .order("student_name");
      setClassStudents(data || []);
    };
    loadClassStudents();
  }, [classId]);

  // Load existing publication
  useEffect(() => {
    const loadPublication = async () => {
      if (!examId) return;
      const { data: user } = await supabase.auth.getUser();
      if (!user.user) return;
      const { data } = await supabase
        .from("exam_publications")
        .select("id, access_code, is_active")
        .eq("exam_id", examId)
        .eq("user_id", user.user.id)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (data) {
        setPublication(data);
        loadSessionsForExam(data.id);
      }
    };
    loadPublication();
  }, [examId]);

  const loadOverrides = async (pubId: string) => {
    const { data } = await supabase
      .from("exam_question_overrides" as any)
      .select("question_id, mode, correct_letters, note")
      .eq("publication_id", pubId);
    const map: Record<string, { mode: string; correct_letters: string[] | null; note: string | null }> = {};
    for (const o of (data as any[]) || []) map[o.question_id] = { mode: o.mode, correct_letters: o.correct_letters, note: o.note };
    setOverrides(map);
  };

  const loadSessionsForExam = async (pubId: string) => {
    const { data } = await supabase
      .from("exam_sessions")
      .select("*")
      .eq("publication_id", pubId)
      .order("created_at", { ascending: false });
    setSessions((data as SessionRow[]) || []);
    loadOverrides(pubId);

    if (data && data.length > 0) {
      const sessionIds = data.map((s: any) => s.id);
      const allAnswers: AnswerRow[] = [];
      try {
        for (const batch of chunk(sessionIds, 20)) {
          const rows = await fetchAllRows<any>((from, to) =>
            supabase
              .from("student_answers")
              .select("*, question_bank(type, content_json)")
              .in("session_id", batch)
              .order("created_at")
              .order("id")
              .range(from, to)
          );
          allAnswers.push(...(rows as unknown as AnswerRow[]));
        }
      } catch {
        toast.error("Não foi possível carregar todas as respostas; as estatísticas podem estar incompletas.");
      }
      setStatsAnswers(allAnswers);
    }
  };

  const recalcSessionTotal = async (sessionId: string) => {
    const result = await recalcSessionTotalDb(sessionId);
    if ("error" in result) {
      toast.error("Nota salva, mas o total do aluno não foi atualizado: " + result.error);
      return;
    }
    setSessions((prev: any) =>
      prev.map((s: any) => (s.id === sessionId ? { ...s, total_score: result.total, max_score: result.max } : s))
    );
  };

  const loadStudentAnswers = async (sessionId: string) => {
    setSelectedSession(sessionId);
    setLoadingAnswers(true);
    const { data } = await supabase
      .from("student_answers")
      .select("*, question_bank(type, content_json)")
      .eq("session_id", sessionId)
      .order("created_at");
    setSelectedAnswers((data as unknown as AnswerRow[]) || []);
    setLoadingAnswers(false);
  };


  const handlePublish = async () => {
    if (!examId) return;
    if (examCheck.errors.length > 0) {
      toast.error("A prova ainda tem pendências. Veja a lista acima do botão de publicar.");
      return;
    }
    setPublishing(true);
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) { toast.error("Faça login primeiro."); setPublishing(false); return; }

    // grava o total-alvo junto, para a conferência valer também em outras telas
    if (targetNumber != null) await supabase.from("exams").update({ total_points: targetNumber } as any).eq("id", examId);

    const { data, error } = await supabase
      .from("exam_publications")
      .insert({
        exam_id: examId,
        user_id: session.user.id,
        time_limit_minutes: parseInt(duration) || 60,
        start_at: startAt ? new Date(startAt).toISOString() : null,
        end_at: endAt ? new Date(endAt).toISOString() : null,
        is_active: true,
      })
      .select("id, access_code, is_active")
      .single();

    setPublishing(false);
    if (error) { toast.error("Erro ao publicar prova."); return; }
    setPublication(data);
    toast.success("Prova publicada com sucesso!");
  };

  // Apaga a aplicação (publicação) e tudo que os alunos fizeram nela. Serve para limpar um teste do próprio professor.
  const handleDeletePublication = async () => {
    if (!publication) return;
    const { error } = await supabase.from("exam_publications").delete().eq("id", publication.id);
    setDeletePubOpen(false);
    if (error) { toast.error("Não foi possível apagar a aplicação: " + error.message); return; }
    setPublication(null);
    setSessions([]);
    setStatsAnswers([]);
    setSelectedSession(null);
    setSelectedAnswers([]);
    setOverrides({});
    setLockedBy(0);
    toast.success("Aplicação apagada. A prova voltou a ser editável.");
  };

  const openReview = (answer: AnswerRow) => {
    setReviewAnswer(answer);
    setTeacherScore(String(answer.teacher_score ?? answer.ai_score ?? ""));
    setTeacherFeedback(answer.teacher_feedback || "");
    setReviewTab("tutor");
    setReviewOpen(true);
  };

  const saveReview = async () => {
    if (!reviewAnswer) return;
    const parsed = parseTeacherScore(teacherScore, Number(reviewAnswer.max_points) || 1);
    if (!parsed.ok) { toast.error(parsed.error); return; }
    const err = await saveTeacherReview(reviewAnswer.id, parsed.value, teacherFeedback);
    if (err) { toast.error("Não foi possível salvar a avaliação: " + err); return; }
    toast.success("Avaliação salva.");
    setReviewOpen(false);
    if (selectedSession) {
      await loadStudentAnswers(selectedSession);
      await recalcSessionTotal(selectedSession);
    }
  };

  // A sugestão do tutor só preenche o formulário: quem grava a nota é o professor, em "Salvar nota".
  const handleAISuggestScore = (score: number, feedback: string) => {
    setTeacherScore(String(score));
    setTeacherFeedback(feedback);
    setReviewTab("review");
    toast.info("Nota sugerida preenchida. Confira e clique em Salvar nota.");
  };

  // Aceita de uma vez as notas que a IA deu às respostas escritas do aluno selecionado
  const approveAiScores = async () => {
    if (!selectedSession) return;
    const pending = selectedAnswers.filter((a) => a.grading_status === "ai_graded" && a.ai_score != null);
    if (pending.length === 0) return;
    let failed = 0;
    for (const a of pending) {
      const err = await saveTeacherReview(a.id, Number(a.ai_score), a.teacher_feedback || "");
      if (err) failed++;
    }
    await loadStudentAnswers(selectedSession);
    await recalcSessionTotal(selectedSession);
    if (failed > 0) toast.error(`${failed} nota(s) não foram salvas.`);
    else toast.success(`${pending.length} nota(s) da IA confirmadas.`);
  };

  // ----- Ajustes de gabarito (anular / trocar a resposta correta) -----
  const openAdjust = (q: ExamQuestion) => {
    const current = overrides[q.questionId];
    setAdjustQ(q);
    setAdjustMode(current?.mode === "annul" ? "annul" : "set_correct");
    setAdjustLetters(current?.correct_letters || []);
    setAdjustNote(current?.note || "");
  };

  const callRegrade = async (body: Record<string, unknown>) => {
    const { data: auth } = await supabase.auth.getSession();
    const res = await fetch(REGRADE_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(auth.session?.access_token ? { Authorization: `Bearer ${auth.session.access_token}` } : {}) },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) throw new Error(data.error || "Falha ao recalcular as notas.");
    return data as { updatedSessions?: number; updatedAnswers?: number; failed?: number };
  };

  const reloadAfterRegrade = async () => {
    if (publication) await loadSessionsForExam(publication.id);
    if (selectedSession) await loadStudentAnswers(selectedSession);
  };

  const applyAdjust = async () => {
    if (!adjustQ || !publication) return;
    if (adjustMode === "set_correct" && adjustLetters.length === 0) { toast.error("Marque ao menos uma resposta correta."); return; }
    setAdjusting(true);
    try {
      const r = await callRegrade({
        action: "set-override",
        publicationId: publication.id,
        questionId: adjustQ.questionId,
        mode: adjustMode,
        correctLetters: adjustMode === "set_correct" ? adjustLetters : undefined,
        note: adjustNote.trim() || undefined,
      });
      if (r.failed) toast.warning(`Ajuste salvo, mas ${r.failed} nota(s) não puderam ser recalculadas. Tente recalcular de novo.`);
      else toast.success(`Ajuste aplicado: ${r.updatedSessions ?? 0} prova(s) recalculada(s).`);
      setAdjustQ(null);
      await reloadAfterRegrade();
    } catch (e: any) {
      toast.error(e.message || "Falha ao aplicar o ajuste.");
    }
    setAdjusting(false);
  };

  const removeAdjust = async () => {
    if (!adjustQ || !publication) return;
    setAdjusting(true);
    try {
      await callRegrade({ action: "remove-override", publicationId: publication.id, questionId: adjustQ.questionId });
      toast.success("Ajuste removido e notas recalculadas.");
      setAdjustQ(null);
      await reloadAfterRegrade();
    } catch (e: any) {
      toast.error(e.message || "Falha ao remover o ajuste.");
    }
    setAdjusting(false);
  };

  const recalcAll = async () => {
    if (!publication) return;
    try {
      const r = await callRegrade({ action: "recalculate", publicationId: publication.id });
      if (r.failed) toast.warning(`${r.failed} nota(s) não puderam ser recalculadas.`);
      else toast.success(`Notas recalculadas em ${r.updatedSessions ?? 0} prova(s).`);
      await reloadAfterRegrade();
    } catch (e: any) {
      toast.error(e.message || "Falha ao recalcular.");
    }
  };

  const finishedSessions = sessions.filter(s => s.status === "submitted" || s.status === "graded" || s.status === "finished");
  // Em experimento de correção, a dissertativa ainda não revisada vale 0 no total do aluno: essas provas ficam fora das médias
  // e da análise de itens até o docente terminar de corrigir (senão a nota média e a discriminação saem distorcidas).
  const emRevisaoIds = useMemo(
    () => new Set(statsAnswers.filter((a) => a.grading_status === "ai_blind" || a.grading_status === "ai_assist").map((a: any) => a.session_id as string)),
    [statsAnswers],
  );
  const analyzedSessions = finishedSessions.filter((s) => !emRevisaoIds.has(s.id));
  const avgScore = analyzedSessions.length > 0
    ? analyzedSessions.reduce((sum, s) => sum + ((Number(s.total_score) || 0) / (Number(s.max_score) || 1)) * 100, 0) / analyzedSessions.length
    : 0;
  const passRate = analyzedSessions.length > 0
    ? (analyzedSessions.filter(s => ((Number(s.total_score) || 0) / (Number(s.max_score) || 1)) >= 0.6).length / analyzedSessions.length) * 100
    : 0;

  const qStats = useMemo(() => {
    const stats: Record<string, { total: number; correct: number; wrong: number; sumPoints: number; maxPts: number; text: string }> = {};
    statsAnswers.forEach(a => {
      const cj = (a.question_bank?.content_json || {}) as Record<string, any>;
      if (!stats[a.question_id]) {
        stats[a.question_id] = { total: 0, correct: 0, wrong: 0, sumPoints: 0, maxPts: Number(a.max_points) || 1, text: cj?.question_text || cj?.statement || "Questão" };
      }
      stats[a.question_id].total++;
      if (a.is_correct === true) stats[a.question_id].correct++;
      if (a.is_correct === false) stats[a.question_id].wrong++;
      stats[a.question_id].sumPoints += Number(a.points_earned) || 0;
    });
    return stats;
  }, [statsAnswers]);

  const [openItems, setOpenItems] = useState<Set<string>>(new Set());
  const itemStats = useMemo(() => {
    const finishedIds = new Set(analyzedSessions.map((s) => s.id));
    const stats = analyzeItems(
      analyzedSessions as any,
      statsAnswers.filter((a: any) => finishedIds.has(a.session_id)) as any,
      overrides as any
    );
    const order = new Map(questions.map((q, i) => [q.questionId, i + 1]));
    return stats
      .map((s) => ({ ...s, order: order.get(s.questionId) ?? 999 }))
      .sort((a, b) => a.order - b.order);
  }, [analyzedSessions, statsAnswers, overrides, questions]);

  const blueprintItems = useMemo(() => {
    const bankById = new Map(bankQuestions.map((b) => [b.id, b]));
    return questions.map((q) => {
      const b = bankById.get(q.questionId);
      return { type: q.type, points: q.points, difficulty: b?.difficulty ?? null, tags: b?.tags ?? [], contentJson: q.content_json ?? b?.content_json ?? null };
    });
  }, [questions, bankQuestions]);

  const mostMissed = Object.entries(qStats)
    .map(([id, s]) => ({ id, text: s.text.slice(0, 80), errorRate: s.total > 0 ? (s.wrong / s.total) * 100 : 0, total: s.total, wrong: s.wrong, avgPts: s.total > 0 ? s.sumPoints / s.total : 0, maxPts: s.maxPts }))
    .filter(q => q.total >= 1)
    .sort((a, b) => b.errorRate - a.errorRate);

  const scoreRanges = [
    { range: "0-20%", count: 0, color: "hsl(var(--destructive))" },
    { range: "21-40%", count: 0, color: "hsl(var(--warning-ink))" },
    { range: "41-60%", count: 0, color: "hsl(var(--warning))" },
    { range: "61-80%", count: 0, color: "hsl(var(--info))" },
    { range: "81-100%", count: 0, color: "hsl(var(--success))" },
  ];
  finishedSessions.forEach(s => {
    const pct = ((Number(s.total_score) || 0) / (Number(s.max_score) || 1)) * 100;
    if (pct <= 20) scoreRanges[0].count++;
    else if (pct <= 40) scoreRanges[1].count++;
    else if (pct <= 60) scoreRanges[2].count++;
    else if (pct <= 80) scoreRanges[3].count++;
    else scoreRanges[4].count++;
  });

  const filteredBank = bankQuestions.filter((q) => {
    if (usedIds.has(q.id)) return false;
    if (pickerTypeFilter !== "all" && q.type !== pickerTypeFilter) return false;
    if (pickerDiffFilter !== "all" && q.difficulty !== pickerDiffFilter) return false;
    if (!pickerSearch.trim()) return true;
    const search = pickerSearch.toLowerCase();
    return (
      q.title.toLowerCase().includes(search) ||
      q.tags.some((t) => t.toLowerCase().includes(search)) ||
      (q.content_json as any)?.question_text?.toLowerCase()?.includes(search)
    );
  });

  const toggleBankSelect = (id: string) => {
    if (pickerMode === "single") {
      setSelectedBankIds((prev) => {
        if (prev.has(id)) return new Set();
        return new Set([id]);
      });
    } else {
      setSelectedBankIds((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      });
    }
  };

  const lockedMessage = "Esta prova já foi iniciada por alunos: questões e pontos estão travados. Para corrigir um gabarito, use Correção › Ajustes de gabarito.";
  const friendlyDbError = (message?: string) => (message && message.includes("exam_locked") ? lockedMessage : message || "Erro inesperado.");

  const addSelectedQuestions = async () => {
    if (!examId) return;
    if (locked) { toast.error(lockedMessage); return; }
    const toAdd = bankQuestions.filter((q) => selectedBankIds.has(q.id));
    const startPos = questions.length;
    const inserts = toAdd.map((q, i) => ({ exam_id: examId, question_id: q.id, position: startPos + i, points: q.type === "case_stem" ? 0 : 0.6 }));
    const { data, error } = await supabase.from("exam_questions").insert(inserts).select("id, question_id, position, points");
    if (error) { toast.error("Erro ao adicionar questões: " + friendlyDbError(error.message)); return; }
    const newQuestions: ExamQuestion[] = (data || []).map((eq) => {
      const bq = bankQuestions.find((b) => b.id === eq.question_id);
      return { id: eq.id, questionId: eq.question_id, title: bq?.title || "Questão", type: bq?.type || "multiple_choice", points: Number(eq.points) || 0, content_json: bq?.content_json, reviewStatus: bq?.reviewStatus };
    });
    setQuestions((prev) => [...prev, ...newQuestions]);
    setSelectedBankIds(new Set());
    setPickerOpen(false);
    toast.success(`${toAdd.length} questão(ões) adicionada(s). Confira o total de pontos.`);
  };

  const resetCreateForm = () => {
    setCreateTitle("");
    setCreateTags("");
    setCreateOptions(["", "", "", ""]);
    setCreateCorrectIdx(null);
    setCreateTF("true");
    setCreateExpected("");
    setCreatePairs([{ left: "", right: "" }, { left: "", right: "" }]);
  };

  // Monta o conteúdo no mesmo formato do banco de questões (options{a,b..} + correct_answer; associação com coluna B embaralhada)
  const buildCreateContent = (): { content?: Record<string, any>; error?: string } => {
    const out: Record<string, any> = { question_text: createTitle.trim() };
    if (createType === "multiple_choice") {
      const filled = createOptions.map((t, i) => ({ t: t.trim(), i })).filter((o) => o.t);
      if (filled.length < 2) return { error: "Preencha pelo menos duas alternativas." };
      if (createCorrectIdx == null || !createOptions[createCorrectIdx]?.trim()) return { error: "Marque qual alternativa é a correta." };
      const options: Record<string, string> = {};
      let correct = "a";
      filled.forEach((o, n) => {
        const key = String.fromCharCode(97 + n);
        options[key] = o.t;
        if (o.i === createCorrectIdx) correct = key;
      });
      out.options = options;
      out.correct_answer = correct;
    } else if (createType === "true_false") {
      out.options = { a: "Verdadeiro", b: "Falso" };
      out.correct_answer = createTF;
    } else if (createType === "open_ended") {
      if (!createExpected.trim()) return { error: "Informe a resposta esperada: a IA e você corrigem por ela." };
      out.expected_answer = createExpected.trim();
    } else if (createType === "matching") {
      const pairs = createPairs.filter((x) => x.left.trim() && x.right.trim());
      if (pairs.length < 2) return { error: "Informe pelo menos dois pares completos." };
      const order = pairs.map((_, i) => i);
      for (let i = order.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [order[i], order[j]] = [order[j], order[i]];
      }
      out.column_a = pairs.map((x) => x.left.trim());
      out.column_b = order.map((i) => pairs[i].right.trim());
      out.correct_matches = Object.fromEntries(pairs.map((_, i) => [String(i), order.indexOf(i)]));
    }
    return { content: out };
  };

  const handleCreateQuestion = async () => {
    if (locked) { toast.error(lockedMessage); return; }
    if (!createTitle.trim()) { toast.error("Digite o enunciado da questão."); return; }
    const built = buildCreateContent();
    if (built.error || !built.content) { toast.error(built.error || "Dados inválidos."); return; }
    const found = validateQuestion(createType, built.content);
    if (hasErrors(found)) { toast.error(found.find((i) => i.severity === "error")!.message); return; }
    const { data: user } = await supabase.auth.getUser();
    if (!user.user || !examId) return;
    const contentJson = built.content;
    const tags = createTags.split(",").map((t) => t.trim()).filter(Boolean);
    const { data: newQ, error: qErr } = await supabase.from("question_bank").insert({ user_id: user.user.id, type: createType, difficulty: createDifficulty, bloom_level: createBloom, tags, content_json: contentJson }).select("id").single();
    if (qErr || !newQ) { toast.error("Erro ao criar questão."); return; }
    const pos = questions.length;
    const { data: eqData, error: eqErr } = await supabase.from("exam_questions").insert({ exam_id: examId, question_id: newQ.id, position: pos, points: 0.6 }).select("id").single();
    if (eqErr) { toast.error("A questão foi criada no banco, mas não entrou na prova: " + friendlyDbError(eqErr.message)); return; }
    setQuestions((prev) => [...prev, { id: eqData!.id, questionId: newQ.id, title: createTitle.trim(), type: createType, points: 0.6, content_json: contentJson }]);
    setBankQuestions((prev) => [{ id: newQ.id, type: createType, title: createTitle.trim(), difficulty: createDifficulty, tags, content_json: contentJson }, ...prev]);
    setCreateOpen(false);
    resetCreateForm();
    toast.success("Questão criada e adicionada à prova.");
  };

  // O gerador já gravou as questões no banco e devolve o id de cada uma: aqui só entram na prova (gravar de novo duplicava tudo).
  const handleAISave = async (generated: GeneratedQuestion[]) => {
    const ids = generated.map((g) => g.id).filter((x): x is string => !!x);
    if (ids.length === 0 || !examId) return;
    if (locked) {
      toast.error("As questões ficaram no banco, mas " + lockedMessage.charAt(0).toLowerCase() + lockedMessage.slice(1));
      return;
    }
    const { data: rows, error: readErr } = await (supabase.from("question_bank") as any).select("id, type, content_json, difficulty, tags, review_status").in("id", ids);
    if (readErr || !rows) { toast.error("As questões foram salvas no banco, mas não foi possível ler para a prova."); return; }
    const byId = new Map<string, any>((rows as any[]).map((r) => [r.id, r]));
    let added = 0;
    let failed = 0;
    let pos = questions.length;
    for (const id of ids) {
      const r = byId.get(id);
      if (!r) { failed++; continue; }
      const cj = r.content_json as any;
      const { data: eqData, error: eqErr } = await supabase.from("exam_questions").insert({ exam_id: examId, question_id: id, position: pos, points: 0.6 }).select("id").single();
      if (eqErr || !eqData) { failed++; continue; }
      pos++;
      added++;
      const title = cj?.question_text || cj?.title || "Questão";
      const status = (r as any).review_status as string | undefined;
      setQuestions((prev) => [...prev, { id: eqData.id, questionId: id, title, type: r.type, points: 0.6, content_json: cj, reviewStatus: status }]);
      setBankQuestions((prev) => [{ id, type: r.type, title, difficulty: r.difficulty, tags: r.tags || [], content_json: cj, reviewStatus: status }, ...prev]);
    }
    if (failed > 0) toast.warning(`${added} questão(ões) adicionada(s) à prova; ${failed} ficaram só no banco.`);
    else toast.success(`${added} questão(ões) gerada(s) e adicionada(s). Confira o total de pontos.`);
  };

  // Aprova uma questão em rascunho (revisada pelo professor): só então a prova pode ser publicada com ela
  const approveQuestion = async (q: ExamQuestion) => {
    const { error } = await supabase.from("question_bank").update({ review_status: "approved" } as any).eq("id", q.questionId);
    if (error) { toast.error("Não foi possível aprovar a questão: " + error.message); return; }
    setQuestions((prev) => prev.map((x) => (x.questionId === q.questionId ? { ...x, reviewStatus: "approved" } : x)));
    setBankQuestions((prev) => prev.map((x) => (x.id === q.questionId ? { ...x, reviewStatus: "approved" } : x)));
    toast.success("Questão aprovada.");
  };

  const removeQuestion = async (id: string) => {
    if (locked) { toast.error(lockedMessage); return; }
    const { error } = await supabase.from("exam_questions").delete().eq("id", id);
    if (error) { toast.error("Não foi possível remover: " + friendlyDbError(error.message)); return; }
    setQuestions((prev) => prev.filter((q) => q.id !== id));
  };

  // Pontos só mudam ao sair do campo; vazio, zero ou negativo voltam ao valor anterior (antes viravam 0 e a questão sumia da nota)
  const commitPoints = async (q: ExamQuestion, raw: string) => {
    if (locked) { toast.error(lockedMessage); return; }
    const value = Number(String(raw).replace(",", "."));
    if (!Number.isFinite(value) || value <= 0) {
      toast.error("Os pontos precisam ser maiores que zero.");
      setQuestions((prev) => prev.map((x) => (x.id === q.id ? { ...x } : x)));
      return;
    }
    const rounded = Math.round(value * 100) / 100;
    if (rounded === q.points) return;
    const { error } = await supabase.from("exam_questions").update({ points: rounded }).eq("id", q.id);
    if (error) { toast.error("Não foi possível salvar os pontos: " + friendlyDbError(error.message)); return; }
    setQuestions((prev) => prev.map((x) => (x.id === q.id ? { ...x, points: rounded } : x)));
  };

  // Reparte o total da prova igualmente entre as questões que valem nota
  const distributePoints = async () => {
    if (locked) { toast.error(lockedMessage); return; }
    if (targetNumber == null) { toast.error("Informe o total da prova."); return; }
    const answerable = questions.filter((q) => q.type !== "case_stem");
    if (answerable.length === 0) return;
    const parts = splitPoints(targetNumber, answerable.length);
    let failed = 0;
    for (let i = 0; i < answerable.length; i++) {
      const { error } = await supabase.from("exam_questions").update({ points: parts[i] }).eq("id", answerable[i].id);
      if (error) failed++;
    }
    const byId = new Map(answerable.map((q, i) => [q.id, parts[i]]));
    setQuestions((prev) => prev.map((q) => (byId.has(q.id) ? { ...q, points: failed ? q.points : byId.get(q.id)! } : q)));
    if (failed) toast.error("Alguns pontos não foram salvos. Recarregue a página e confira.");
    else toast.success("Pontos distribuídos.");
  };

  const handleSave = async () => {
    if (!examId) return;
    const { error } = await supabase.from("exams").update({
      title: examTitle,
      class_id: classId,
      total_points: targetNumber,
      // preserva o que outras telas gravam no cabeçalho (data, instruções do compositor) e troca só o que esta tela edita
      header_config_json: {
        ...headerExtra,
        institution,
        professor,
        preInstructions: showPreInstructions ? preInstructions : "",
        duringInstructions: showDuringInstructions ? duringInstructions : "",
      },
      proctoring_config: {
        fullscreen: proctoringFullscreen,
        blockCopyPaste: proctoringBlockCopy,
        shuffleQuestions: proctoringShuffleQ,
        shuffleAlternatives: proctoringShuffleAlt,
        askConfidence,
        requirePhoto: proctoringPhoto,
        periodicPhotos: proctoringPeriodicPhotos,
        photoIntervalMinutes: parseInt(proctoringPhotoInterval) || 5,
        photoRetentionDays: Math.max(7, Math.min(365, parseInt(proctoringRetentionDays) || 30)),
        watermark: proctoringWatermark,
        maxViolations: parseInt(proctoringMaxViolations) || 3,
      },
    } as any).eq("id", examId);
    if (error) { toast.error("Não foi possível salvar a prova: " + error.message); return; }
    toast.success("Prova salva com sucesso!");
  };

  const handleDuplicate = async () => {
    if (!examId) return;
    const { data: user } = await supabase.auth.getUser();
    if (!user.user) return;
    const { data: original } = await supabase.from("exams").select("header_config_json, layout_config_json, proctoring_config, class_id, total_points").eq("id", examId).single();
    const { data, error } = await supabase.from("exams").insert({
      user_id: user.user.id,
      title: `${examTitle} (cópia)`,
      status: "draft",
      header_config_json: (original as any)?.header_config_json ?? null,
      layout_config_json: (original as any)?.layout_config_json ?? null,
      proctoring_config: (original as any)?.proctoring_config ?? {},
      class_id: (original as any)?.class_id ?? null,
      total_points: (original as any)?.total_points ?? null,
    } as any).select("id").single();
    if (error || !data) { toast.error("Erro ao duplicar a prova."); return; }
    if (questions.length > 0) {
      const { error: qErr } = await supabase.from("exam_questions").insert(questions.map((q, i) => ({ exam_id: data.id, question_id: q.questionId, position: i, points: q.points, section_name: q.section || null })));
      if (qErr) {
        await supabase.from("exams").delete().eq("id", data.id);
        toast.error("Não foi possível copiar as questões; a cópia foi desfeita.");
        return;
      }
    }
    toast.success("Prova duplicada com sucesso!");
    navigate(`/exams/${data.id}/edit`);
  };

  // Auto-compute effective status using shared utility
  const effectiveStatus = computeExamStatus(
    examStatus,
    publication ? { is_active: publication.is_active } : null,
  );
  const currentStatus = examStatusConfig[effectiveStatus] || examStatusConfig.draft;

  const handleStatusChange = async (newStatus: string) => {
    if (!examId) return;
    const { error } = await supabase.from("exams").update({ status: newStatus }).eq("id", examId);
    if (error) {
      toast.error("Não foi possível alterar o status da prova.");
      return;
    }
    // O status exibido é calculado a partir da publicação: com a prova publicada ela
    // sempre aparece "em aplicação". Ao escolher outro status, encerra a publicação.
    if (newStatus !== "in_progress" && publication?.is_active) {
      const { error: pubErr } = await supabase.from("exam_publications").update({ is_active: false }).eq("id", publication.id);
      if (pubErr) {
        toast.error("Status salvo, mas não foi possível encerrar a publicação da prova.");
      } else {
        setPublication({ ...publication, is_active: false });
      }
    } else if (newStatus === "in_progress" && !publication?.is_active) {
      toast.info('Para aplicar a prova, publique-a na aba "Aplicação".');
    }
    setExamStatus(newStatus);
    toast.success(`Status alterado para "${examStatusConfig[newStatus as keyof typeof examStatusConfig]?.label || newStatus}".`);
  };

  const securityActive = proctoringFullscreen || proctoringBlockCopy || proctoringPhoto || proctoringPeriodicPhotos || proctoringWatermark || proctoringShuffleQ || proctoringShuffleAlt;
  const securityChips = (
    <>
      {proctoringFullscreen && <Badge variant="outline" className="text-[10px]">Tela cheia</Badge>}
      {proctoringBlockCopy && <Badge variant="outline" className="text-[10px]">Sem copiar/colar</Badge>}
      {proctoringShuffleQ && <Badge variant="outline" className="text-[10px]">Embaralhar questões</Badge>}
      {proctoringShuffleAlt && <Badge variant="outline" className="text-[10px]">Embaralhar alternativas</Badge>}
      {proctoringPhoto && <Badge variant="outline" className="text-[10px]">Foto de identificação</Badge>}
      {proctoringPeriodicPhotos && <Badge variant="outline" className="text-[10px]">Selfies a cada {proctoringPhotoInterval} min</Badge>}
      {proctoringWatermark && <Badge variant="outline" className="text-[10px]">Marca d'água</Badge>}
      <Badge variant="outline" className="text-[10px]">Máx. {proctoringMaxViolations} violações</Badge>
    </>
  );

  // Grading: filter sessions
  const filteredSessions = sessions.filter(s => {
    if (!gradingSearch.trim()) return true;
    const search = gradingSearch.toLowerCase();
    return (s.student_name?.toLowerCase().includes(search)) || (s.student_email?.toLowerCase().includes(search));
  });

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <ModuleHelpGuide moduleKey="exams" />

      <div>
        <Button variant="ghost" size="sm" className="-ml-2 mb-3" onClick={() => navigate("/exams")}>
          <ArrowLeft className="h-4 w-4" /> Provas
        </Button>
        <PageHeader
          eyebrow="Editar prova"
          title={
            <Input
              value={examTitle}
              onChange={(e) => setExamTitle(e.target.value)}
              aria-label="Título da prova"
              className="h-auto border-0 bg-transparent p-0 font-heading text-[2rem] font-medium leading-[1.1] shadow-none focus-visible:ring-0 md:text-[2rem]"
            />
          }
          actions={
            <>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button type="button" className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label="Alterar status da prova">
                    <StatusBadge tone={currentStatus.tone} dot={currentStatus.tone !== "neutral"} className="cursor-pointer">
                      {currentStatus.label} <ChevronDown className="h-3 w-3" />
                    </StatusBadge>
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {Object.entries(examStatusConfig).map(([key, val]) => (
                    <DropdownMenuItem key={key} onClick={() => handleStatusChange(key)} className={effectiveStatus === key ? "font-semibold" : ""}>
                      <StatusBadge tone={val.tone} dot className="mr-2">{val.label}</StatusBadge>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
              <Button variant="outline" size="sm" onClick={handleDuplicate}><Copy className="h-4 w-4" />Duplicar prova</Button>
              <Button variant="outline" size="sm" onClick={() => navigate(`/exams/${examId}`)}><Eye className="h-4 w-4" />Rascunho em PDF</Button>
              <Button size="sm" onClick={handleSave}><Save className="h-4 w-4" />Salvar</Button>
            </>
          }
        />
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsListLine>
          <TabsTriggerLine value="questions">Questões <span className="font-mono text-xs text-muted-foreground">{questions.length}</span></TabsTriggerLine>
          <TabsTriggerLine value="config">Configurações</TabsTriggerLine>
          <TabsTriggerLine value="application">Aplicação</TabsTriggerLine>
          <TabsTriggerLine value="grading">Correção {sessions.length > 0 && <span className="font-mono text-xs text-muted-foreground">{sessions.length}</span>}</TabsTriggerLine>
          <TabsTriggerLine value="stats">Estatísticas</TabsTriggerLine>
        </TabsListLine>

        {/* ===== QUESTÕES TAB ===== */}
        <TabsContent value="questions" className="mt-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-baseline gap-3">
              <span className="font-heading text-2xl font-medium tabular-nums">{formatPoints(totalPoints)} pontos</span>
              <span className="text-xs text-muted-foreground">
                {questions.length} {questions.length === 1 ? "questão" : "questões"}
                {hasSections && ` em ${questionGroups.length} ${questionGroups.length === 1 ? "seção" : "seções"}`}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant={feedbackMode ? "default" : "outline"} size="sm" onClick={() => setFeedbackMode((v) => !v)}>
                <MessageSquareQuote className="h-4 w-4" />
                {feedbackMode ? "Ocultar gabarito" : "Mostrar gabarito"}
              </Button>
              <DropdownMenu open={addMenuOpen} onOpenChange={setAddMenuOpen}>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="sm" disabled={locked}><ListPlus className="h-4 w-4" />Adicionar do banco<ChevronDown className="h-3.5 w-3.5" /></Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={() => { setAddMenuOpen(false); setPickerMode("single"); setSelectedBankIds(new Set()); setPickerOpen(true); }}>Questão simples</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => { setAddMenuOpen(false); setPickerMode("combo"); setSelectedBankIds(new Set()); setPickerOpen(true); }}>Combinação de questões</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              <DropdownMenu open={createMenuOpen} onOpenChange={setCreateMenuOpen}>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="sm" disabled={locked}><Plus className="h-4 w-4" />Criar questão<ChevronDown className="h-3.5 w-3.5" /></Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {createQuestionTypes.map((qt) => (
                    <DropdownMenuItem key={qt.value} onClick={() => { setCreateMenuOpen(false); setCreateType(qt.value); resetCreateForm(); setCreateDifficulty("medium"); setCreateBloom("understanding"); setCreateOpen(true); }}>{qt.label}</DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
              <Button size="sm" disabled={locked} onClick={() => setAiOpen(true)}><Sparkles className="h-4 w-4" />Gerar com IA</Button>
            </div>
          </div>

          {locked && (
            <div className="flex items-start gap-3 rounded-lg border border-warning/40 bg-warning/10 p-4 text-sm text-warning-ink">
              <Lock className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                <strong>{lockedBy} {lockedBy === 1 ? "aluno já abriu" : "alunos já abriram"} esta prova.</strong> As questões e os pontos estão travados para não mudar notas já geradas.
                Para corrigir um gabarito, use <strong>Correção › Ajustes de gabarito</strong>. Se foi só um teste seu, apague a aplicação na aba Aplicação.
              </span>
            </div>
          )}

          <Card className="flex flex-wrap items-end gap-4 p-4">
            <div className="space-y-1.5">
              <Label className="flex items-center gap-1.5"><Scale className="h-3.5 w-3.5" />Total da prova (pontos)</Label>
              <Input
                type="number"
                min={0.01}
                step="0.5"
                value={totalTarget}
                onChange={(e) => setTotalTarget(e.target.value)}
                disabled={locked}
                className="h-9 w-32 font-mono"
              />
            </div>
            <Button variant="outline" size="sm" onClick={distributePoints} disabled={locked || questions.length === 0 || targetNumber == null}>
              Distribuir pesos igualmente
            </Button>
            <p className={`text-xs ${examCheck.totalMismatch ? "text-destructive" : "text-muted-foreground"}`}>
              Soma atual: <span className="font-mono">{formatPoints(totalPoints)}</span>
              {examCheck.totalMismatch ? " — diferente do total; ajuste antes de publicar." : targetNumber != null ? " — confere com o total." : ""}
            </p>
          </Card>

          {questions.length === 0 ? (
            <Card className="py-16 text-center">
              <p className="text-muted-foreground">Nenhuma questão foi associada a esta prova.</p>
              <p className="mt-1 text-xs text-muted-foreground">Use “Adicionar do banco”, “Criar questão” ou “Gerar com IA”.</p>
            </Card>
          ) : (
            <div className="space-y-4">
              {questionGroups.map((group) => (
                <Card key={group.name || "_"} className="overflow-hidden">
                  <div className="flex items-center justify-between gap-3 border-b bg-sunken px-5 py-3">
                    <h3 className="font-heading text-lg font-medium">{group.name || "Questões"}</h3>
                    <span className="text-xs text-muted-foreground">
                      {group.items.length} {group.items.length === 1 ? "questão" : "questões"} · {formatPoints(group.items.reduce((s, q) => s + q.points, 0))} pts
                    </span>
                  </div>
                  <div className="divide-y">
                    {group.items.map((q) => {
                      const number = questions.findIndex((x) => x.id === q.id) + 1;
                      const showKey = feedbackMode || shownKeys.has(q.id);
                      return (
                        <div key={q.id} className="px-5 py-4">
                          <div className="flex items-start gap-4">
                            <span className="mt-0.5 w-7 shrink-0 font-mono text-sm text-muted-foreground">{number}</span>
                            <div className="min-w-0 flex-1">
                              <div className="text-sm leading-relaxed"><RichTextRenderer text={q.title} /></div>
                              <div className="mt-1.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                                {typeIcons[q.type]}
                                <span>{typeLabels[q.type] || q.type}</span>
                              </div>
                              {(issuesByNumber.get(number) || []).map((i, k) => (
                                <p key={k} className={`mt-1 text-xs ${i.severity === "error" ? "text-destructive" : "text-warning-ink"}`}>⚠ {i.message}</p>
                              ))}
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5">
                              <Input
                                type="number"
                                step="0.01"
                                min={0.01}
                                key={`${q.id}-${q.points}`}
                                defaultValue={q.points}
                                disabled={locked}
                                onBlur={(e) => commitPoints(q, e.target.value)}
                                onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
                                aria-label={`Pontos da questão ${number}`}
                                className="h-8 w-20 text-right font-mono text-xs"
                              />
                              <span className="text-xs text-muted-foreground">pts</span>
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Mais ações"><MoreVertical className="h-4 w-4" /></Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                  <DropdownMenuItem onClick={() => toggleShownKey(q.id)}>
                                    <MessageSquareQuote className="h-3.5 w-3.5 mr-2" /> {shownKeys.has(q.id) ? "Ocultar resposta correta" : "Ver resposta correta"}
                                  </DropdownMenuItem>
                                  {q.reviewStatus === "draft" && (
                                    <DropdownMenuItem onClick={() => approveQuestion(q)}>
                                      <CheckCircle2 className="h-3.5 w-3.5 mr-2" /> Aprovar questão
                                    </DropdownMenuItem>
                                  )}
                                  <DropdownMenuItem disabled={locked} onClick={() => removeQuestion(q.id)} className="text-destructive focus:text-destructive">
                                    <Trash2 className="h-3.5 w-3.5 mr-2" /> Remover da prova
                                  </DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>
                            </div>
                          </div>

                          {showKey && (() => {
                            const parts = getAnswerKey(q);
                            return (
                              <div className="ml-11 mt-3 space-y-2 rounded-md border-l-4 border-success/70 bg-success/5 px-3 py-2">
                                <p className="label-mono flex items-center gap-1.5 text-success">
                                  <MessageSquareQuote className="h-3 w-3" />
                                  Resposta esperada
                                </p>
                                {parts.length > 0 ? (
                                  parts.map((p, i) => (
                                    <div key={i}>
                                      <p className="label-mono">{p.label}</p>
                                      <p className="mt-1 whitespace-pre-wrap text-xs">{p.value}</p>
                                    </div>
                                  ))
                                ) : (
                                  <p className="text-xs italic text-muted-foreground">Nenhum espelho cadastrado para esta questão.</p>
                                )}
                              </div>
                            );
                          })()}
                        </div>
                      );
                    })}
                  </div>
                </Card>
              ))}
            </div>
          )}

          <ExamBlueprintCard items={blueprintItems} />

          <div className="flex justify-end">
            <Button variant="ghost" onClick={() => navigate("/exams")}>Voltar</Button>
          </div>
        </TabsContent>

        {/* ===== CONFIGURAÇÕES TAB ===== */}
        <TabsContent value="config" className="mt-6 space-y-6">
          <div className="grid gap-6 lg:grid-cols-2">
            <Card className="space-y-4 p-6">
              <h3 className="font-heading text-lg font-medium">Identificação</h3>
              <div className="space-y-2">
                <Label>Título da prova</Label>
                <Input value={examTitle} onChange={(e) => setExamTitle(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label>Instituição</Label>
                <Input value={institution} onChange={(e) => setInstitution(e.target.value)} placeholder="Nome da instituição" />
              </div>
              <div className="space-y-2">
                <Label>Professor(a)</Label>
                <Input value={professor} onChange={(e) => setProfessor(e.target.value)} placeholder="Nome do professor" />
              </div>
              <div className="space-y-2">
                <Label>Vincular a uma turma</Label>
                <Select value={classId || "none"} onValueChange={(v) => setClassId(v === "none" ? null : v)}>
                  <SelectTrigger><SelectValue placeholder="Selecione uma turma" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Nenhuma turma</SelectItem>
                    {classes.map((c) => (<SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>))}
                  </SelectContent>
                </Select>
              </div>
            </Card>

            <Card className="space-y-4 p-6">
              <h3 className="font-heading text-lg font-medium">Instruções ao aluno</h3>
              <div className="flex items-center justify-between gap-4">
                <Label>Exibir instruções preparatórias <span className="text-xs font-normal text-muted-foreground">(antes de iniciar)</span></Label>
                <Switch checked={showPreInstructions} onCheckedChange={setShowPreInstructions} />
              </div>
              {showPreInstructions && (
                <Textarea value={preInstructions} onChange={(e) => setPreInstructions(e.target.value)} placeholder="Instruções preparatórias..." rows={3} />
              )}
              <Separator />
              <div className="flex items-center justify-between gap-4">
                <Label>Exibir instruções durante a prova</Label>
                <Switch checked={showDuringInstructions} onCheckedChange={setShowDuringInstructions} />
              </div>
              {showDuringInstructions && (
                <Textarea value={duringInstructions} onChange={(e) => setDuringInstructions(e.target.value)} placeholder="Instruções durante a prova..." rows={3} />
              )}
            </Card>
          </div>

          <Card className="p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="font-heading text-lg font-medium">Segurança e proctoring</h3>
                <p className="mt-1 text-xs text-muted-foreground">Para concursos e avaliações de alto impacto.</p>
              </div>
              {securityActive ? (
                <StatusBadge tone="ok"><Shield className="h-3 w-3" />Segurança ativa</StatusBadge>
              ) : (
                <StatusBadge tone="neutral">Desativado</StatusBadge>
              )}
            </div>
            <div className="mt-6 grid gap-x-10 gap-y-5 md:grid-cols-2">
              <SettingRow title="Modo tela cheia obrigatório" hint="Sair da tela cheia registra violação">
                <Switch checked={proctoringFullscreen} onCheckedChange={setProctoringFullscreen} />
              </SettingRow>
              <SettingRow title="Bloquear copiar e colar" hint="Desativa copiar, colar, atalhos e menu de contexto">
                <Switch checked={proctoringBlockCopy} onCheckedChange={setProctoringBlockCopy} />
              </SettingRow>
              <SettingRow title="Embaralhar questões" hint="Ordem aleatória por aluno (determinística)">
                <Switch checked={proctoringShuffleQ} onCheckedChange={setProctoringShuffleQ} />
              </SettingRow>
              <SettingRow title="Embaralhar alternativas" hint="Alternativas de múltipla escolha em ordem aleatória">
                <Switch checked={proctoringShuffleAlt} onCheckedChange={setProctoringShuffleAlt} />
              </SettingRow>
              <SettingRow title="Pedir a confiança em cada resposta" hint="Pesquisa: o aluno marca pouca, média ou muita confiança nas questões objetivas. Não muda a nota.">
                <Switch checked={askConfidence} onCheckedChange={setAskConfidence} />
              </SettingRow>
              <SettingRow title="Foto de identificação" hint="Captura a webcam ao iniciar a prova">
                <Switch checked={proctoringPhoto} onCheckedChange={setProctoringPhoto} />
              </SettingRow>
              <SettingRow title="Selfies periódicas" hint="Fotos automáticas durante a prova">
                <Switch checked={proctoringPeriodicPhotos} onCheckedChange={setProctoringPeriodicPhotos} />
              </SettingRow>
              {proctoringPeriodicPhotos && (
                <SettingRow title="Intervalo das selfies" hint="Em minutos (1 a 30)">
                  <Input type="number" min={1} max={30} value={proctoringPhotoInterval} onChange={(e) => setProctoringPhotoInterval(e.target.value)} className="h-8 w-20 text-right font-mono text-xs" />
                </SettingRow>
              )}
              {(proctoringPhoto || proctoringPeriodicPhotos) && (
                <SettingRow title="Guardar as fotos por" hint="Dias até a exclusão automática das fotos (7 a 365). O aluno é informado do prazo antes de começar">
                  <Input type="number" min={7} max={365} value={proctoringRetentionDays} onChange={(e) => setProctoringRetentionDays(e.target.value)} className="h-8 w-20 text-right font-mono text-xs" />
                </SettingRow>
              )}
              <SettingRow title="Marca d'água" hint="Nome e e-mail sobrepostos na tela">
                <Switch checked={proctoringWatermark} onCheckedChange={setProctoringWatermark} />
              </SettingRow>
              <SettingRow title="Limite de violações" hint="A prova é bloqueada ao atingir o limite. 0 = sem limite">
                <Input type="number" min={0} max={50} value={proctoringMaxViolations} onChange={(e) => setProctoringMaxViolations(e.target.value)} className="h-8 w-20 text-right font-mono text-xs" />
              </SettingRow>
            </div>
          </Card>

          <div className="flex items-center justify-end gap-2">
            <Button variant="ghost" onClick={() => navigate("/exams")}>Voltar</Button>
            <Button onClick={handleSave}>Salvar</Button>
          </div>
        </TabsContent>

        {/* ===== APLICAÇÃO TAB ===== */}
        <TabsContent value="application" className="mt-6 space-y-6">
          {publication ? (
            <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
              <Card className="border-success/40 bg-success/5 p-6">
                <div className="flex flex-wrap items-center gap-6">
                  <span className="grid h-14 w-14 shrink-0 place-items-center rounded-full bg-success/15 text-success">
                    <CheckCircle2 className="h-7 w-7" />
                  </span>
                  <div className="min-w-[200px] flex-1">
                    <div className="font-heading text-2xl font-medium">Prova publicada</div>
                    <p className="mt-1 text-sm text-muted-foreground">Compartilhe o código. Os alunos entram no Portal do Aluno com o e-mail cadastrado e este código.</p>
                  </div>
                  <div className="text-center">
                    <div className="label-mono">Código de acesso</div>
                    <div className="mt-2 font-mono text-3xl font-medium uppercase tracking-[0.14em]">{publication.access_code}</div>
                  </div>
                  <div className="flex flex-col items-start gap-2">
                    <StatusBadge tone={publication.is_active ? "ok" : "neutral"} dot>{publication.is_active ? "Ativa" : "Inativa"}</StatusBadge>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => { navigator.clipboard.writeText(publication.access_code); toast.success("Código copiado."); }}
                    >
                      <Copy className="h-4 w-4" />Copiar
                    </Button>
                  </div>
                </div>
              </Card>
              <Card className="space-y-3 p-6">
                {securityActive ? (
                  <>
                    <h3 className="text-sm font-medium">Segurança ativa nesta prova</h3>
                    <div className="flex flex-wrap gap-1.5">{securityChips}</div>
                  </>
                ) : (
                  <p className="text-sm text-muted-foreground">Nenhuma medida de segurança ativa nesta prova.</p>
                )}
                <Button onClick={() => navigate(`/monitoring/${publication.id}`)}>
                  <Shield className="h-4 w-4" />Abrir monitoramento
                </Button>
                <Button variant="outline" size="sm" className="text-destructive" onClick={() => setDeletePubOpen(true)}>
                  <Trash2 className="h-4 w-4" />Apagar esta aplicação
                </Button>
              </Card>
            </div>
          ) : (
            <>
              {!classId && (
                <div className="flex items-start gap-3 rounded-lg border border-warning/40 bg-warning/10 p-4 text-sm text-warning-ink">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>Vincule esta prova a uma turma na aba <strong>Configurações</strong> para liberar o acesso aos alunos dela.</span>
                </div>
              )}

              <div className="grid gap-6 lg:grid-cols-2">
                <Card className="space-y-4 p-6">
                  <h3 className="font-heading text-lg font-medium">Janela de aplicação</h3>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="space-y-2">
                      <Label>Início da aplicação</Label>
                      <Input type="datetime-local" value={startAt} onChange={(e) => setStartAt(e.target.value)} />
                    </div>
                    <div className="space-y-2">
                      <Label>Fim da aplicação</Label>
                      <Input type="datetime-local" value={endAt} onChange={(e) => setEndAt(e.target.value)} />
                    </div>
                  </div>
                  <div className="space-y-2">
                    <Label>Duração da prova (minutos)</Label>
                    <Input type="number" min={5} max={300} value={duration} onChange={(e) => setDuration(e.target.value)} className="w-40" />
                  </div>
                </Card>

                <Card className="space-y-3 p-6">
                  <h3 className="font-heading text-lg font-medium">Quem pode fazer a prova</h3>
                  {classId && classStudents.length > 0 ? (
                    <p className="text-sm text-muted-foreground">
                      <strong className="text-foreground">{classStudents.length} {classStudents.length === 1 ? "aluno" : "alunos"}</strong> da turma terão acesso: cada um entra com o código de acesso e o e-mail cadastrado na turma.
                    </p>
                  ) : classId ? (
                    <p className="text-sm text-muted-foreground">Nenhum aluno cadastrado nesta turma.</p>
                  ) : (
                    <p className="text-sm text-muted-foreground">Selecione uma turma nas configurações para ver os alunos.</p>
                  )}
                </Card>
              </div>

              {securityActive && (
                <Card className="space-y-3 p-6">
                  <h3 className="flex items-center gap-2 text-sm font-medium"><Shield className="h-4 w-4 text-primary" />Segurança ativa nesta prova</h3>
                  <div className="flex flex-wrap gap-1.5">{securityChips}</div>
                </Card>
              )}

              {examCheck.errors.length > 0 && (
                <Card className="space-y-2 border-destructive/40 bg-destructive/5 p-5">
                  <h3 className="flex items-center gap-2 text-sm font-medium text-destructive"><AlertTriangle className="h-4 w-4" />Antes de publicar, resolva:</h3>
                  <ul className="list-disc space-y-1 pl-5 text-xs">
                    {examCheck.errors.map((e, i) => (<li key={i}>{e}</li>))}
                  </ul>
                </Card>
              )}
              {examCheck.errors.length === 0 && examCheck.warnings.length > 0 && (
                <Card className="space-y-2 border-warning/40 bg-warning/10 p-5">
                  <h3 className="text-sm font-medium text-warning-ink">Avisos (não impedem a publicação):</h3>
                  <ul className="list-disc space-y-1 pl-5 text-xs">
                    {examCheck.warnings.map((e, i) => (<li key={i}>{e}</li>))}
                  </ul>
                </Card>
              )}

              <div className="flex justify-end">
                <Button onClick={handlePublish} disabled={publishing || !classId || classStudents.length === 0 || examCheck.errors.length > 0}>
                  {publishing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Share2 className="h-4 w-4" />}
                  Publicar prova online
                </Button>
              </div>
            </>
          )}
        </TabsContent>

        {/* ===== CORREÇÃO TAB ===== */}
        <TabsContent value="grading" className="mt-6 space-y-6">
          {!publication ? (
            <Card className="py-16 text-center">
              <Bot className="mx-auto mb-4 h-10 w-10 text-muted-foreground/40" />
              <p className="text-muted-foreground">Publique a prova na aba <strong>Aplicação</strong> para começar a receber respostas.</p>
            </Card>
          ) : sessions.length === 0 ? (
            <Card className="py-16 text-center">
              <Clock className="mx-auto mb-4 h-10 w-10 text-muted-foreground/40" />
              <p className="text-muted-foreground">Nenhuma prova submetida ainda.</p>
              <p className="mt-1 text-xs text-muted-foreground">Código de acesso: <span className="font-mono font-semibold text-foreground">{publication.access_code}</span></p>
            </Card>
          ) : (
            <>
              <div className="flex items-center gap-3">
                <div className="relative max-w-sm flex-1">
                  <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input placeholder="Buscar aluno..." value={gradingSearch} onChange={(e) => setGradingSearch(e.target.value)} className="pl-9" />
                </div>
                <span className="text-xs text-muted-foreground">{sessions.length} {sessions.length === 1 ? "aluno" : "alunos"}</span>
              </div>

              <Card className="space-y-3 p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-heading text-base font-medium">Ajustes de gabarito</h3>
                    <p className="text-xs text-muted-foreground">Gabarito errado? Anule a questão (todos recebem os pontos) ou defina quais respostas valem. As notas de todos são recalculadas.</p>
                  </div>
                  <Button variant="outline" size="sm" onClick={recalcAll}>Recalcular todas as notas</Button>
                </div>
                <div className="divide-y rounded-md border">
                  {questions.filter((q) => q.type === "multiple_choice" || q.type === "true_false" || q.type === "matching").map((q) => {
                    const number = questions.findIndex((x) => x.id === q.id) + 1;
                    const ov = overrides[q.questionId];
                    return (
                      <div key={q.id} className="flex items-center gap-3 px-3 py-2">
                        <span className="w-6 font-mono text-xs text-muted-foreground">{number}</span>
                        <p className="min-w-0 flex-1 truncate text-sm">{q.title}</p>
                        {ov?.mode === "annul" && <StatusBadge tone="warn"><Ban className="h-3 w-3" />Anulada</StatusBadge>}
                        {ov?.mode === "set_correct" && <StatusBadge tone="info">Gabarito: {(ov.correct_letters || []).map((l) => l.toUpperCase()).join(", ")}</StatusBadge>}
                        <Button size="sm" variant="ghost" onClick={() => openAdjust(q)}>Ajustar</Button>
                      </div>
                    );
                  })}
                </div>
              </Card>

              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <div className="space-y-3">
                  <h3 className="label-mono">Avaliações submetidas</h3>
                  <Card className="divide-y overflow-hidden">
                    {filteredSessions.length === 0 && (
                      <p className="p-6 text-center text-sm text-muted-foreground">Nenhum aluno encontrado.</p>
                    )}
                    {filteredSessions.map((s) => {
                      const pct = s.max_score ? Math.round((Number(s.total_score || 0) / Number(s.max_score)) * 100) : 0;
                      const st = sessionStatus(s.status);
                      const name = s.student_name || s.student_email || "Aluno";
                      return (
                        <button
                          type="button"
                          key={s.id}
                          onClick={() => loadStudentAnswers(s.id)}
                          className={`flex w-full items-start gap-3 p-4 text-left transition-colors hover:bg-sunken ${selectedSession === s.id ? "bg-sunken" : ""}`}
                        >
                          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand-soft text-xs font-medium text-brand-text">{initials(name)}</span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <p className="truncate text-sm font-medium">{name}</p>
                              <StatusBadge tone={st.tone}>{st.label}</StatusBadge>
                            </div>
                            {s.student_email && s.student_name && <p className="truncate text-xs text-muted-foreground">{s.student_email}</p>}
                            {s.total_score != null && s.max_score != null && (
                              <div className="mt-2 space-y-1">
                                <div className="flex justify-between text-xs">
                                  <span className="font-mono">Nota {Number(s.total_score).toFixed(1)}/{Number(s.max_score).toFixed(1)}</span>
                                  <span className="font-mono text-muted-foreground">{pct}%</span>
                                </div>
                                <Progress value={pct} className="h-1.5" />
                              </div>
                            )}
                            <p className="mt-2 text-[11px] text-muted-foreground">
                              Início: {new Date(s.started_at).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}
                              {s.finished_at && ` · Fim: ${new Date(s.finished_at).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}`}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </Card>
                </div>

                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="label-mono">Respostas</h3>
                    {selectedAnswers.some((a) => a.grading_status === "ai_graded" && a.ai_score != null) && (
                      <Button size="sm" variant="outline" onClick={approveAiScores}>Confirmar notas da IA</Button>
                    )}
                  </div>
                  {!selectedSession ? (
                    <Card className="p-8 text-center text-sm text-muted-foreground">Selecione um aluno para ver as respostas.</Card>
                  ) : loadingAnswers ? (
                    <div className="flex justify-center py-8"><Loader2 className="h-5 w-5 animate-spin" /></div>
                  ) : selectedAnswers.length === 0 ? (
                    <Card className="p-8 text-center text-sm text-muted-foreground">Nenhuma resposta ainda.</Card>
                  ) : (
                    <Card className="divide-y overflow-hidden">
                      {selectedAnswers.map((a, i) => {
                        const statement = getAnswerStatement(a);
                        const score = Number(a.teacher_score ?? a.ai_score ?? a.points_earned) || 0;
                        const reviewable = a.question_bank?.type === "open_ended" || a.question_bank?.type === "matching";
                        return (
                          <div key={a.id} className="space-y-2 p-4">
                            <div className="flex items-start justify-between gap-3">
                              <p className="text-sm font-medium"><span className="mr-2 font-mono text-xs text-muted-foreground">Q{i + 1}</span>{statement.substring(0, 80)}{statement.length > 80 && "…"}</p>
                              <div className="flex shrink-0 items-center gap-2">
                                <span className="font-mono text-xs font-medium">{a.grading_status === "ai_blind" ? "—" : score}/{Number(a.max_points)}</span>
                                {a.grading_status === "pending" && a.question_bank?.type === "open_ended" && (
                                  <StatusBadge tone="warn">Aguardando</StatusBadge>
                                )}
                                {a.grading_status === "ai_blind" && <StatusBadge tone="warn">Corrigir às cegas</StatusBadge>}
                                {a.grading_status === "ai_assist" && <StatusBadge tone="warn">Aguardando sua revisão</StatusBadge>}
                              </div>
                            </div>
                            <p className="text-xs text-muted-foreground">
                              R: {a.answer_text || (a.answer_json as Record<string, string>)?.selected || "—"}
                            </p>
                            {reviewable && (
                              <Button size="sm" variant="outline" onClick={() => openReview(a)}>
                                <Eye className="h-3.5 w-3.5" />Revisar nota
                              </Button>
                            )}
                          </div>
                        );
                      })}
                    </Card>
                  )}
                </div>
              </div>
            </>
          )}
        </TabsContent>

        {/* ===== ESTATÍSTICAS TAB ===== */}
        <TabsContent value="stats" className="mt-6 space-y-6">
          {finishedSessions.length === 0 ? (
            <Card className="py-16 text-center">
              <BarChart3 className="mx-auto mb-4 h-10 w-10 text-muted-foreground/40" />
              <p className="text-muted-foreground">Nenhuma estatística disponível ainda.</p>
              <p className="mt-1 text-xs text-muted-foreground">As estatísticas aparecerão após os alunos submeterem suas provas.</p>
            </Card>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                <Card className="p-5">
                  <div className="label-mono">Provas finalizadas</div>
                  <div className="mt-3 font-heading text-4xl font-medium tabular-nums">{finishedSessions.length}</div>
                </Card>
                <Card className="p-5">
                  <div className="label-mono">Nota média</div>
                  <div className="mt-3 font-heading text-4xl font-medium tabular-nums">{avgScore.toFixed(1)}%</div>
                </Card>
                <Card className="p-5">
                  <div className="label-mono">Taxa de aprovação (≥60%)</div>
                  <div className="mt-3 font-heading text-4xl font-medium tabular-nums">{passRate.toFixed(1)}%</div>
                </Card>
                <Card className="p-5">
                  <div className="label-mono">Maior taxa de erro</div>
                  <div className="mt-3 font-heading text-4xl font-medium tabular-nums text-destructive">{mostMissed.length > 0 ? `${mostMissed[0].errorRate.toFixed(0)}%` : "—"}</div>
                </Card>
              </div>

              <Card className="p-6">
                <h3 className="mb-4 font-heading text-lg font-medium">Distribuição de notas</h3>
                <ResponsiveContainer width="100%" height={250}>
                  <BarChart data={scoreRanges}>
                    <CartesianGrid strokeDasharray="3 3" className="opacity-30" />
                    <XAxis dataKey="range" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                    <Tooltip />
                    <Bar dataKey="count" name="Alunos" radius={[4, 4, 0, 0]}>
                      {scoreRanges.map((entry, i) => (<Cell key={i} fill={entry.color} />))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </Card>

              <Card className="p-6">
                <h3 className="mb-4 font-heading text-lg font-medium">Desempenho por questão</h3>
                <div className="divide-y">
                  {mostMissed.map((q, i) => (
                    <div key={q.id} className="flex items-center gap-3 py-3">
                      <span className="w-6 font-mono text-xs text-muted-foreground">{i + 1}</span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm">{q.text}</p>
                        <p className="text-xs text-muted-foreground">{q.wrong}/{q.total} erros · Nota média: {q.avgPts.toFixed(1)}/{q.maxPts}</p>
                      </div>
                      <Progress value={100 - q.errorRate} className="h-1.5 w-24" />
                      <StatusBadge tone={q.errorRate > 70 ? "bad" : q.errorRate > 40 ? "warn" : "ok"} className="w-20 justify-center">
                        {q.errorRate.toFixed(0)}% erro
                      </StatusBadge>
                    </div>
                  ))}
                </div>
              </Card>

              <Card className="p-6">
                <h3 className="font-heading text-lg font-medium">Análise de itens</h3>
                <p className="mb-4 mt-1 text-xs text-muted-foreground">
                  <strong>p</strong> = dificuldade (média de pontos obtidos; 0,30 a 0,95 é a faixa aceitável). <strong>D</strong> = discriminação (grupo alto − grupo baixo, 27% de cada ponta; abaixo de 0,15 é fraca e negativa indica problema). <strong>rpb</strong> = correlação do item com o resto da prova. Com menos de {MIN_SAMPLE_DISCRIMINATION} respostas, D e rpb não são calculados. Clique numa questão para ver as alternativas.
                </p>
                <div className="divide-y">
                  {itemStats.map((q) => {
                    const open = openItems.has(q.questionId);
                    const attention = q.flags.filter((f) => f.tone === "bad" || f.tone === "warn");
                    return (
                      <div key={q.questionId} className="py-2.5">
                        <button
                          type="button"
                          className="flex w-full items-center gap-3 text-left"
                          onClick={() => setOpenItems((prev) => { const next = new Set(prev); if (next.has(q.questionId)) next.delete(q.questionId); else next.add(q.questionId); return next; })}
                        >
                          <span className="w-8 font-mono text-xs text-muted-foreground">Q{q.order}</span>
                          <p className="min-w-0 flex-1 truncate text-sm">{q.text}</p>
                          {attention.length > 0 && <StatusBadge tone={attention.some((f) => f.tone === "bad") ? "bad" : "warn"}>{attention.length} alerta{attention.length > 1 ? "s" : ""}</StatusBadge>}
                          <span className="hidden font-mono text-xs tabular-nums text-muted-foreground sm:inline">p {formatIndex(q.p)} · D {formatIndex(q.d)} · rpb {formatIndex(q.rpb)}</span>
                        </button>
                        {open && (
                          <div className="mt-3 space-y-3 pl-11">
                            <p className="text-xs text-muted-foreground">
                              {q.n} resposta(s) · {difficultyLabel(q.p)} · em branco: {q.blank} · grupos: {q.upperN} alto / {q.lowerN} baixo
                            </p>
                            {q.flags.map((f) => (
                              <div key={f.code + f.detail} className="flex items-start gap-2 text-xs">
                                <StatusBadge tone={f.tone === "neutral" ? "neutral" : f.tone}>{f.label}</StatusBadge>
                                <span className="text-muted-foreground">{f.detail}</span>
                              </div>
                            ))}
                            {q.alternatives.length > 0 && (
                              <div className="space-y-1.5">
                                <div className="grid grid-cols-[2rem_1fr_4rem_3.5rem_3.5rem] gap-2 font-mono text-[10px] uppercase text-muted-foreground">
                                  <span /><span>Alternativa</span><span className="text-right">Escolha</span><span className="text-right">Alto</span><span className="text-right">Baixo</span>
                                </div>
                                {q.alternatives.map((a) => (
                                  <div key={a.letter} className="grid grid-cols-[2rem_1fr_4rem_3.5rem_3.5rem] items-center gap-2 text-xs">
                                    <span className={`font-mono font-medium ${a.correct ? "text-success" : ""}`}>{a.letter.toUpperCase()}{a.correct ? " ✓" : ""}</span>
                                    <div className="min-w-0">
                                      <p className="truncate">{a.text}</p>
                                      <Progress value={a.share * 100} className="mt-1 h-1" />
                                    </div>
                                    <span className="text-right tabular-nums">{Math.round(a.share * 100)}% ({a.count})</span>
                                    <span className="text-right tabular-nums">{a.upper}</span>
                                    <span className="text-right tabular-nums">{a.lower}</span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </Card>
            </>
          )}
        </TabsContent>
      </Tabs>

      {/* ===== QUESTION PICKER DIALOG ===== */}
      <Dialog open={pickerOpen} onOpenChange={setPickerOpen}>
        <DialogContent className="max-w-4xl max-h-[80vh] overflow-hidden flex flex-col">
          <DialogHeader>
            <DialogTitle className="font-heading text-xl font-medium">{pickerMode === "single" ? "Selecionar questão" : "Selecionar questões (combinação)"}</DialogTitle>
          </DialogHeader>
          <div className="flex items-center gap-3 mb-4 flex-wrap">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input placeholder="Buscar por texto ou tag..." value={pickerSearch} onChange={(e) => setPickerSearch(e.target.value)} className="pl-9" />
            </div>
            <Select value={pickerTypeFilter} onValueChange={setPickerTypeFilter}>
              <SelectTrigger className="w-[160px] h-9 text-xs"><SelectValue placeholder="Tipo" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos os tipos</SelectItem>
                <SelectItem value="multiple_choice">Múltipla Escolha</SelectItem>
                <SelectItem value="true_false">V ou F</SelectItem>
                <SelectItem value="open_ended">Dissertativa</SelectItem>
                <SelectItem value="matching">Associação</SelectItem>
              </SelectContent>
            </Select>
            <Select value={pickerDiffFilter} onValueChange={setPickerDiffFilter}>
              <SelectTrigger className="w-[130px] h-9 text-xs"><SelectValue placeholder="Dificuldade" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todas</SelectItem>
                <SelectItem value="easy">Fácil</SelectItem>
                <SelectItem value="medium">Média</SelectItem>
                <SelectItem value="hard">Difícil</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="flex-1 overflow-auto">
            {filteredBank.length === 0 ? (
              <p className="text-center text-muted-foreground py-8">Nenhuma questão encontrada no banco.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {filteredBank.map((q) => {
                  const isSelected = selectedBankIds.has(q.id);
                  return (
                    <Card key={q.id} className={`p-3 cursor-pointer transition-all ${isSelected ? "ring-2 ring-primary border-primary" : "hover:border-primary/30"}`} onClick={() => toggleBankSelect(q.id)}>
                      <div className="flex items-center gap-2 mb-2">
                        {typeIcons[q.type]}
                        <Badge variant="outline" className="text-[10px]">{typeLabels[q.type] || q.type}</Badge>
                        {q.reviewStatus === "draft" && <StatusBadge tone="warn">Rascunho</StatusBadge>}
                        {isSelected && <CheckCircle2 className="h-4 w-4 text-success ml-auto" />}
                      </div>
                      <p className="text-xs leading-relaxed line-clamp-5">{q.title}</p>
                      <div className="flex flex-wrap gap-1 mt-2">
                        {q.tags.slice(0, 3).map((t) => (<Badge key={t} variant="outline" className="text-[10px] px-1.5 py-0 truncate max-w-[80px]" title={t}>{t}</Badge>))}
                        {q.tags.length > 3 && <Badge variant="outline" className="text-[10px] px-1.5 py-0" title={q.tags.slice(3).join(", ")}>+{q.tags.length - 3}</Badge>}
                      </div>
                    </Card>
                  );
                })}
              </div>
            )}
          </div>
          <DialogFooter className="mt-4">
            <Button variant="ghost" onClick={() => setPickerOpen(false)}>Voltar</Button>
            <Button disabled={selectedBankIds.size === 0} onClick={addSelectedQuestions}>
              Adicionar {selectedBankIds.size > 0 ? `${selectedBankIds.size} ${selectedBankIds.size === 1 ? "questão" : "questões"}` : ""}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ===== CREATE QUESTION DIALOG ===== */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-heading text-xl font-medium">Criar questão — {createQuestionTypes.find((t) => t.value === createType)?.label}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Enunciado da questão</Label>
              <Textarea value={createTitle} onChange={(e) => setCreateTitle(e.target.value)} placeholder="Digite o enunciado..." rows={4} />
            </div>
            {createType === "multiple_choice" && (
              <div className="space-y-2">
                <Label>Alternativas (marque a correta)</Label>
                {createOptions.map((opt, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="create-correct"
                      checked={createCorrectIdx === i}
                      onChange={() => setCreateCorrectIdx(i)}
                      aria-label={`Alternativa ${String.fromCharCode(65 + i)} é a correta`}
                    />
                    <span className="w-5 font-mono text-xs text-muted-foreground">{String.fromCharCode(65 + i)}</span>
                    <Input value={opt} onChange={(e) => setCreateOptions((prev) => prev.map((x, k) => (k === i ? e.target.value : x)))} placeholder={`Alternativa ${String.fromCharCode(65 + i)}`} />
                  </div>
                ))}
              </div>
            )}
            {createType === "true_false" && (
              <div className="space-y-2">
                <Label>Resposta correta</Label>
                <Select value={createTF} onValueChange={setCreateTF}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="true">Verdadeiro</SelectItem>
                    <SelectItem value="false">Falso</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}
            {createType === "open_ended" && (
              <div className="space-y-2">
                <Label>Resposta esperada / critérios de correção</Label>
                <Textarea value={createExpected} onChange={(e) => setCreateExpected(e.target.value)} placeholder="O que uma boa resposta precisa conter..." rows={3} />
              </div>
            )}
            {createType === "matching" && (
              <div className="space-y-2">
                <Label>Pares (a coluna B é embaralhada para o aluno)</Label>
                {createPairs.map((pair, i) => (
                  <div key={i} className="grid grid-cols-2 gap-2">
                    <Input value={pair.left} onChange={(e) => setCreatePairs((prev) => prev.map((x, k) => (k === i ? { ...x, left: e.target.value } : x)))} placeholder={`Item ${i + 1} (coluna A)`} />
                    <Input value={pair.right} onChange={(e) => setCreatePairs((prev) => prev.map((x, k) => (k === i ? { ...x, right: e.target.value } : x)))} placeholder="Correspondente (coluna B)" />
                  </div>
                ))}
                <Button type="button" variant="ghost" size="sm" onClick={() => setCreatePairs((prev) => [...prev, { left: "", right: "" }])}>+ Adicionar par</Button>
              </div>
            )}
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Dificuldade</Label>
                <Select value={createDifficulty} onValueChange={setCreateDifficulty}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="easy">Fácil</SelectItem>
                    <SelectItem value="medium">Média</SelectItem>
                    <SelectItem value="hard">Difícil</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Taxonomia de Bloom</Label>
                <Select value={createBloom} onValueChange={setCreateBloom}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="remembering">Lembrar</SelectItem>
                    <SelectItem value="understanding">Compreender</SelectItem>
                    <SelectItem value="applying">Aplicar</SelectItem>
                    <SelectItem value="analyzing">Analisar</SelectItem>
                    <SelectItem value="evaluating">Avaliar</SelectItem>
                    <SelectItem value="creating">Criar</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-2">
              <Label>Tags (separadas por vírgula)</Label>
              <Input value={createTags} onChange={(e) => setCreateTags(e.target.value)} placeholder="Ex: Farmacologia, Cardiovascular" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setCreateOpen(false)}>Cancelar</Button>
            <Button onClick={handleCreateQuestion}>Criar e adicionar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ===== AJUSTE DE GABARITO ===== */}
      <Dialog open={!!adjustQ} onOpenChange={(o) => { if (!o) setAdjustQ(null); }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-heading text-xl font-medium">Ajustar gabarito</DialogTitle>
          </DialogHeader>
          {adjustQ && (() => {
            const cj = adjustQ.content_json || {};
            const alts = adjustQ.type === "multiple_choice" ? mcAlternatives(cj) : [];
            const canSetCorrect = adjustQ.type === "multiple_choice" || adjustQ.type === "true_false";
            const toggle = (letter: string) => setAdjustLetters((prev) => (prev.includes(letter) ? prev.filter((l) => l !== letter) : [...prev, letter]));
            return (
              <div className="space-y-4">
                <div className="text-sm leading-relaxed"><RichTextRenderer text={adjustQ.title} /></div>
                <div className="space-y-2">
                  <label className="flex items-center gap-2 text-sm">
                    <input type="radio" checked={adjustMode === "annul"} onChange={() => setAdjustMode("annul")} />
                    Anular a questão: todos os alunos recebem os pontos
                  </label>
                  {canSetCorrect && (
                    <label className="flex items-center gap-2 text-sm">
                      <input type="radio" checked={adjustMode === "set_correct"} onChange={() => setAdjustMode("set_correct")} />
                      Definir quais respostas valem como corretas
                    </label>
                  )}
                </div>
                {adjustMode === "set_correct" && canSetCorrect && (
                  <div className="space-y-1.5 rounded-md border p-3">
                    {adjustQ.type === "multiple_choice" ? (
                      alts.map((a) => (
                        <label key={a.letter} className="flex items-start gap-2 text-sm">
                          <input type="checkbox" className="mt-1" checked={adjustLetters.includes(a.letter)} onChange={() => toggle(a.letter)} />
                          <span><span className="font-mono text-xs">{a.letter.toUpperCase()})</span> {a.text}</span>
                        </label>
                      ))
                    ) : (
                      ["true", "false"].map((v) => (
                        <label key={v} className="flex items-center gap-2 text-sm">
                          <input type="checkbox" checked={adjustLetters.includes(v)} onChange={() => toggle(v)} />
                          {v === "true" ? "Verdadeiro" : "Falso"}
                        </label>
                      ))
                    )}
                  </div>
                )}
                <div className="space-y-1.5">
                  <Label>Motivo (fica registrado)</Label>
                  <Input value={adjustNote} onChange={(e) => setAdjustNote(e.target.value)} placeholder="Ex.: gabarito digitado errado" />
                </div>
              </div>
            );
          })()}
          <DialogFooter>
            {adjustQ && overrides[adjustQ.questionId] && (
              <Button variant="ghost" className="mr-auto text-destructive" onClick={removeAdjust} disabled={adjusting}>Remover ajuste</Button>
            )}
            <Button variant="outline" onClick={() => setAdjustQ(null)} disabled={adjusting}>Cancelar</Button>
            <Button onClick={applyAdjust} disabled={adjusting}>
              {adjusting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Aplicar e recalcular
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={deletePubOpen} onOpenChange={setDeletePubOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Apagar esta aplicação?</AlertDialogTitle>
            <AlertDialogDescription>
              O código de acesso deixa de funcionar e TODAS as respostas e notas dos alunos nesta aplicação são apagadas, sem como desfazer.
              Use isto para limpar um teste seu. Em uma aplicação real, prefira encerrar pelo Monitoramento.
              {sessions.length > 0 && ` Hoje há ${sessions.length} aluno(s) com prova iniciada ou enviada.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={handleDeletePublication} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">Apagar aplicação</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ===== AI QUESTION GENERATOR ===== */}
      <AIQuestionGenerator open={aiOpen} onOpenChange={setAiOpen} onSaveQuestions={handleAISave} />

      {/* ===== REVIEW DIALOG ===== */}
      <ExamAnswerReviewDialog
        open={reviewOpen}
        onOpenChange={setReviewOpen}
        answer={reviewAnswer}
        tab={reviewTab}
        onTabChange={setReviewTab}
        teacherScore={teacherScore}
        onTeacherScoreChange={setTeacherScore}
        teacherFeedback={teacherFeedback}
        onTeacherFeedbackChange={setTeacherFeedback}
        onSave={saveReview}
        onSuggestScore={handleAISuggestScore}
        onSaved={async ({ fechar }) => {
          if (fechar) setReviewOpen(false);
          if (selectedSession) { await loadStudentAnswers(selectedSession); await recalcSessionTotal(selectedSession); }
        }}
      />
    </div>
  );
}
