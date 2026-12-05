import React, { useState, useEffect, useCallback } from "react";
import SystemPromptViewer from "@/components/SystemPromptViewer";
import {
  Library,
  Plus,
  Search,
  Filter,
  GripVertical,
  MoreHorizontal,
  CheckCircle2,
  HelpCircle,
  AlignLeft,
  ArrowLeftRight,
  Sparkles,
  Upload,
  Pencil,
  Copy,
  Trash2,
  X,
  Eye,
  Loader2,
  Stethoscope,
  FileText,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { StatusBadge, type StatusTone } from "@/components/ui/status-badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { AIQuestionGenerator, type GeneratedQuestion } from "@/components/AIQuestionGenerator";
import { useLanguage } from "@/i18n/LanguageContext";
import { Separator } from "@/components/ui/separator";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import RichTextRenderer from "@/components/RichTextRenderer";
import QuestionImageUploader from "@/components/QuestionImageUploader";
import { fetchAllRows } from "@/lib/paginate";
import { validateQuestion, hasErrors } from "@/lib/question-validation";
import { getQuestionUsage, type QuestionUsage } from "@/lib/question-usage";
import { ImagePlus, Code, Sigma, Table as TableIcon } from "lucide-react";

interface QuestionOption {
  text: string;
  isCorrect: boolean;
}

interface Question {
  id: string;
  type: "multiple_choice" | "true_false" | "open_ended" | "matching" | "case_stem";
  title: string;
  tags: string[];
  difficulty: "easy" | "medium" | "hard";
  bloom_level: string;
  created_at: string;
  options?: QuestionOption[];
  explanation?: string;
  answerKey?: string;
  matchingPairs?: { left: string; right: string }[];
  expectedAnswer?: string;
  embedUrl?: string;
  images?: string[];
  parentId?: string | null;
  parentTitle?: string | null;
  /** "draft" = gerada por IA e ainda não aprovada pelo professor. */
  reviewStatus?: string;
  /** Resultado da geração e da auditoria (só o professor vê; não faz parte do que o aluno recebe). */
  generationMeta?: any;
  rubric?: { criterion: string; weight: number; descriptor: string }[];
}

const typeIcons: Record<string, React.ReactNode> = {
  multiple_choice: <CheckCircle2 className="h-4 w-4" />,
  true_false: <HelpCircle className="h-4 w-4" />,
  open_ended: <AlignLeft className="h-4 w-4" />,
  matching: <ArrowLeftRight className="h-4 w-4" />,
  case_stem: <FileText className="h-4 w-4" />,
};

const typeLabels: Record<string, string> = {
  multiple_choice: "Múltipla Escolha",
  true_false: "Verdadeiro/Falso",
  open_ended: "Dissertativa",
  matching: "Associação",
  case_stem: "Caso Clínico",
};

const TYPE_TONE: Record<string, StatusTone> = {
  multiple_choice: "info",
  true_false: "ok",
  open_ended: "accent",
  matching: "brand",
  case_stem: "neutral",
};

const TYPE_TILE: Record<string, string> = {
  multiple_choice: "bg-info-soft text-info",
  true_false: "bg-success-soft text-success",
  open_ended: "bg-warning-soft text-warning-ink",
  matching: "bg-brand-soft text-brand-text",
  case_stem: "bg-muted text-muted-foreground",
};

const DIFF_TONE: Record<string, StatusTone> = { easy: "ok", medium: "warn", hard: "bad" };
const DIFF_LABEL: Record<string, string> = { easy: "Fácil", medium: "Média", hard: "Difícil" };

const difficultyColors: Record<string, string> = {
  easy: "text-success",
  medium: "text-warning",
  hard: "text-destructive",
};

// No more mock data — questions are loaded from the database

/** O que a geração e a auditoria por IA encontraram: só para o professor. */
function GenerationInfo({ meta }: { meta: any }) {
  if (!meta || typeof meta !== "object") return null;
  const audit = meta.audit as { key_check?: string; flaws?: { code: string; note: string }[]; repaired?: boolean; needs_review?: boolean } | null;
  const notes = meta.distractor_notes && typeof meta.distractor_notes === "object" ? Object.entries(meta.distractor_notes as Record<string, string>) : [];
  const dup = meta.duplicate_of as { text?: string } | null;
  if (!audit && notes.length === 0 && !dup) return null;
  return (
    <div className="space-y-2 rounded-lg border border-dashed p-3 text-sm">
      <Label className="text-xs text-muted-foreground uppercase tracking-wider">Geração por IA (só você vê)</Label>
      <div className="flex flex-wrap gap-1.5">
        {audit?.key_check === "agree" && <StatusBadge tone="ok">Gabarito conferido por uma segunda IA</StatusBadge>}
        {audit?.key_check === "disagree" && <StatusBadge tone="bad">A segunda IA chegou em outra resposta</StatusBadge>}
        {audit?.repaired && <StatusBadge tone="info">Reescrita pela auditoria</StatusBadge>}
        {audit?.needs_review && <StatusBadge tone="warn">Pedia revisão atenta</StatusBadge>}
        {meta.edited_after_generation && <StatusBadge tone="neutral">Editada por você</StatusBadge>}
        {!audit && <StatusBadge tone="warn">Sem auditoria</StatusBadge>}
      </div>
      {audit?.flaws && audit.flaws.length > 0 && (
        <ul className="list-disc space-y-0.5 pl-5 text-xs text-muted-foreground">
          {audit.flaws.map((f, i) => (<li key={i}>{f.note}</li>))}
        </ul>
      )}
      {dup?.text && <p className="text-xs text-warning-ink">Parecida com uma questão existente: “{dup.text}”</p>}
      {notes.length > 0 && (
        <details className="text-xs">
          <summary className="cursor-pointer select-none font-medium">Erro típico que cada alternativa errada representa</summary>
          <ul className="mt-1 space-y-0.5">
            {notes.map(([key, note]) => (<li key={key}><span className="font-mono">{key})</span> {note}</li>))}
          </ul>
        </details>
      )}
    </div>
  );
}

function QuestionDetailContent({ question, onApprove }: { question: Question; onApprove?: (id: string) => void }) {
  const letterLabels = ["A", "B", "C", "D", "E", "F", "G", "H"];

  return (
    <div className="space-y-5">
      {/* Header metadata */}
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={question.difficulty} className="text-xs">
          {question.difficulty === "easy" ? "Fácil" : question.difficulty === "medium" ? "Média" : "Difícil"}
        </Badge>
        <Badge variant="outline" className="text-xs gap-1">
          {typeIcons[question.type]}
          {typeLabels[question.type]}
        </Badge>
        <Badge variant="secondary" className="text-xs">{question.bloom_level}</Badge>
        {question.tags.map((tag) => (
          <Badge key={tag} variant="outline" className="text-xs">{tag}</Badge>
        ))}
        {question.reviewStatus === "draft" && <StatusBadge tone="warn">Rascunho</StatusBadge>}
      </div>

      {question.reviewStatus === "draft" && onApprove && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm text-warning-ink">
          <span>Questão gerada por IA, ainda não aprovada. Leia o enunciado e o gabarito; uma prova com rascunho não pode ser publicada.</span>
          <Button size="sm" onClick={() => onApprove(question.id)}>
            <CheckCircle2 className="h-4 w-4 mr-1.5" />Aprovar questão
          </Button>
        </div>
      )}

      <Separator />

      {/* Linked case stem */}
      {question.parentId && question.parentTitle && (
        <div className="rounded-lg border border-primary/30 bg-primary/5 p-3">
          <Label className="text-xs text-primary uppercase tracking-wider flex items-center gap-1">
            <FileText className="h-3.5 w-3.5" /> Caso Clínico Vinculado
          </Label>
          <div className="mt-1.5 text-sm leading-relaxed">
            <RichTextRenderer text={question.parentTitle} />
          </div>
        </div>
      )}

      {/* Question text */}
      <div>
        <Label className="text-xs text-muted-foreground uppercase tracking-wider">
          {question.type === "case_stem" ? "Enunciado do Caso" : "Enunciado"}
        </Label>
        <div className="mt-1.5 text-sm leading-relaxed font-medium">
          <RichTextRenderer text={question.title} />
        </div>
      </div>

      {/* Embed URL */}
      {question.embedUrl && (() => {
        const isImage = /\.(jpg|jpeg|png|gif|webp|svg|bmp)(\?.*)?$/i.test(question.embedUrl!);
        return (
          <div>
            <Label className="text-xs text-muted-foreground uppercase tracking-wider">Conteúdo Incorporado</Label>
            <div className="mt-1.5 rounded-lg border overflow-hidden">
              {isImage ? (
                <img
                  src={question.embedUrl}
                  alt="Imagem da questão"
                  className="w-full h-auto object-contain max-h-60"
                />
              ) : (
                <iframe
                  src={question.embedUrl}
                  className="w-full border-0"
                  style={{ height: '200px' }}
                  title="Conteúdo incorporado"
                  sandbox="allow-scripts allow-same-origin"
                  loading="lazy"
                />
              )}
            </div>
          </div>
        );
      })()}

      {/* Attached images */}
      {question.images && question.images.length > 0 && (
        <div>
          <Label className="text-xs text-muted-foreground uppercase tracking-wider">Imagens Anexadas</Label>
          <div className="mt-2 flex gap-3 flex-wrap">
            {question.images.map((url, i) => (
              <img key={i} src={url} alt={`Imagem ${i + 1}`} className="h-32 w-auto rounded-lg border object-contain max-w-[280px]" />
            ))}
          </div>
        </div>
      )}

      {question.options && question.options.length > 0 && (
        <div>
          <Label className="text-xs text-muted-foreground uppercase tracking-wider">Alternativas</Label>
          <div className="mt-2 space-y-2">
            {question.options.map((opt, i) => (
              <div
                key={i}
                className={`flex items-start gap-3 p-3 rounded-lg border text-sm ${
                  opt.isCorrect
                    ? "border-success/50 bg-success/5"
                    : "border-border bg-muted/30"
                }`}
              >
                <span className={`font-semibold shrink-0 ${opt.isCorrect ? "text-success" : "text-muted-foreground"}`}>
                  {letterLabels[i]})
                </span>
                <span className="flex-1"><RichTextRenderer text={opt.text} /></span>
                {opt.isCorrect && (
                  <CheckCircle2 className="h-4 w-4 text-success shrink-0 mt-0.5" />
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Matching pairs */}
      {question.matchingPairs && question.matchingPairs.length > 0 && (
        <div>
          <Label className="text-xs text-muted-foreground uppercase tracking-wider">Pares de Associação</Label>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <div className="text-xs font-semibold text-muted-foreground uppercase px-3 py-1">Coluna A</div>
            <div className="text-xs font-semibold text-muted-foreground uppercase px-3 py-1">Coluna B</div>
            {question.matchingPairs.map((pair, i) => (
              <>
                <div key={`l-${i}`} className="p-3 rounded-lg border bg-muted/30 text-sm">
                  {i + 1}. {pair.left}
                </div>
                <div key={`r-${i}`} className="p-3 rounded-lg border border-success/30 bg-success/5 text-sm flex items-center gap-2">
                  <ArrowLeftRight className="h-3.5 w-3.5 text-success shrink-0" />
                  {pair.right}
                </div>
              </>
            ))}
          </div>
        </div>
      )}

      {/* Expected answer for open-ended */}
      {question.expectedAnswer && (
        <div>
          <Label className="text-xs text-muted-foreground uppercase tracking-wider">Resposta Esperada</Label>
          <div className="mt-1.5 p-3 rounded-lg border bg-muted/30 text-sm leading-relaxed">
            <RichTextRenderer text={question.expectedAnswer} />
          </div>
        </div>
      )}

      {/* Explanation */}
      {question.explanation && (
        <div>
          <Label className="text-xs text-muted-foreground uppercase tracking-wider">Explicação / Justificativa</Label>
          <div className="mt-1.5 p-3 rounded-lg border border-primary/20 bg-primary/5 text-sm leading-relaxed">
            <RichTextRenderer text={question.explanation} />
          </div>
        </div>
      )}

      {/* Answer Key (Espelho de Resposta) */}
      {question.answerKey && (
        <div>
          <Label className="text-xs text-muted-foreground uppercase tracking-wider">Espelho de Resposta (Feedback ao Aluno)</Label>
          <div className="mt-1.5 p-3 rounded-lg border border-amber-300/40 bg-amber-50/40 dark:bg-amber-900/10 text-sm leading-relaxed">
            <RichTextRenderer text={question.answerKey} />
          </div>
        </div>
      )}

      {question.rubric && question.rubric.length > 0 && (
        <div>
          <Label className="text-xs text-muted-foreground uppercase tracking-wider">Rubrica por critério</Label>
          <ul className="mt-1.5 space-y-1 rounded-lg border bg-muted/30 p-3 text-sm">
            {question.rubric.map((r, i) => (
              <li key={i}>
                <span className="font-mono text-xs text-muted-foreground">{r.weight}%</span> <strong>{r.criterion}</strong>
                {r.descriptor ? <span className="text-muted-foreground"> — {r.descriptor}</span> : null}
              </li>
            ))}
          </ul>
        </div>
      )}

      <GenerationInfo meta={question.generationMeta} />

      {/* Footer info */}
      <Separator />
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>Criada em: {question.created_at}</span>
        <span>ID: {question.id}</span>
      </div>
    </div>
  );
}

export default function QuestionsPage() {
  const { t } = useLanguage();
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [difficultyFilter, setDifficultyFilter] = useState("all");
  // Rascunho (gerada por IA, ainda não revisada) x aprovada
  const [statusFilter, setStatusFilter] = useState("all");
  const [approveAllOpen, setApproveAllOpen] = useState(false);
  const [approving, setApproving] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [loading, setLoading] = useState(true);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [selectedQuestion, setSelectedQuestion] = useState<Question | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  // Uso da questão a excluir (provas e provas já aplicadas), mostrado no diálogo de confirmação
  const [deleteUsage, setDeleteUsage] = useState<QuestionUsage | "loading" | "error" | null>(null);
  // Aviso de nova versão ao editar questão já aplicada
  const [versionPrompt, setVersionPrompt] = useState<{ applied: number; total: number; resolve: (ok: boolean) => void } | null>(null);

  // Manual creation form state
  const [newType, setNewType] = useState("multiple_choice");
  const [newText, setNewText] = useState("");
  const [newDifficulty, setNewDifficulty] = useState("medium");
  const [newBloom, setNewBloom] = useState("understanding");
  const [newTags, setNewTags] = useState("");
  const [newEmbed, setNewEmbed] = useState("");
  const [newParentId, setNewParentId] = useState<string>("none");
  const [newAnswerKey, setNewAnswerKey] = useState("");
  const [saving, setSaving] = useState(false);
  const [newImages, setNewImages] = useState<string[]>([]);
  const [medImageType, setMedImageType] = useState("radiography");
  const [medImageDetails, setMedImageDetails] = useState("");
  const [medImageGenerating, setMedImageGenerating] = useState(false);
  const [medImagePreview, setMedImagePreview] = useState<string | null>(null);
  const [medImagePopoverOpen, setMedImagePopoverOpen] = useState(false);
  const textareaRef = React.useRef<HTMLTextAreaElement>(null);

  // Resposta da questão (alternativas, gabarito, pares, resposta esperada, explicação)
  const [newOptions, setNewOptions] = useState<string[]>(["", "", "", ""]);
  const [newCorrectIdx, setNewCorrectIdx] = useState(0);
  const [newTF, setNewTF] = useState<"true" | "false">("true");
  const [newExpected, setNewExpected] = useState("");
  const [newPairs, setNewPairs] = useState<{ left: string; right: string }[]>([{ left: "", right: "" }, { left: "", right: "" }]);
  const [newExplanation, setNewExplanation] = useState("");

  const insertAtCursor = (template: string) => {
    const ta = textareaRef.current;
    if (!ta) { setNewText(prev => prev + template); return; }
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const before = newText.slice(0, start);
    const after = newText.slice(end);
    setNewText(before + template + after);
    setTimeout(() => { ta.focus(); ta.selectionStart = ta.selectionEnd = start + template.length / 2; }, 50);
  };

  // Converte tabela HTML (Word/Google Docs) ou TSV (Excel) em Markdown GFM ao colar
  const handleTablePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>, setter: (v: string | ((p: string) => string)) => void) => {
    const cd = e.clipboardData;
    if (!cd) return;
    const html = cd.getData("text/html");
    const text = cd.getData("text/plain");

    const cellToMd = (s: string) => s.replace(/\r?\n+/g, " ").replace(/\|/g, "\\|").trim();
    const toGfm = (rows: string[][]) => {
      if (!rows.length || !rows[0].length) return "";
      const cols = Math.max(...rows.map(r => r.length));
      const norm = rows.map(r => { const c = r.slice(); while (c.length < cols) c.push(""); return c.map(cellToMd); });
      const header = norm[0];
      const sep = new Array(cols).fill("---");
      const body = norm.slice(1);
      const fmt = (r: string[]) => "| " + r.join(" | ") + " |";
      return ["", fmt(header), fmt(sep), ...body.map(fmt), ""].join("\n");
    };

    let md = "";
    if (html && /<table[\s>]/i.test(html)) {
      try {
        const doc = new DOMParser().parseFromString(html, "text/html");
        // Substitui cada <table> por um marcador e converte para GFM, preservando o texto ao redor
        const tables = Array.from(doc.querySelectorAll("table"));
        const tableMds: string[] = tables.map(table => {
          const rows: string[][] = [];
          table.querySelectorAll("tr").forEach(tr => {
            const cells: string[] = [];
            tr.querySelectorAll("th,td").forEach(td => cells.push((td.textContent || "").trim()));
            if (cells.length) rows.push(cells);
          });
          return toGfm(rows);
        });
        tables.forEach((table, i) => {
          const marker = doc.createTextNode(`\u0000TBL${i}\u0000`);
          table.replaceWith(marker);
        });
        // Insere quebras de linha em elementos de bloco para preservar parágrafos
        doc.querySelectorAll("p,div,br,li,h1,h2,h3,h4,h5,h6,tr").forEach(el => {
          el.append(doc.createTextNode("\n"));
        });
        let plain = (doc.body.textContent || "").replace(/\r/g, "");
        // Restaura tabelas
        plain = plain.replace(/\u0000TBL(\d+)\u0000/g, (_, i) => "\n" + tableMds[Number(i)] + "\n");
        // Normaliza espaços/linhas em branco excessivas
        md = plain.split("\n").map(l => l.replace(/[ \t]+/g, " ").trimEnd()).join("\n").replace(/\n{3,}/g, "\n\n").trim();
      } catch { /* fallback */ }
    }
    if (!md && text && text.includes("\t")) {
      const lines = text.replace(/\r/g, "").split("\n").filter(l => l.length > 0);
      if (lines.length >= 1 && lines.every(l => l.includes("\t"))) {
        md = toGfm(lines.map(l => l.split("\t")));
      }
    }

    if (md) {
      e.preventDefault();
      const ta = e.currentTarget;
      const start = ta.selectionStart;
      const end = ta.selectionEnd;
      setter(prev => prev.slice(0, start) + md + prev.slice(end));
      setTimeout(() => { ta.focus(); ta.selectionStart = ta.selectionEnd = start + md.length; }, 50);
    }
  };

  const resetForm = () => {
    setNewType("multiple_choice");
    setNewText("");
    setNewDifficulty("medium");
    setNewBloom("understanding");
    setNewTags("");
    setNewEmbed("");
    setNewParentId("none");
    setNewAnswerKey("");
    setNewImages([]);
    setMedImagePreview(null);
    setMedImageDetails("");
    setNewOptions(["", "", "", ""]);
    setNewCorrectIdx(0);
    setNewTF("true");
    setNewExpected("");
    setNewPairs([{ left: "", right: "" }, { left: "", right: "" }]);
    setNewExplanation("");
  };

  // Monta o conteúdo da resposta no mesmo formato que o gerador de IA e a correção automática usam.
  const buildAnswerContent = (): { content?: Record<string, any>; error?: string } => {
    const out: Record<string, any> = {};
    if (newType === "multiple_choice") {
      const filled = newOptions.map((t, i) => ({ t: t.trim(), i })).filter((o) => o.t);
      if (filled.length < 2) return { error: "Preencha pelo menos duas alternativas." };
      if (!newOptions[newCorrectIdx]?.trim()) return { error: "Marque como correta uma alternativa preenchida." };
      const options: Record<string, string> = {};
      let correct = "a";
      filled.forEach((o, n) => {
        const key = String.fromCharCode(97 + n);
        options[key] = o.t;
        if (o.i === newCorrectIdx) correct = key;
      });
      out.options = options;
      out.correct_answer = correct;
    } else if (newType === "true_false") {
      out.options = { a: "Verdadeiro", b: "Falso" };
      out.correct_answer = newTF;
    } else if (newType === "open_ended") {
      out.expected_answer = newExpected.trim() || undefined;
    } else if (newType === "matching") {
      const pairs = newPairs.filter((p) => p.left.trim() && p.right.trim());
      if (pairs.length < 2) return { error: "Informe pelo menos dois pares completos." };
      // A coluna B é embaralhada para não revelar o gabarito pela ordem; correct_matches liga o índice da A ao da B.
      const order = pairs.map((_, i) => i);
      for (let i = order.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [order[i], order[j]] = [order[j], order[i]];
      }
      out.column_a = pairs.map((p) => p.left.trim());
      out.column_b = order.map((i) => pairs[i].right.trim());
      out.correct_matches = Object.fromEntries(pairs.map((_, i) => [String(i), order.indexOf(i)]));
    }
    if (newType !== "case_stem") out.explanation = newExplanation.trim() || undefined;
    return { content: out };
  };

  const handleGenerateMedImage = async () => {
    if (!newText.trim()) {
      toast.error("Digite o enunciado da questão antes de gerar a imagem.");
      return;
    }
    setMedImageGenerating(true);
    setMedImagePreview(null);
    try {
      const { data, error } = await supabase.functions.invoke("generate-medical-image", {
        body: { questionText: newText, imageType: medImageType, details: medImageDetails || undefined },
      });

      if (error) {
        const errorBody = data as { error?: string } | null;
        throw new Error(errorBody?.error || error.message || "Erro ao gerar imagem médica");
      }

      if (data?.error) {
        toast.error(data.error);
        return;
      }
      if (data?.url) {
        setMedImagePreview(data.url);
        toast.success("Imagem gerada! Confirme para adicioná-la à questão.");
      }
    } catch (err: any) {
      toast.error(err.message || "Erro ao gerar imagem médica");
    } finally {
      setMedImageGenerating(false);
    }
  };

  const handleConfirmMedImage = () => {
    if (medImagePreview) {
      setNewImages(prev => [...prev, medImagePreview]);
      setMedImagePreview(null);
      setMedImageDetails("");
      setMedImagePopoverOpen(false);
      toast.success("Imagem adicionada à questão!");
    }
  };

  const openEditQuestion = async (q: Question) => {
    const { data, error } = await supabase
      .from("question_bank")
      .select("type, difficulty, bloom_level, tags, embed_url, content_json, parent_id")
      .eq("id", q.id)
      .single();
    if (error || !data) {
      toast.error("Não foi possível carregar a questão para edição.");
      return;
    }
    const cj: any = data.content_json || {};
    setEditingId(q.id);
    setNewType(data.type || "multiple_choice");
    setNewText(cj.question_text || cj.title || "");
    setNewDifficulty(data.difficulty || "medium");
    setNewBloom(data.bloom_level || "understanding");
    setNewTags((data.tags || []).join(", "));
    setNewEmbed(data.embed_url || "");
    setNewParentId(data.parent_id || "none");
    setNewAnswerKey(cj.answer_key || "");
    setNewImages(Array.isArray(cj.images) ? cj.images : []);
    setMedImagePreview(null);
    setMedImageDetails("");
    setNewExplanation(cj.explanation || "");
    setNewExpected(cj.expected_answer || "");
    if (data.type === "multiple_choice") {
      const entries = cj.options && typeof cj.options === "object" ? Object.entries(cj.options as Record<string, string>) : [];
      const texts = entries.map(([, v]) => String(v));
      while (texts.length < 4) texts.push("");
      setNewOptions(texts);
      const ci = entries.findIndex(([k]) => k === cj.correct_answer);
      setNewCorrectIdx(ci >= 0 ? ci : 0);
    }
    if (data.type === "true_false") {
      const v = String(cj.correct_answer ?? "true").toLowerCase();
      // Questões antigas criadas à mão guardavam "a"/"b" (a = Verdadeiro).
      setNewTF(v === "false" || v === "b" || v === "falso" ? "false" : "true");
    }
    if (data.type === "matching" && Array.isArray(cj.column_a) && Array.isArray(cj.column_b)) {
      const m = cj.correct_matches && typeof cj.correct_matches === "object" ? cj.correct_matches : null;
      setNewPairs(cj.column_a.map((left: string, i: number) => ({ left, right: String(cj.column_b[m && m[String(i)] != null ? Number(m[String(i)]) : i] ?? "") })));
    }
    setCreateOpen(true);
  };

  // D8: o mesmo critério de validade vale para salvar, gerar por IA, importar e publicar a prova.
  const passesValidation = (type: string, content: any): boolean => {
    const issues = validateQuestion(type, content);
    const first = issues.find((i) => i.severity === "error");
    if (first) {
      toast.error(first.message);
      return false;
    }
    for (const w of issues.filter((i) => i.severity === "warning")) toast.warning(w.message);
    return !hasErrors(issues);
  };

  const handleCreateQuestion = async () => {
    if (!newText.trim()) {
      toast.error("Digite o texto da questão.");
      return;
    }
    setSaving(true);
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) { setSaving(false); return; }

    const tags = newTags.split(",").map(t => t.trim()).filter(Boolean);

    const answer = buildAnswerContent();
    if (answer.error) {
      toast.error(answer.error);
      setSaving(false);
      return;
    }

    if (editingId) {
      // Mantém os demais campos do conteúdo e substitui tudo o que pertence à resposta da questão
      const { data: existingRow } = await (supabase.from("question_bank") as any)
        .select("content_json, review_status, generation_meta")
        .eq("id", editingId)
        .single();
      const existing = existingRow as { content_json?: any; review_status?: string; generation_meta?: any } | null;
      const baseCj: any = { ...((existing?.content_json as any) || {}) };
      for (const k of ["alternatives", "options", "correct_answer", "expected_answer", "column_a", "column_b", "correct_matches", "explanation"]) delete baseCj[k];
      const contentJson: any = {
        ...baseCj,
        ...answer.content,
        question_text: newText.trim(),
        images: newImages.length > 0 ? newImages : undefined,
        answer_key: newAnswerKey.trim() || undefined,
      };

      if (!passesValidation(newType, contentJson)) { setSaving(false); return; }

      const parentId = newType === "case_stem" ? null : (newParentId && newParentId !== "none" ? newParentId : null);

      // D5: questão já aplicada não é alterada (mudaria as notas da prova aplicada): vira uma nova versão.
      let usage: QuestionUsage;
      try {
        usage = await getQuestionUsage(editingId);
      } catch {
        setSaving(false);
        toast.error("Não foi possível verificar o uso da questão. Tente de novo.");
        return;
      }

      if (usage.appliedExamIds.length > 0) {
        const ok = await new Promise<boolean>((resolve) =>
          setVersionPrompt({ applied: usage.appliedExamIds.length, total: usage.examIds.length, resolve }),
        );
        setVersionPrompt(null);
        if (!ok) { setSaving(false); return; }

        const { data: created, error: insErr } = await supabase.from("question_bank").insert({
          user_id: userData.user.id,
          type: newType,
          difficulty: newDifficulty,
          bloom_level: newBloom,
          tags,
          embed_url: newEmbed || null,
          content_json: contentJson,
          parent_id: parentId,
          review_status: (existing as any)?.review_status ?? "approved",
          generation_meta: (existing as any)?.generation_meta ?? null,
        } as any).select("id").single();
        if (insErr || !created) {
          setSaving(false);
          toast.error("Não foi possível criar a nova versão da questão.");
          return;
        }

        const { error: markErr } = await supabase.from("question_bank")
          .update({ superseded_by: created.id, deleted_at: new Date().toISOString() } as any)
          .eq("id", editingId);
        if (markErr) {
          await supabase.from("question_bank").delete().eq("id", created.id);
          setSaving(false);
          toast.error("Não foi possível arquivar a versão anterior; nada foi alterado.");
          return;
        }

        // Provas ainda não aplicadas passam a usar a nova versão; as aplicadas ficam com a antiga.
        const pending = usage.examIds.filter((id) => !usage.appliedExamIds.includes(id));
        let repointFailed = false;
        if (pending.length > 0) {
          const { error: repErr } = await supabase.from("exam_questions")
            .update({ question_id: created.id })
            .eq("question_id", editingId)
            .in("exam_id", pending);
          if (repErr) repointFailed = true;
        }
        // Se a questão era um caso clínico, as questões-filhas acompanham a nova versão
        if (newType === "case_stem") {
          await supabase.from("question_bank").update({ parent_id: created.id } as any).eq("parent_id", editingId);
        }

        setSaving(false);
        if (repointFailed) {
          toast.warning("Nova versão criada, mas não foi possível atualizar as provas ainda não aplicadas. Troque a questão nelas manualmente.");
        } else {
          toast.success(
            `Nova versão criada. ${usage.appliedExamIds.length} prova(s) já aplicada(s) mantêm a versão antiga${pending.length > 0 ? `; ${pending.length} prova(s) ainda não aplicada(s) passaram a usar a nova` : ""}.`,
          );
        }
        setEditingId(null);
        resetForm();
        setCreateOpen(false);
        await loadQuestions();
        return;
      }

      const { error } = await supabase.from("question_bank").update({
        type: newType,
        difficulty: newDifficulty,
        bloom_level: newBloom,
        tags,
        embed_url: newEmbed || null,
        content_json: contentJson,
        parent_id: parentId,
      } as any).eq("id", editingId);

      setSaving(false);
      if (error) {
        toast.error("Erro ao salvar alterações.");
        return;
      }
      toast.success("Questão atualizada.");
      setEditingId(null);
      resetForm();
      setCreateOpen(false);
      await loadQuestions();
      return;
    }

    const contentJson: any = { ...answer.content, question_text: newText.trim(), images: newImages.length > 0 ? newImages : undefined, answer_key: newAnswerKey.trim() || undefined };

    if (!passesValidation(newType, contentJson)) { setSaving(false); return; }

    const { error } = await supabase.from("question_bank").insert({
      user_id: userData.user.id,
      type: newType,
      difficulty: newDifficulty,
      bloom_level: newBloom,
      tags,
      embed_url: newEmbed || null,
      content_json: contentJson,
      parent_id: newType === "case_stem" ? null : (newParentId && newParentId !== "none" ? newParentId : null),
    } as any);

    setSaving(false);
    if (error) {
      toast.error("Erro ao criar questão.");
      return;
    }
    toast.success("Questão criada com sucesso!");
    resetForm();
    setCreateOpen(false);
    await loadQuestions();
  };

  const loadQuestions = useCallback(async () => {
    setLoading(true);
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) { setLoading(false); return; }

    // O Supabase corta em 1000 linhas: lê página por página para o banco inteiro aparecer
    let rows: any[] = [];
    try {
      rows = await fetchAllRows<any>((from, to) =>
        supabase
          .from("question_bank")
          .select("id, type, content_json, difficulty, tags, bloom_level, created_at, embed_url, parent_id, review_status, generation_meta")
          .eq("user_id", userData.user.id)
          .is("deleted_at", null)
          .order("created_at", { ascending: false })
          .order("id")
          .range(from, to),
      );
    } catch {
      toast.error("Não foi possível carregar todas as questões. Recarregue a página.");
    }
    const titleById = new Map<string, string>();
    for (const q of rows) {
      const cj = q.content_json as any;
      titleById.set(q.id, cj?.question_text || cj?.title || "Questão");
    }

    setQuestions(
      rows.map((q: any) => {
        const cj = q.content_json as any;
        const options = cj?.options
          ? Object.entries(cj.options).map(([key, val]) => ({
              text: val as string,
              isCorrect:
                q.type === "true_false"
                  ? (String(cj.correct_answer).toLowerCase() === "true" || cj.correct_answer === "a") === (key === "a")
                  : cj.correct_answer === key,
            }))
          : undefined;
        // A coluna B vem embaralhada: o par certo de cada item da A é dado por correct_matches
        const cm = cj?.correct_matches && typeof cj.correct_matches === "object" ? cj.correct_matches : null;
        const matchingPairs = cj?.column_a && cj?.column_b
          ? cj.column_a.map((left: string, i: number) => ({ left, right: cj.column_b[cm && cm[String(i)] != null ? Number(cm[String(i)]) : i] || "" }))
          : undefined;
        return {
          id: q.id,
          type: q.type as Question["type"],
          title: cj?.question_text || cj?.title || "Questão",
          tags: q.tags || [],
          difficulty: q.difficulty as Question["difficulty"],
          bloom_level: q.bloom_level || "",
          created_at: q.created_at?.split("T")[0] || "",
          options,
          explanation: cj?.explanation,
          answerKey: cj?.answer_key,
          matchingPairs,
          expectedAnswer: cj?.expected_answer,
          embedUrl: q.embed_url || undefined,
          images: cj?.images || undefined,
          parentId: q.parent_id || null,
          parentTitle: q.parent_id ? titleById.get(q.parent_id) || null : null,
          reviewStatus: q.review_status || "approved",
          generationMeta: q.generation_meta || undefined,
          rubric: Array.isArray(cj?.rubric) ? cj.rubric : undefined,
        };
      })
    );
    setLoading(false);
  }, []);

  useEffect(() => { loadQuestions(); }, [loadQuestions]);

  // Ao abrir o diálogo de exclusão, descobre em que provas a questão está (e quais já foram aplicadas)
  useEffect(() => {
    if (!deleteId) { setDeleteUsage(null); return; }
    let cancelled = false;
    setDeleteUsage("loading");
    getQuestionUsage(deleteId)
      .then((u) => { if (!cancelled) setDeleteUsage(u); })
      .catch(() => { if (!cancelled) setDeleteUsage("error"); });
    return () => { cancelled = true; };
  }, [deleteId]);

  const handleDeleteQuestion = async (id: string) => {
    const { error } = await supabase.from("question_bank").update({ deleted_at: new Date().toISOString() }).eq("id", id);
    if (error) {
      setDeleteId(null);
      toast.error("Não foi possível mover a questão para a lixeira.");
      return;
    }
    setQuestions((prev) => prev.filter((q) => q.id !== id));
    setDeleteId(null);
    toast.success("Questão movida para a lixeira.");
  };

  const handleDuplicateQuestion = async (q: Question) => {
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return;
    // Fetch original content_json
    const { data: origRow } = await (supabase.from("question_bank") as any).select("content_json, type, difficulty, tags, bloom_level, parent_id, embed_url, review_status, generation_meta").eq("id", q.id).single();
    const orig = origRow as any;
    if (!orig) { toast.error("Não foi possível ler a questão original."); return; }
    // A cópia leva "(cópia)" no início do enunciado para não se confundir com a original
    const cj: any = { ...((orig.content_json as any) || {}) };
    if (typeof cj.question_text === "string") cj.question_text = `(cópia) ${cj.question_text}`;
    else if (typeof cj.title === "string") cj.title = `(cópia) ${cj.title}`;
    const { error } = await supabase.from("question_bank").insert({
      user_id: userData.user.id,
      type: orig.type,
      difficulty: orig.difficulty,
      tags: orig.tags,
      bloom_level: orig.bloom_level,
      content_json: cj,
      parent_id: (orig as any).parent_id ?? null,
      embed_url: (orig as any).embed_url ?? null,
      review_status: (orig as any).review_status ?? "approved",
      generation_meta: (orig as any).generation_meta ?? null,
    } as any);
    if (error) {
      toast.error("Não foi possível duplicar a questão.");
      return;
    }
    toast.success("Questão duplicada.");
    loadQuestions();
  };

  // Aprova questões em rascunho depois da revisão do professor
  const approveQuestions = async (ids: string[]) => {
    if (ids.length === 0) return;
    setApproving(true);
    let failed = 0;
    const done: string[] = [];
    for (let i = 0; i < ids.length; i += 100) {
      const batch = ids.slice(i, i + 100);
      const { error } = await supabase.from("question_bank").update({ review_status: "approved" } as any).in("id", batch);
      if (error) failed += batch.length;
      else done.push(...batch);
    }
    setApproving(false);
    setApproveAllOpen(false);
    if (done.length > 0) {
      const set = new Set(done);
      setQuestions((prev) => prev.map((q) => (set.has(q.id) ? { ...q, reviewStatus: "approved" } : q)));
      setSelectedQuestion((cur) => (cur && set.has(cur.id) ? { ...cur, reviewStatus: "approved" } : cur));
    }
    if (failed > 0) toast.error(`${failed} questão(ões) não puderam ser aprovadas. Tente de novo.`);
    else toast.success(done.length === 1 ? "Questão aprovada." : `${done.length} questões aprovadas.`);
  };

  const handleAISave = async () => {
    // AI questions are already saved to DB by the AIQuestionGenerator component
    await loadQuestions();
  };

  const filtered = questions.filter((q) => {
    const matchSearch =
      q.title.toLowerCase().includes(search.toLowerCase()) ||
      q.tags.some((t) => t.toLowerCase().includes(search.toLowerCase()));
    const matchType = typeFilter === "all" || q.type === typeFilter;
    const matchDiff = difficultyFilter === "all" || q.difficulty === difficultyFilter;
    const matchStatus = statusFilter === "all" || (q.reviewStatus || "approved") === statusFilter;
    return matchSearch && matchType && matchDiff && matchStatus;
  });
  const draftCount = questions.filter((q) => q.reviewStatus === "draft").length;
  const filteredDrafts = filtered.filter((q) => q.reviewStatus === "draft");

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-6">
        <div>
          <p className="eyebrow mb-2.5">Avaliar</p>
          <h1 className="font-heading text-[2rem] font-medium leading-[1.1]">{t("questions_title")}</h1>
          <p className="mt-2 max-w-[62ch] text-sm text-muted-foreground">
            {questions.length} {t("questions_subtitle")}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <SystemPromptViewer toolKey="questions" />
          <Button variant="outline" asChild>
            <Link to="/lms-integration"><Upload className="h-4 w-4 mr-2" />Importar arquivo</Link>
          </Button>
          <Button variant="outline" onClick={() => setAiOpen(true)}>
            <Sparkles className="h-4 w-4 mr-2" />
            {t("questions_generate_ai")}
          </Button>
          <Dialog open={createOpen} onOpenChange={(open) => { setCreateOpen(open); if (!open) { setEditingId(null); resetForm(); } }}>
            <DialogTrigger asChild>
              <Button>
                <Plus className="h-4 w-4 mr-2" />
                {t("questions_new")}
              </Button>
            </DialogTrigger>
            <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
              <DialogHeader>
                <DialogTitle>{editingId ? "Editar Questão" : t("questions_create_title")}</DialogTitle>
              </DialogHeader>
              <Tabs defaultValue="manual" className="mt-2">
                <TabsList className="w-full">
                  <TabsTrigger value="manual" className="flex-1">Criação Manual</TabsTrigger>
                  <TabsTrigger value="import" className="flex-1">Importar de arquivo</TabsTrigger>
                </TabsList>
                <TabsContent value="manual" className="space-y-4 pt-2">
                  <div className="space-y-2">
                    <Label>Tipo de Questão</Label>
                    <Select value={newType} onValueChange={setNewType}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="multiple_choice">Múltipla Escolha</SelectItem>
                        <SelectItem value="true_false">Verdadeiro / Falso</SelectItem>
                        <SelectItem value="open_ended">Dissertativa</SelectItem>
                        <SelectItem value="matching">Associação de Colunas</SelectItem>
                        <SelectItem value="case_stem">Caso Clínico (enunciado base)</SelectItem>
                      </SelectContent>
                    </Select>
                    {newType === "case_stem" && (
                      <p className="text-[11px] text-muted-foreground">
                        Um Caso Clínico é apenas um texto-base (sem alternativas). Depois, vincule outras questões a ele para que compartilhem este enunciado.
                      </p>
                    )}
                  </div>

                  {/* Linkar a um caso clínico existente (quando não é case_stem) */}
                  {newType !== "case_stem" && questions.some(q => q.type === "case_stem") && (
                    <div className="space-y-2">
                      <Label className="flex items-center gap-1.5">
                        <FileText className="h-3.5 w-3.5" /> Vincular a um Caso Clínico (opcional)
                      </Label>
                      <Select value={newParentId} onValueChange={setNewParentId}>
                        <SelectTrigger><SelectValue placeholder="Nenhum" /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">Nenhum</SelectItem>
                          {questions.filter(q => q.type === "case_stem").map(q => (
                            <SelectItem key={q.id} value={q.id}>
                              {q.title.length > 80 ? q.title.slice(0, 80) + "…" : q.title}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  )}
                  <div className="space-y-2">
                    <Label>Texto da Questão</Label>
                    <div className="flex items-center gap-1 mb-1">
                      <Button type="button" variant="outline" size="sm" className="h-7 px-2 text-xs gap-1" onClick={() => insertAtCursor("$$  $$")} title="Inserir expressão matemática">
                        <Sigma className="h-3.5 w-3.5" /> LaTeX
                      </Button>
                      <Button type="button" variant="outline" size="sm" className="h-7 px-2 text-xs gap-1" onClick={() => insertAtCursor("```\n\n```")} title="Inserir bloco de código">
                        <Code className="h-3.5 w-3.5" /> Código
                      </Button>
                      <Button type="button" variant="outline" size="sm" className="h-7 px-2 text-xs gap-1" onClick={() => insertAtCursor("\n| Coluna 1 | Coluna 2 | Coluna 3 |\n| --- | --- | --- |\n| valor | valor | valor |\n| valor | valor | valor |\n")} title="Inserir tabela formatada">
                        <TableIcon className="h-3.5 w-3.5" /> Tabela
                      </Button>
                    </div>
                    <Textarea ref={textareaRef} placeholder="Digite a questão... Use $...$ para LaTeX, ```lang...``` para código, e | col | col | para tabelas (formato Markdown GFM). Você também pode colar tabelas direto do Word/Excel/Google Docs." rows={6} value={newText} onChange={(e) => setNewText(e.target.value)} onPaste={(e) => handleTablePaste(e, setNewText)} />
                    <div className="flex items-start gap-2">
                      <div className="flex-1">
                        <QuestionImageUploader images={newImages} onChange={setNewImages} />
                      </div>
                      <Popover open={medImagePopoverOpen} onOpenChange={setMedImagePopoverOpen}>
                        <PopoverTrigger asChild>
                          <Button type="button" variant="outline" size="sm" className="gap-1.5 shrink-0">
                            <Stethoscope className="h-4 w-4" />
                            <Sparkles className="h-3 w-3 text-secondary" />
                            Gerar Imagem Médica
                          </Button>
                        </PopoverTrigger>
                        <PopoverContent className="w-80 p-4" align="end">
                          <div className="space-y-3">
                            <div className="flex items-center gap-2 mb-1">
                              <Stethoscope className="h-4 w-4 text-primary" />
                              <span className="font-semibold text-sm">Gerador de Imagem Médica por IA</span>
                            </div>
                            <div className="space-y-1.5">
                              <Label className="text-xs">Tipo de Imagem</Label>
                              <Select value={medImageType} onValueChange={setMedImageType}>
                                <SelectTrigger className="h-8 text-xs">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="radiography">Radiografia (Raio-X)</SelectItem>
                                  <SelectItem value="ct">Tomografia (TC)</SelectItem>
                                  <SelectItem value="mri">Ressonância Magnética (RM)</SelectItem>
                                  <SelectItem value="histology">Lâmina Histopatológica</SelectItem>
                                  <SelectItem value="ecg">Eletrocardiograma (ECG)</SelectItem>
                                  <SelectItem value="ultrasound">Ultrassonografia</SelectItem>
                                </SelectContent>
                              </Select>
                            </div>
                            <div className="space-y-1.5">
                              <Label className="text-xs">Detalhes adicionais (opcional)</Label>
                              <Input
                                className="h-8 text-xs"
                                placeholder="Ex: pneumotórax à direita, fratura de fêmur..."
                                value={medImageDetails}
                                onChange={(e) => setMedImageDetails(e.target.value)}
                              />
                            </div>
                            {medImagePreview && (
                              <div className="space-y-2">
                                <Label className="text-xs text-muted-foreground">Pré-visualização:</Label>
                                <img src={medImagePreview} alt="Imagem médica gerada" className="w-full rounded-lg border object-contain max-h-48" />
                                <Button type="button" size="sm" className="w-full gap-1" onClick={handleConfirmMedImage}>
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  Adicionar à Questão
                                </Button>
                              </div>
                            )}
                            {!medImagePreview && (
                              <Button
                                type="button"
                                size="sm"
                                className="w-full gap-1.5"
                                onClick={handleGenerateMedImage}
                                disabled={medImageGenerating || !newText.trim()}
                              >
                                {medImageGenerating ? (
                                  <><Loader2 className="h-3.5 w-3.5 animate-spin" /> Gerando...</>
                                ) : (
                                  <><Sparkles className="h-3.5 w-3.5" /> Gerar Imagem</>
                                )}
                              </Button>
                            )}
                            {!newText.trim() && !medImageGenerating && (
                              <p className="text-[10px] text-muted-foreground">Digite o enunciado da questão primeiro.</p>
                            )}
                          </div>
                        </PopoverContent>
                      </Popover>
                    </div>
                  </div>

                  {newType === "multiple_choice" && (
                    <div className="space-y-2">
                      <Label>Alternativas (marque a correta)</Label>
                      <div className="space-y-2">
                        {newOptions.map((opt, i) => (
                          <div key={i} className="flex items-center gap-2">
                            <input
                              type="radio"
                              name="correct-option"
                              checked={newCorrectIdx === i}
                              onChange={() => setNewCorrectIdx(i)}
                              className="h-4 w-4 accent-[hsl(var(--primary))]"
                              aria-label={`Alternativa ${String.fromCharCode(65 + i)} é a correta`}
                            />
                            <span className="w-5 text-sm font-semibold text-muted-foreground">{String.fromCharCode(65 + i)})</span>
                            <Input
                              value={opt}
                              onChange={(e) => setNewOptions((prev) => prev.map((o, j) => (j === i ? e.target.value : o)))}
                              placeholder={`Texto da alternativa ${String.fromCharCode(65 + i)}`}
                            />
                            {newOptions.length > 2 && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 shrink-0"
                                aria-label="Remover alternativa"
                                onClick={() => {
                                  setNewOptions((prev) => prev.filter((_, j) => j !== i));
                                  setNewCorrectIdx((c) => (c === i ? 0 : c > i ? c - 1 : c));
                                }}
                              >
                                <X className="h-4 w-4" />
                              </Button>
                            )}
                          </div>
                        ))}
                      </div>
                      {newOptions.length < 6 && (
                        <Button type="button" variant="outline" size="sm" className="gap-1" onClick={() => setNewOptions((prev) => [...prev, ""])}>
                          <Plus className="h-3.5 w-3.5" /> Alternativa
                        </Button>
                      )}
                    </div>
                  )}

                  {newType === "true_false" && (
                    <div className="space-y-2">
                      <Label>Resposta correta</Label>
                      <div className="flex gap-2">
                        <Button type="button" variant={newTF === "true" ? "default" : "outline"} size="sm" onClick={() => setNewTF("true")}>Verdadeiro</Button>
                        <Button type="button" variant={newTF === "false" ? "default" : "outline"} size="sm" onClick={() => setNewTF("false")}>Falso</Button>
                      </div>
                    </div>
                  )}

                  {newType === "open_ended" && (
                    <div className="space-y-2">
                      <Label>Resposta esperada (opcional)</Label>
                      <Textarea
                        value={newExpected}
                        onChange={(e) => setNewExpected(e.target.value)}
                        rows={3}
                        placeholder="Pontos que uma boa resposta deve conter. Serve de referência na correção."
                      />
                    </div>
                  )}

                  {newType === "matching" && (
                    <div className="space-y-2">
                      <Label>Pares de associação</Label>
                      <p className="text-[11px] text-muted-foreground">
                        Escreva cada item da coluna A com o seu par correto. A ordem da coluna B é embaralhada para o aluno.
                      </p>
                      <div className="space-y-2">
                        {newPairs.map((p, i) => (
                          <div key={i} className="flex items-center gap-2">
                            <span className="w-5 text-sm font-semibold text-muted-foreground">{i + 1}.</span>
                            <Input
                              value={p.left}
                              onChange={(e) => setNewPairs((prev) => prev.map((x, j) => (j === i ? { ...x, left: e.target.value } : x)))}
                              placeholder="Item da coluna A"
                            />
                            <ArrowLeftRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                            <Input
                              value={p.right}
                              onChange={(e) => setNewPairs((prev) => prev.map((x, j) => (j === i ? { ...x, right: e.target.value } : x)))}
                              placeholder="Par correto"
                            />
                            {newPairs.length > 2 && (
                              <Button type="button" variant="ghost" size="icon" className="h-8 w-8 shrink-0" aria-label="Remover par" onClick={() => setNewPairs((prev) => prev.filter((_, j) => j !== i))}>
                                <X className="h-4 w-4" />
                              </Button>
                            )}
                          </div>
                        ))}
                      </div>
                      {newPairs.length < 8 && (
                        <Button type="button" variant="outline" size="sm" className="gap-1" onClick={() => setNewPairs((prev) => [...prev, { left: "", right: "" }])}>
                          <Plus className="h-3.5 w-3.5" /> Par
                        </Button>
                      )}
                    </div>
                  )}

                  {newType !== "case_stem" && (
                    <div className="space-y-2">
                      <Label>Explicação / justificativa (opcional)</Label>
                      <Textarea
                        value={newExplanation}
                        onChange={(e) => setNewExplanation(e.target.value)}
                        rows={2}
                        placeholder="Por que esta é a resposta correta."
                      />
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label>Dificuldade</Label>
                      <Select value={newDifficulty} onValueChange={setNewDifficulty}>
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
                      <Select value={newBloom} onValueChange={setNewBloom}>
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
                    <Input placeholder="Ex: Farmacologia, Cardiovascular" value={newTags} onChange={(e) => setNewTags(e.target.value)} />
                  </div>
                  <div className="space-y-2">
                    <Label>URL de Embed (opcional)</Label>
                    <Input placeholder="https://... (visualizador molecular, simulação, etc.)" value={newEmbed} onChange={(e) => setNewEmbed(e.target.value)} />
                    <p className="text-[11px] text-muted-foreground">
                      Incorpore ferramentas externas na versão digital da questão via iframe.
                    </p>
                  </div>
                  {newType !== "case_stem" && (
                    <div className="space-y-2">
                      <Label>Espelho de Resposta (opcional)</Label>
                      <Textarea
                        placeholder="Descreva a resposta ideal / pontos esperados. Será exibido ao aluno como feedback após responder."
                        value={newAnswerKey}
                        onChange={(e) => setNewAnswerKey(e.target.value)}
                        rows={4}
                      />
                      <p className="text-[11px] text-muted-foreground">
                        Este texto será mostrado ao aluno como feedback após a entrega da prova.
                      </p>
                    </div>
                  )}
                </TabsContent>
                <TabsContent value="import" className="space-y-4 pt-2">
                  <div className="border-2 border-dashed rounded-lg p-8 text-center">
                    <Upload className="h-8 w-8 mx-auto text-muted-foreground mb-3" />
                    <p className="text-sm font-medium">Importe questões de Moodle XML, QTI ou CSV</p>
                    <p className="text-xs text-muted-foreground mt-1">
                      A importação em arquivo fica em Integração LMS.
                    </p>
                    <Button variant="outline" size="sm" className="mt-4" asChild>
                      <Link to="/lms-integration">Abrir Integração LMS</Link>
                    </Button>
                  </div>
                </TabsContent>
              </Tabs>
              <DialogFooter>
                <Button variant="outline" onClick={() => { resetForm(); setEditingId(null); setCreateOpen(false); }}>{t("cancel")}</Button>
                <Button onClick={handleCreateQuestion} disabled={saving}>{saving ? "Salvando..." : (editingId ? "Salvar Alterações" : t("questions_new"))}</Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      {/* Filters */}
      <div className="flex items-center gap-3 flex-wrap">
        <div className="relative flex-1 min-w-[240px] max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder={t("questions_search")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>
        <Select value={difficultyFilter} onValueChange={setDifficultyFilter}>
          <SelectTrigger className="w-[160px]">
            <SelectValue placeholder="Dificuldade" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("questions_all_difficulties")}</SelectItem>
            <SelectItem value="easy">{t("questions_easy")}</SelectItem>
            <SelectItem value="medium">{t("questions_medium")}</SelectItem>
            <SelectItem value="hard">{t("questions_hard")}</SelectItem>
          </SelectContent>
        </Select>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-[170px]" aria-label="Situação da questão">
            <SelectValue placeholder="Situação" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todas as situações</SelectItem>
            <SelectItem value="draft">Rascunho{draftCount > 0 ? ` (${draftCount})` : ""}</SelectItem>
            <SelectItem value="approved">Aprovadas</SelectItem>
          </SelectContent>
        </Select>
        {filteredDrafts.length > 0 && (
          <Button size="sm" variant="outline" onClick={() => setApproveAllOpen(true)}>
            <CheckCircle2 className="h-4 w-4 mr-1.5" />Aprovar {filteredDrafts.length} {filteredDrafts.length === 1 ? "rascunho" : "rascunhos"}
          </Button>
        )}
        <span className="ml-auto text-xs text-muted-foreground">Ordenado por mais recentes</span>
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label="Tipo de questão">
        {[{ value: "all", label: "Todos" }, ...Object.entries(typeLabels).map(([value, label]) => ({ value, label }))].map((c) => {
          const n = c.value === "all" ? questions.length : questions.filter((q) => q.type === c.value).length;
          const on = typeFilter === c.value;
          return (
            <Button key={c.value} size="sm" variant={on ? "default" : "outline"} aria-pressed={on} onClick={() => setTypeFilter(c.value)}>
              {c.label}<span className={`ml-1.5 font-mono text-xs ${on ? "opacity-80" : "text-muted-foreground"}`}>{n}</span>
            </Button>
          );
        })}
      </div>

      {/* Question List */}
      <div className="space-y-3">
        {filtered.map((q) => (
          <Card
            key={q.id}
            className={`group cursor-pointer px-5 py-4 transition-shadow hover:shadow-elev-2 ${q.type === "case_stem" ? "bg-brand-soft/60" : ""}`}
            onClick={() => setSelectedQuestion(q)}
          >
            <div className="flex items-start gap-4">
              <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${TYPE_TILE[q.type] || "bg-muted text-muted-foreground"}`}>
                {typeIcons[q.type]}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium leading-relaxed">{q.title}</p>
                {q.parentId && q.parentTitle && (
                  <p className="mt-1 flex items-center gap-1 truncate text-[11px] text-primary">
                    <FileText className="h-3 w-3 shrink-0" />
                    <span className="truncate">Caso: {q.parentTitle}</span>
                  </p>
                )}
                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                  {q.reviewStatus === "draft" && <StatusBadge tone="warn">Rascunho</StatusBadge>}
                  <StatusBadge tone={TYPE_TONE[q.type] || "neutral"}>{typeLabels[q.type]}</StatusBadge>
                  {q.type !== "case_stem" && (
                    <StatusBadge tone={DIFF_TONE[q.difficulty] || "neutral"}>{DIFF_LABEL[q.difficulty] || q.difficulty}</StatusBadge>
                  )}
                  {q.type !== "case_stem" && q.bloom_level && <StatusBadge>{q.bloom_level}</StatusBadge>}
                  {q.tags.map((tag) => (
                    <StatusBadge key={tag}>{tag}</StatusBadge>
                  ))}
                  {q.images && q.images.length > 0 && <StatusBadge>{q.images.length} {q.images.length === 1 ? "imagem" : "imagens"}</StatusBadge>}
                  {q.created_at && <span className="ml-1 text-xs text-muted-foreground">{q.created_at.split("-").reverse().slice(0, 2).join("/")}</span>}
                </div>
              </div>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="shrink-0 opacity-60 transition-opacity group-hover:opacity-100"
                    aria-label="Mais ações"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <MoreHorizontal className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={(e) => { e.stopPropagation(); setSelectedQuestion(q); }}>
                    <Eye className="h-4 w-4 mr-2" />
                    Ver Detalhes
                  </DropdownMenuItem>
                  {q.reviewStatus === "draft" && (
                    <DropdownMenuItem onClick={(e) => { e.stopPropagation(); approveQuestions([q.id]); }}>
                      <CheckCircle2 className="h-4 w-4 mr-2" />
                      Aprovar
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem onClick={(e) => { e.stopPropagation(); openEditQuestion(q); }}>
                    <Pencil className="h-4 w-4 mr-2" />
                    {t("questions_edit")}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={(e) => { e.stopPropagation(); handleDuplicateQuestion(q); }}>
                    <Copy className="h-4 w-4 mr-2" />
                    {t("questions_duplicate")}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={(e) => { e.stopPropagation(); setDeleteId(q.id); }}>
                    <Trash2 className="h-4 w-4 mr-2" />
                    {t("questions_delete")}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </Card>
        ))}
        {filtered.length === 0 && (
          <div className="text-center py-16 text-muted-foreground">
            <Library className="h-16 w-16 mx-auto mb-4 opacity-30" />
            <p className="font-heading text-xl font-medium text-foreground">{t("questions_none_found")}</p>
            <p className="text-sm mt-1 mb-5">{questions.length === 0 ? t("empty_questions_hint") : t("questions_adjust_filters")}</p>
            {questions.length === 0 && (
              <div className="flex items-center justify-center gap-3">
                <Button variant="outline" onClick={() => setAiOpen(true)}>
                  <Sparkles className="h-4 w-4 mr-2" />
                  {t("questions_generate_ai")}
                </Button>
                <Button onClick={() => setCreateOpen(true)}>
                  <Plus className="h-4 w-4 mr-2" />
                  {t("questions_new")}
                </Button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Question Detail Dialog */}
      <Dialog open={!!selectedQuestion} onOpenChange={(open) => !open && setSelectedQuestion(null)}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 font-heading text-xl font-medium">
              <Eye className="h-5 w-5 text-primary" />
              Detalhes da questão
            </DialogTitle>
          </DialogHeader>
          {selectedQuestion && <QuestionDetailContent question={selectedQuestion} onApprove={(id) => approveQuestions([id])} />}
        </DialogContent>
      </Dialog>

      {/* AI Generator Dialog */}
      <AIQuestionGenerator open={aiOpen} onOpenChange={setAiOpen} onSaveQuestions={handleAISave} />

      {/* Aprovar rascunhos */}
      <AlertDialog open={approveAllOpen} onOpenChange={setApproveAllOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Aprovar {filteredDrafts.length} {filteredDrafts.length === 1 ? "rascunho" : "rascunhos"}?</AlertDialogTitle>
            <AlertDialogDescription>
              Aprovar diz que você leu cada enunciado, alternativa e gabarito. Questões geradas por IA podem ter erro factual ou de redação,
              então só aprove em lote o que você realmente revisou. Depois de aprovadas, elas podem entrar em provas publicadas.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={approving}>Cancelar</AlertDialogCancel>
            <AlertDialogAction disabled={approving} onClick={(e) => { e.preventDefault(); approveQuestions(filteredDrafts.map((q) => q.id)); }}>
              {approving ? "Aprovando..." : "Aprovar"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete Confirmation */}
      <AlertDialog open={!!deleteId} onOpenChange={(open) => !open && setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("questions_delete_title")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("questions_delete_desc")}
              {deleteUsage === "loading" && <span className="mt-2 block text-xs">Verificando em quais provas a questão é usada…</span>}
              {deleteUsage === "error" && <span className="mt-2 block text-xs">Não foi possível verificar em quais provas a questão é usada.</span>}
              {deleteUsage && typeof deleteUsage === "object" && deleteUsage.examIds.length > 0 && (
                <span className="mt-2 block rounded-md border border-warning/40 bg-warning/10 p-2 text-xs text-warning-ink">
                  Esta questão é usada em {deleteUsage.examIds.length} prova(s), {deleteUsage.appliedExamIds.length} já aplicada(s) a alunos.
                  Ela vai para a lixeira e continua nas provas aplicadas, mas só poderá ser apagada de vez se nenhuma prova iniciada a usar.
                </span>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={() => deleteId && handleDeleteQuestion(deleteId)}>
              {t("questions_delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Nova versão de questão já aplicada */}
      <AlertDialog open={!!versionPrompt} onOpenChange={(open) => { if (!open && versionPrompt) { versionPrompt.resolve(false); setVersionPrompt(null); } }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Esta questão já foi aplicada</AlertDialogTitle>
            <AlertDialogDescription>
              Ela está em {versionPrompt?.total} prova(s), {versionPrompt?.applied} já iniciada(s) por alunos. Para não alterar as notas da prova aplicada,
              será criada uma nova versão com as suas mudanças. As provas ainda não aplicadas passam a usar a nova versão; a versão antiga sai do banco e continua nas provas aplicadas.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => { versionPrompt?.resolve(false); setVersionPrompt(null); }}>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => { versionPrompt?.resolve(true); }}>Criar nova versão</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
