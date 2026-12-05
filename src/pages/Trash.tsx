import { useState, useEffect } from "react";
import {
  Trash2,
  RotateCcw,
  AlertTriangle,
  Library,
  FileEdit,
  GraduationCap,
  X,
  Loader2,
  Eye,
  ClipboardList,
  Stethoscope,
  Gavel,
  HeartPulse,
  UserRound,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsListLine, TabsTriggerLine } from "@/components/ui/tabs";
import { PageHeader } from "@/components/ui/page-header";
import { StatusBadge } from "@/components/ui/status-badge";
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
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows, chunk } from "@/lib/paginate";
import { getQuestionUsage, getQuestionsUsage, isExamLockedError, type QuestionUsage } from "@/lib/question-usage";

type TrashType = "question" | "exam" | "class" | "sct" | "kfe" | "sjt" | "progress_test" | "observation" | "osce" | "mock_trial" | "sim_anamnese" | "sim_soap" | "sim_reconciliation" | "sim_documentation" | "sim_medicine" | "sim_nursing" | "sim_dentistry" | "sim_nutrition" | "sim_physiotherapy" | "sim_biomedicine" | "custom_vp";

// Formulários e módulos com exclusão em lixeira (colunas deleted_at e title). Cada um fica na aba do seu grupo.
const SIMPLE_TYPES: { type: TrashType; table: string; label: string; group: "form" | "osce" | "mock_trial" | "sim" | "vp"; titleCol?: string }[] = [
  { type: "sct", table: "sct_exams", label: "SCT", group: "form" },
  { type: "kfe", table: "kfe_exams", label: "KFE", group: "form" },
  { type: "sjt", table: "sjt_exams", label: "SJT", group: "form" },
  { type: "progress_test", table: "progress_tests", label: "Progress Test", group: "form" },
  { type: "observation", table: "clinical_observations", label: "Mini-CEX / DOPS", group: "form" },
  { type: "osce", table: "osce_exams", label: "OSCE", group: "osce" },
  { type: "mock_trial", table: "mock_trials", label: "Júri Simulado", group: "mock_trial" },
  { type: "sim_anamnese", table: "simulation_rooms", label: "Simulação · Anamnese", group: "sim" },
  { type: "sim_soap", table: "soap_rooms", label: "Simulação · SOAP", group: "sim" },
  { type: "sim_reconciliation", table: "reconciliation_rooms", label: "Simulação · Reconciliação", group: "sim" },
  { type: "sim_documentation", table: "documentation_rooms", label: "Simulação · Documentação", group: "sim" },
  { type: "sim_medicine", table: "medicine_rooms", label: "Simulação · Medicina", group: "sim" },
  { type: "sim_nursing", table: "nursing_rooms", label: "Simulação · Enfermagem", group: "sim" },
  { type: "sim_dentistry", table: "dentistry_rooms", label: "Simulação · Odontologia", group: "sim" },
  { type: "sim_nutrition", table: "nutrition_rooms", label: "Simulação · Nutrição", group: "sim" },
  { type: "sim_physiotherapy", table: "physiotherapy_rooms", label: "Simulação · Fisioterapia", group: "sim" },
  { type: "sim_biomedicine", table: "biomedicine_rooms", label: "Simulação · Biomedicina", group: "sim" },
  { type: "custom_vp", table: "custom_virtual_patients", label: "Paciente Virtual", group: "vp", titleCol: "name" },
];
const tableOf = (type: TrashType) =>
  type === "question" ? "question_bank" : type === "exam" ? "exams" : type === "class" ? "classes" : SIMPLE_TYPES.find((t) => t.type === type)!.table;

interface TrashItem {
  id: string;
  name: string;
  type: TrashType;
  deletedAt: string;
  details?: string;
  rawData?: any;
  /** Questão que foi substituída por uma versão nova (D5): continua guardada porque provas aplicadas a usam. */
  superseded?: boolean;
}

const typeIcons: Record<string, typeof Library> = {
  question: Library,
  exam: FileEdit,
  class: GraduationCap,
  sct: ClipboardList,
  kfe: ClipboardList,
  sjt: ClipboardList,
  progress_test: ClipboardList,
  observation: ClipboardList,
  osce: Stethoscope,
  mock_trial: Gavel,
};

const typeLabels: Record<string, string> = {
  question: "Questão",
  exam: "Prova",
  class: "Turma",
  sct: "SCT",
  kfe: "KFE",
  sjt: "SJT",
  progress_test: "Progress Test",
  observation: "Mini-CEX / DOPS",
  osce: "OSCE",
  mock_trial: "Júri Simulado",
};

SIMPLE_TYPES.forEach((t) => {
  if (!typeIcons[t.type]) typeIcons[t.type] = t.group === "sim" ? HeartPulse : UserRound;
  if (!typeLabels[t.type]) typeLabels[t.type] = t.label;
});

const difficultyLabels: Record<string, string> = {
  easy: "Fácil",
  medium: "Médio",
  hard: "Difícil",
};

function extractQuestionName(content: any): string {
  if (!content) return "Questão sem título";
  const text =
    content.statement ||
    content.enunciado ||
    content.text ||
    content.question_text ||
    content.question ||
    content.title ||
    "";
  if (!text) return "Questão sem título";
  return text.length > 100 ? text.substring(0, 100) + "..." : text;
}

function getQuestionTypeName(type: string): string {
  switch (type) {
    case "multiple_choice": return "Múltipla Escolha";
    case "true_false": return "Verdadeiro/Falso";
    case "essay": return "Dissertativa";
    case "open_ended": return "Resposta Aberta";
    case "fill_blank": return "Preencher Lacuna";
    default: return type;
  }
}

export default function TrashPage() {
  const [items, setItems] = useState<TrashItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [permanentDeleteId, setPermanentDeleteId] = useState<string | null>(null);
  const [emptyTrashOpen, setEmptyTrashOpen] = useState(false);
  const [previewItem, setPreviewItem] = useState<TrashItem | null>(null);
  // Uso da questão que está para ser apagada de vez (provas e provas já aplicadas)
  const [deleteUsage, setDeleteUsage] = useState<QuestionUsage | "loading" | "error" | null>(null);

  const fetchTrash = async () => {
    setLoading(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      // O Supabase corta em 1000 linhas: questões e provas são lidas página por página
      const [questionRows, examRows, classesRes, ...simpleRes] = await Promise.all([
        fetchAllRows<any>((from, to) =>
          supabase
            .from("question_bank")
            .select("id, content_json, type, tags, difficulty, bloom_level, deleted_at, superseded_by")
            .eq("user_id", user.id)
            .not("deleted_at", "is", null)
            .order("deleted_at", { ascending: false })
            .order("id")
            .range(from, to),
        ),
        fetchAllRows<any>((from, to) =>
          supabase
            .from("exams")
            .select("id, title, description, status, deleted_at, created_at")
            .eq("user_id", user.id)
            .not("deleted_at", "is", null)
            .order("deleted_at", { ascending: false })
            .order("id")
            .range(from, to),
        ),
        supabase
          .from("classes")
          .select("id, name, description, semester, student_count, deleted_at")
          .eq("user_id", user.id)
          .not("deleted_at", "is", null),
        ...SIMPLE_TYPES.map((t) =>
          (supabase as any)
            .from(t.table)
            .select(t.titleCol ? `id, title:${t.titleCol}, status, created_at, deleted_at` : "id, title, status, created_at, deleted_at")
            .eq("user_id", user.id)
            .not("deleted_at", "is", null)
        ),
      ]);

      const trashItems: TrashItem[] = [];

      questionRows.forEach((q: any) => {
        const content = q.content_json || {};
        const name = extractQuestionName(content);
        const typeName = getQuestionTypeName(q.type);
        const tagsStr = (q.tags || []).length > 0 ? (q.tags as string[]).slice(0, 2).join(", ") : "";
        const detailParts = [typeName];
        if (q.difficulty) detailParts.push(difficultyLabels[q.difficulty] || q.difficulty);
        if (tagsStr) detailParts.push(tagsStr);

        trashItems.push({
          id: q.id,
          name,
          type: "question",
          deletedAt: q.deleted_at!,
          details: detailParts.join(" · "),
          rawData: q,
          superseded: !!q.superseded_by,
        });
      });

      examRows.forEach((e: any) => {
        const detailParts: string[] = [];
        if (e.status) detailParts.push(e.status === "draft" ? "Rascunho" : e.status === "published" ? "Publicada" : e.status);
        if (e.description) detailParts.push(e.description.length > 60 ? e.description.substring(0, 60) + "..." : e.description);

        trashItems.push({
          id: e.id,
          name: e.title || "Prova sem título",
          type: "exam",
          deletedAt: e.deleted_at!,
          details: detailParts.join(" · ") || undefined,
          rawData: e,
        });
      });

      (classesRes.data || []).forEach((c: any) => {
        const detailParts: string[] = [];
        if (c.student_count) detailParts.push(`${c.student_count} alunos`);
        if (c.semester) detailParts.push(c.semester);
        if (c.description) detailParts.push(c.description.length > 40 ? c.description.substring(0, 40) + "..." : c.description);

        trashItems.push({
          id: c.id,
          name: c.name || "Turma sem nome",
          type: "class",
          deletedAt: c.deleted_at!,
          details: detailParts.join(" · ") || undefined,
          rawData: c,
        });
      });

      SIMPLE_TYPES.forEach((t, idx) => {
        ((simpleRes[idx] as any)?.data || []).forEach((r: any) => {
          trashItems.push({
            id: r.id,
            name: r.title || `${t.label} sem título`,
            type: t.type,
            deletedAt: r.deleted_at,
            details: r.status === "draft" ? "Rascunho" : r.status || undefined,
            rawData: r,
          });
        });
      });

      trashItems.sort((a, b) => new Date(b.deletedAt).getTime() - new Date(a.deletedAt).getTime());
      setItems(trashItems);
    } catch (err) {
      console.error("Error fetching trash:", err);
      toast.error("Erro ao carregar a lixeira.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTrash();
  }, []);

  const handleRestore = async (id: string) => {
    const item = items.find((i) => i.id === id);
    if (!item) return;
    const table = tableOf(item.type);
    const { error } = await (supabase as any).from(table).update({ deleted_at: null } as any).eq("id", id);
    if (error) { toast.error("Erro ao restaurar item."); return; }
    setItems((prev) => prev.filter((i) => i.id !== id));
    setPreviewItem(null);
    toast.success("Item restaurado com sucesso!");
  };

  // Ao abrir a confirmação de uma questão, descobre onde ela é usada
  useEffect(() => {
    const item = permanentDeleteId ? items.find((i) => i.id === permanentDeleteId) : null;
    if (!item || item.type !== "question") { setDeleteUsage(null); return; }
    let cancelled = false;
    setDeleteUsage("loading");
    getQuestionUsage(item.id)
      .then((u) => { if (!cancelled) setDeleteUsage(u); })
      .catch(() => { if (!cancelled) setDeleteUsage("error"); });
    return () => { cancelled = true; };
  }, [permanentDeleteId]); // eslint-disable-line react-hooks/exhaustive-deps

  const handlePermanentDelete = async (id: string) => {
    const item = items.find((i) => i.id === id);
    if (!item) return;
    if (item.type === "question") {
      // confere de novo na hora de apagar (o uso pode ter mudado desde que o diálogo abriu)
      try {
        const usage = await getQuestionUsage(id);
        if (usage.appliedExamIds.length > 0) {
          setPermanentDeleteId(null);
          toast.error("Esta questão está em prova já iniciada por alunos e não pode ser apagada de vez: apagar mudaria as notas dessa prova.");
          return;
        }
      } catch {
        toast.error("Não foi possível verificar o uso da questão. Nada foi apagado.");
        return;
      }
    }
    const table = tableOf(item.type);
    const { error } = await (supabase as any).from(table).delete().eq("id", id);
    if (error) {
      setPermanentDeleteId(null);
      toast.error(isExamLockedError(error)
        ? "Esta questão está em prova já iniciada por alunos e não pode ser apagada de vez."
        : "Erro ao excluir item permanentemente.");
      return;
    }
    setItems((prev) => prev.filter((i) => i.id !== id));
    setPermanentDeleteId(null);
    setPreviewItem(null);
    toast.success("Item excluído permanentemente.");
  };

  const handleEmptyTrash = async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      let deleted = 0;
      let kept = 0;
      let keptReason = "";
      const removedIds = new Set<string>();

      // Questões: não se apaga o que está em prova já iniciada por alunos (apagar mudaria as notas dela)
      const questionIds = items.filter((i) => i.type === "question").map((i) => i.id);
      if (questionIds.length > 0) {
        const usage = await getQuestionsUsage(questionIds);
        const protectedIds = new Set(questionIds.filter((id) => (usage[id]?.appliedExamIds.length || 0) > 0));
        const deletable = questionIds.filter((id) => !protectedIds.has(id));
        for (const ids of chunk(deletable, 100)) {
          const { error } = await supabase.from("question_bank").delete().in("id", ids);
          if (!error) {
            ids.forEach((id) => removedIds.add(id));
            deleted += ids.length;
            continue;
          }
          // o lote falhou (ex.: uma questão ficou protegida no meio tempo): tenta uma a uma
          for (const id of ids) {
            const { error: oneErr } = await supabase.from("question_bank").delete().eq("id", id);
            if (oneErr) { kept++; keptReason = isExamLockedError(oneErr) ? "usadas em prova já iniciada" : "erro ao apagar"; }
            else { removedIds.add(id); deleted++; }
          }
        }
        if (protectedIds.size > 0) { kept += protectedIds.size; keptReason = "usadas em prova já iniciada"; }
      }

      // Demais tipos
      const others: { items: TrashItem[]; run: () => PromiseLike<{ error: any }> }[] = [
        { items: items.filter((i) => i.type === "exam"), run: () => supabase.from("exams").delete().eq("user_id", user.id).not("deleted_at", "is", null) },
        { items: items.filter((i) => i.type === "class"), run: () => supabase.from("classes").delete().eq("user_id", user.id).not("deleted_at", "is", null) },
        ...SIMPLE_TYPES.map((t) => ({
          items: items.filter((i) => i.type === t.type),
          run: () => (supabase as any).from(t.table).delete().eq("user_id", user.id).not("deleted_at", "is", null) as PromiseLike<{ error: any }>,
        })),
      ].filter((o) => o.items.length > 0);
      const results = await Promise.all(others.map((o) => Promise.resolve(o.run())));
      results.forEach((res, i) => {
        if (res.error) { kept += others[i].items.length; keptReason = keptReason || "erro ao apagar"; }
        else { others[i].items.forEach((it) => removedIds.add(it.id)); deleted += others[i].items.length; }
      });

      setItems((prev) => prev.filter((i) => !removedIds.has(i.id)));
      setEmptyTrashOpen(false);
      if (kept === 0) toast.success("Lixeira esvaziada.");
      else toast.warning(`${deleted} item(ns) apagado(s) de vez; ${kept} ficaram na lixeira (${keptReason}).`);
    } catch {
      toast.error("Erro ao esvaziar lixeira.");
    }
  };

  const filterByType = (type: string) => {
    if (type === "all") return items;
    if (type === "form" || type === "osce" || type === "mock_trial" || type === "sim" || type === "vp") {
      const types = SIMPLE_TYPES.filter((t) => t.group === type).map((t) => t.type);
      return items.filter((i) => types.includes(i.type));
    }
    return items.filter((i) => i.type === type);
  };

  const formatDate = (dateStr: string) => {
    const date = new Date(dateStr);
    const now = new Date();
    const diffDays = Math.floor((now.getTime() - date.getTime()) / (1000 * 60 * 60 * 24));
    if (diffDays === 0) return "Hoje";
    if (diffDays === 1) return "Ontem";
    if (diffDays < 7) return `${diffDays} dias atrás`;
    return date.toLocaleDateString("pt-BR");
  };

  const purgeDate = (dateStr: string) => {
    const d = new Date(dateStr);
    d.setDate(d.getDate() + 30);
    return d.toLocaleDateString("pt-BR");
  };

  const formatFullDate = (dateStr: string) =>
    new Date(dateStr).toLocaleString("pt-BR", { dateStyle: "long", timeStyle: "short" });

  const renderQuestionPreview = (raw: any) => {
    const content = raw.content_json || {};
    const statement = content.statement || content.enunciado || content.text || content.question_text || content.question || "";
    const options = content.options || content.alternatives || content.choices;
    const expectedAnswer = content.expected_answer || content.expectedAnswer || content.correct_answer_text;

    return (
      <div className="space-y-4">
        <div>
          <p className="text-xs font-semibold text-muted-foreground uppercase mb-1">Enunciado</p>
          <p className="text-sm whitespace-pre-wrap">{statement || "—"}</p>
        </div>
        {options && (
          <div>
            <p className="text-xs font-semibold text-muted-foreground uppercase mb-1">Alternativas</p>
            {Array.isArray(options) ? (
              <ul className="space-y-1">
                {options.map((opt: any, i: number) => (
                  <li key={i} className={`text-sm flex gap-2 ${opt.isCorrect ? "font-semibold text-primary" : ""}`}>
                    <span className="font-mono">{String.fromCharCode(65 + i)})</span>
                    <span>{typeof opt === "string" ? opt : opt.text || opt.label || JSON.stringify(opt)}</span>
                    {opt.isCorrect && <Badge variant="outline" className="text-[9px] ml-1">Correta</Badge>}
                  </li>
                ))}
              </ul>
            ) : typeof options === "object" ? (
              <ul className="space-y-1">
                {Object.entries(options).map(([key, val]: any) => (
                  <li key={key} className="text-sm flex gap-2">
                    <span className="font-mono">{key.toUpperCase()})</span>
                    <span>{val}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        )}
        {expectedAnswer && (
          <div>
            <p className="text-xs font-semibold text-muted-foreground uppercase mb-1">Resposta esperada</p>
            <p className="text-sm whitespace-pre-wrap">{expectedAnswer}</p>
          </div>
        )}
        <div className="flex flex-wrap gap-2 pt-2 border-t">
          <Badge variant="secondary">{getQuestionTypeName(raw.type)}</Badge>
          {raw.difficulty && <Badge variant="outline">{difficultyLabels[raw.difficulty] || raw.difficulty}</Badge>}
          {raw.bloom_level && <Badge variant="outline">Bloom: {raw.bloom_level}</Badge>}
          {(raw.tags || []).map((t: string) => <Badge key={t} variant="outline">{t}</Badge>)}
        </div>
      </div>
    );
  };

  const renderExamPreview = (raw: any) => (
    <div className="space-y-3">
      <div>
        <p className="text-xs font-semibold text-muted-foreground uppercase mb-1">Título</p>
        <p className="text-sm font-medium">{raw.title || "—"}</p>
      </div>
      {raw.description && (
        <div>
          <p className="text-xs font-semibold text-muted-foreground uppercase mb-1">Descrição</p>
          <p className="text-sm">{raw.description}</p>
        </div>
      )}
      <div className="flex gap-2">
        <Badge variant="secondary">{raw.status === "draft" ? "Rascunho" : raw.status === "published" ? "Publicada" : raw.status}</Badge>
        {raw.created_at && <Badge variant="outline">Criada em {new Date(raw.created_at).toLocaleDateString("pt-BR")}</Badge>}
      </div>
    </div>
  );

  const renderClassPreview = (raw: any) => (
    <div className="space-y-3">
      <div>
        <p className="text-xs font-semibold text-muted-foreground uppercase mb-1">Nome</p>
        <p className="text-sm font-medium">{raw.name || "—"}</p>
      </div>
      {raw.description && (
        <div>
          <p className="text-xs font-semibold text-muted-foreground uppercase mb-1">Descrição</p>
          <p className="text-sm">{raw.description}</p>
        </div>
      )}
      <div className="flex gap-2">
        {raw.student_count != null && <Badge variant="secondary">{raw.student_count} alunos</Badge>}
        {raw.semester && <Badge variant="outline">{raw.semester}</Badge>}
      </div>
    </div>
  );

  const renderDetailPreview = (item: TrashItem) => {
    if (!item.rawData) return <p className="text-sm text-muted-foreground">Sem detalhes disponíveis.</p>;
    if (item.type === "question") return renderQuestionPreview(item.rawData);
    if (item.type === "class") return renderClassPreview(item.rawData);
    return renderExamPreview(item.rawData);
  };

  const renderItems = (filteredItems: TrashItem[]) => {
    if (loading) {
      return (
        <div className="text-center py-16">
          <Loader2 className="h-8 w-8 mx-auto text-muted-foreground animate-spin" />
          <p className="text-sm text-muted-foreground mt-3">Carregando...</p>
        </div>
      );
    }

    if (filteredItems.length === 0) {
      return (
        <div className="text-center py-16">
          <Trash2 className="h-12 w-12 mx-auto text-muted-foreground/30" />
          <p className="font-heading text-lg mt-3">A lixeira está vazia</p>
          <p className="text-xs text-muted-foreground mt-1">
            Itens excluídos aparecerão aqui por 30 dias
          </p>
        </div>
      );
    }

    return (
      <Card className="divide-y overflow-hidden">
        {filteredItems.map((item) => {
          const Icon = typeIcons[item.type];
          return (
            <div
              key={item.id}
              className="group flex items-center gap-4 p-4 hover:bg-muted/50 transition-colors cursor-pointer"
              onClick={() => setPreviewItem(item)}
            >
              <>
                <div className="h-10 w-10 rounded-lg bg-muted flex items-center justify-center shrink-0">
                  <Icon className="h-5 w-5 text-muted-foreground" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium truncate">{item.name}</p>
                  <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                    <StatusBadge tone="neutral">{typeLabels[item.type]}</StatusBadge>
                    {item.superseded && <StatusBadge tone="warn">versão anterior (substituída)</StatusBadge>}
                    {item.details && (
                      <span className="text-[11px] text-muted-foreground">{item.details}</span>
                    )}
                    <span className="text-[11px] text-muted-foreground">
                      · Excluído {formatDate(item.deletedAt)} · apaga em {purgeDate(item.deletedAt)}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={(e) => { e.stopPropagation(); setPreviewItem(item); }}
                  >
                    <Eye className="h-4 w-4 mr-1" />
                    Ver
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={(e) => { e.stopPropagation(); handleRestore(item.id); }}
                    className="text-primary hover:text-primary"
                  >
                    <RotateCcw className="h-4 w-4 mr-1" />
                    Restaurar
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={(e) => { e.stopPropagation(); setPermanentDeleteId(item.id); }}
                    className="text-destructive hover:text-destructive"
                  >
                    <X className="h-4 w-4 mr-1" />
                    Excluir
                  </Button>
                </div>
              </>
            </div>
          );
        })}
      </Card>
    );
  };

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <PageHeader
        eyebrow="Gestão"
        title="Lixeira"
        description={`${items.length} ${items.length === 1 ? "item" : "itens"} na lixeira. Os itens excluídos ficam aqui por 30 dias e depois são apagados de vez.`}
        actions={
          items.length > 0 ? (
            <Button variant="destructive" onClick={() => setEmptyTrashOpen(true)}>
              <Trash2 className="h-4 w-4 mr-2" />
              Esvaziar lixeira
            </Button>
          ) : undefined
        }
      />

      <Tabs defaultValue="all">
        <TabsListLine>
          <TabsTriggerLine value="all">Todos <span className="font-mono text-xs text-muted-foreground">{items.length}</span></TabsTriggerLine>
          <TabsTriggerLine value="question">Questões <span className="font-mono text-xs text-muted-foreground">{items.filter((i) => i.type === "question").length}</span></TabsTriggerLine>
          <TabsTriggerLine value="exam">Provas <span className="font-mono text-xs text-muted-foreground">{items.filter((i) => i.type === "exam").length}</span></TabsTriggerLine>
          <TabsTriggerLine value="class">Turmas <span className="font-mono text-xs text-muted-foreground">{items.filter((i) => i.type === "class").length}</span></TabsTriggerLine>
          <TabsTriggerLine value="form">Formulários <span className="font-mono text-xs text-muted-foreground">{filterByType("form").length}</span></TabsTriggerLine>
          <TabsTriggerLine value="osce">OSCE <span className="font-mono text-xs text-muted-foreground">{filterByType("osce").length}</span></TabsTriggerLine>
          <TabsTriggerLine value="sim">Simulação <span className="font-mono text-xs text-muted-foreground">{filterByType("sim").length}</span></TabsTriggerLine>
          <TabsTriggerLine value="vp">Pacientes Virtuais <span className="font-mono text-xs text-muted-foreground">{filterByType("vp").length}</span></TabsTriggerLine>
          <TabsTriggerLine value="mock_trial">Júri <span className="font-mono text-xs text-muted-foreground">{filterByType("mock_trial").length}</span></TabsTriggerLine>
        </TabsListLine>
        <TabsContent value="all" className="mt-6">{renderItems(filterByType("all"))}</TabsContent>
        <TabsContent value="question" className="mt-6">{renderItems(filterByType("question"))}</TabsContent>
        <TabsContent value="exam" className="mt-6">{renderItems(filterByType("exam"))}</TabsContent>
        <TabsContent value="class" className="mt-6">{renderItems(filterByType("class"))}</TabsContent>
        <TabsContent value="form" className="mt-6">{renderItems(filterByType("form"))}</TabsContent>
        <TabsContent value="osce" className="mt-6">{renderItems(filterByType("osce"))}</TabsContent>
        <TabsContent value="sim" className="mt-6">{renderItems(filterByType("sim"))}</TabsContent>
        <TabsContent value="vp" className="mt-6">{renderItems(filterByType("vp"))}</TabsContent>
        <TabsContent value="mock_trial" className="mt-6">{renderItems(filterByType("mock_trial"))}</TabsContent>
      </Tabs>

      {/* Detail preview dialog */}
      <Dialog open={!!previewItem} onOpenChange={(open) => !open && setPreviewItem(null)}>
        <DialogContent className="max-w-lg max-h-[80vh] overflow-y-auto">
          {previewItem && (
            <>
              <DialogHeader>
                <div className="flex items-center gap-2 mb-1">
                  <StatusBadge tone="neutral">{typeLabels[previewItem.type]}</StatusBadge>
                  <span className="text-xs text-muted-foreground">
                    Excluído em {formatFullDate(previewItem.deletedAt)}
                  </span>
                </div>
                <DialogTitle className="font-heading text-lg font-medium">{previewItem.name}</DialogTitle>
                <DialogDescription className="sr-only">
                  Detalhes do item excluído
                </DialogDescription>
              </DialogHeader>

              <div className="py-2">
                {renderDetailPreview(previewItem)}
              </div>

              <DialogFooter className="gap-2 sm:gap-0">
                <Button
                  variant="outline"
                  className="text-destructive border-destructive/30 hover:bg-destructive/10"
                  onClick={() => { setPreviewItem(null); setPermanentDeleteId(previewItem.id); }}
                >
                  <X className="h-4 w-4 mr-1" />
                  Excluir Permanentemente
                </Button>
                <Button onClick={() => handleRestore(previewItem.id)}>
                  <RotateCcw className="h-4 w-4 mr-1" />
                  Restaurar Item
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Permanent delete confirmation */}
      <AlertDialog open={!!permanentDeleteId} onOpenChange={(open) => !open && setPermanentDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-destructive" />
              Excluir permanentemente?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Esta ação não pode ser desfeita. O item será removido permanentemente e não poderá ser recuperado.
              {deleteUsage === "loading" && <span className="mt-2 block text-xs">Verificando em quais provas a questão é usada…</span>}
              {deleteUsage === "error" && <span className="mt-2 block text-xs">Não foi possível verificar o uso da questão.</span>}
              {deleteUsage && typeof deleteUsage === "object" && deleteUsage.appliedExamIds.length > 0 && (
                <span className="mt-2 block rounded-md border border-destructive/40 bg-destructive/10 p-2 text-xs text-destructive">
                  Esta questão está em {deleteUsage.appliedExamIds.length} prova(s) já iniciada(s) por alunos ({deleteUsage.appliedExamIds.map((id) => deleteUsage.titles[id]).join(", ")}).
                  Não pode ser apagada de vez: isso mudaria as notas. Restaure-a ou mantenha-a na lixeira.
                </span>
              )}
              {deleteUsage && typeof deleteUsage === "object" && deleteUsage.appliedExamIds.length === 0 && deleteUsage.examIds.length > 0 && (
                <span className="mt-2 block rounded-md border border-warning/40 bg-warning/10 p-2 text-xs text-warning-ink">
                  Ela sairá de {deleteUsage.examIds.length} prova(s) que ainda não foram aplicadas ({deleteUsage.examIds.map((id) => deleteUsage.titles[id]).join(", ")}).
                </span>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={deleteUsage === "loading" || (typeof deleteUsage === "object" && deleteUsage !== null && deleteUsage.appliedExamIds.length > 0)}
              onClick={() => permanentDeleteId && handlePermanentDelete(permanentDeleteId)}
            >
              Excluir Permanentemente
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Empty trash confirmation */}
      <AlertDialog open={emptyTrashOpen} onOpenChange={setEmptyTrashOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-destructive" />
              Esvaziar lixeira?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Os {items.length} itens serão excluídos permanentemente. Esta ação não pode ser desfeita. Questões usadas em prova já iniciada por alunos são mantidas na lixeira.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={handleEmptyTrash}
            >
              Esvaziar Lixeira
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
