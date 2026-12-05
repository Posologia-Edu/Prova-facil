import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import {
  Sparkles,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Eye,
  EyeOff,
  Pencil,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import ReactMarkdown from "react-markdown";

// Seções que o aluno NÃO vê: são o gabarito do professor (as equipes montam as próprias alegações).
const TEACHER_ONLY_KEYS = ["alegacoes_mp", "alegacoes_defesa"];

interface Section {
  id: string;
  key: string;
  title: string;
  summary: string;
  content: string;
  status: "pending" | "generating" | "ready" | "failed";
  order: number;
  error: string | null;
  generating_since?: string | null;
}

// Mesmo prazo da função: "gerando" há mais que isto é tratado como travada
const GENERATING_STALE_MS = 3 * 60 * 1000;
const isStale = (s: Section) =>
  s.status === "generating" && (!s.generating_since || Date.now() - new Date(s.generating_since).getTime() > GENERATING_STALE_MS);

interface Props {
  caseId: string;
  sections: Section[];
  onChange: (sections: Section[]) => void;
}

export function MockTrialSectionsBuilder({ caseId, sections, onChange }: Props) {
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [editing, setEditing] = useState<Record<string, string | null>>({});

  if (!sections || sections.length === 0) {
    return null;
  }

  const reload = async () => {
    const { data: row } = await (supabase as any).from("mock_trial_cases").select("sections_json").eq("id", caseId).single();
    if (row?.sections_json) onChange(row.sections_json as Section[]);
  };

  const generateSection = async (sec: Section) => {
    if (sec.key === "depoimentos_testemunhas" && sec.status === "ready" &&
      !window.confirm("Regerar os depoimentos substitui as testemunhas técnicas deste processo, inclusive as que você editou na aba de testemunhas. Continuar?")) return;
    if (sec.status === "ready" && !window.confirm(`Regerar "${sec.title}"? O texto atual desta seção será substituído (a edição manual se perde).`)) return;
    setBusy((b) => ({ ...b, [sec.key]: true }));
    // Optimistic UI
    onChange(sections.map((s) => (s.key === sec.key ? { ...s, status: "generating", error: null } : s)));
    try {
      const { data, error } = await supabase.functions.invoke("mock-trial-section", {
        body: { caseId, sectionKey: sec.key },
      });
      if (error || !data?.ok) {
        throw new Error(error?.message || data?.error || "Falha ao gerar");
      }
      // Refetch sections from DB to get authoritative state
      const { data: row } = await (supabase as any)
        .from("mock_trial_cases")
        .select("sections_json")
        .eq("id", caseId)
        .single();
      onChange((row?.sections_json as Section[]) || sections);
      setExpanded((e) => ({ ...e, [sec.key]: true }));
      toast.success(`Seção "${sec.title}" gerada`);
    } catch (e: any) {
      toast.error(e.message || "Erro ao gerar seção");
      // O servidor grava o estado real (falhou, ou ainda gerando se foi clique duplo): mostra o que está no banco
      await reload();
    } finally {
      setBusy((b) => ({ ...b, [sec.key]: false }));
    }
  };

  const saveEdit = async (sec: Section) => {
    const newContent = editing[sec.key];
    if (newContent == null) return;
    // Parte do estado mais recente do banco, para não sobrescrever seções geradas enquanto o professor editava
    const { data: fresh } = await (supabase as any).from("mock_trial_cases").select("sections_json").eq("id", caseId).single();
    const base: Section[] = Array.isArray(fresh?.sections_json) ? fresh.sections_json : sections;
    const updated = base.map((s) =>
      s.key === sec.key ? { ...s, content: newContent, status: "ready" as const, error: null } : s,
    );
    const assembled = updated
      .filter((s) => s.status === "ready" && s.content && !TEACHER_ONLY_KEYS.includes(s.key))
      .map((s) => `## ${s.title}` + String.fromCharCode(10, 10) + `${s.content}`)
      .join(String.fromCharCode(10, 10) + "---" + String.fromCharCode(10, 10));
    const { error } = await (supabase as any)
      .from("mock_trial_cases")
      .update({ sections_json: updated, process_content: assembled })
      .eq("id", caseId);
    if (error) {
      toast.error("Não foi possível salvar a edição: " + error.message);
      return;
    }
    onChange(updated);
    setEditing((e) => ({ ...e, [sec.key]: null }));
    toast.success("Seção atualizada");
  };

  const StatusBadge = ({ status }: { status: string }) => {
    if (status === "ready")
      return (
        <Badge className="bg-success/15 text-success border-success/30">
          <CheckCircle2 className="h-3 w-3 mr-1" />
          Pronta
        </Badge>
      );
    if (status === "stale")
      return (
        <Badge variant="destructive">
          <AlertTriangle className="h-3 w-3 mr-1" />
          Travada
        </Badge>
      );
    if (status === "generating")
      return (
        <Badge variant="secondary">
          <Loader2 className="h-3 w-3 mr-1 animate-spin" />
          Gerando…
        </Badge>
      );
    if (status === "failed")
      return (
        <Badge variant="destructive">
          <AlertTriangle className="h-3 w-3 mr-1" />
          Falhou
        </Badge>
      );
    return <Badge variant="outline">Pendente</Badge>;
  };

  // Enquanto qualquer seção gera, as outras ficam travadas (duas gerações juntas se atropelam)
  const anyGenerating = Object.values(busy).some(Boolean) || sections.some((s) => s.status === "generating" && !isStale(s));
  const readyCount = sections.filter((s) => s.status === "ready").length;
  const total = sections.length;

  return (
    <div className="mt-4 border rounded-lg p-3 bg-muted/10 space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div>
          <p className="text-sm font-medium">Construção por Partes</p>
          <p className="text-xs text-muted-foreground">
            Gere cada seção individualmente. As já geradas viram contexto para as próximas.
          </p>
        </div>
        <Badge variant="outline" className="text-xs">
          {readyCount}/{total} prontas
        </Badge>
      </div>

      <div className="space-y-2">
        {sections.map((sec) => {
          const isOpen = expanded[sec.key];
          const isEditing = editing[sec.key] != null;
          const stale = isStale(sec);
          const isBusy = busy[sec.key] || (sec.status === "generating" && !stale);
          const blocked = isBusy || anyGenerating;
          return (
            <div key={sec.id || sec.key} className="border rounded-md bg-background p-3 space-y-2">
              <div className="flex items-start justify-between gap-2 flex-wrap">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="text-sm font-semibold">{sec.title}</p>
                    <StatusBadge status={stale ? "stale" : sec.status} />
                    {TEACHER_ONLY_KEYS.includes(sec.key) && (
                      <Badge variant="outline" className="text-[10px]">Só professor (oculta dos alunos)</Badge>
                    )}
                  </div>
                  {sec.summary && (
                    <p className="text-xs text-muted-foreground mt-1 leading-snug">{sec.summary}</p>
                  )}
                  {stale && <p className="text-[11px] text-destructive mt-1">A geração desta seção não terminou. Gere de novo.</p>}
                  {sec.error && <p className="text-[11px] text-destructive mt-1">{sec.error}</p>}
                </div>
                <div className="flex gap-1 flex-wrap">
                  <Button
                    size="sm"
                    variant={sec.status === "ready" ? "outline" : "default"}
                    onClick={() => generateSection(sec)}
                    disabled={blocked}
                  >
                    {isBusy ? (
                      <Loader2 className="h-3 w-3 mr-1 animate-spin" />
                    ) : sec.status === "ready" ? (
                      <RefreshCw className="h-3 w-3 mr-1" />
                    ) : (
                      <Sparkles className="h-3 w-3 mr-1" />
                    )}
                    {sec.status === "ready" ? "Regerar" : stale || sec.status === "failed" ? "Gerar de novo" : "Gerar completo"}
                  </Button>
                  {sec.status === "ready" && (
                    <>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setExpanded((e) => ({ ...e, [sec.key]: !isOpen }))}
                      >
                        {isOpen ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          setEditing((e) => ({
                            ...e,
                            [sec.key]: isEditing ? null : sec.content,
                          }))
                        }
                      >
                        <Pencil className="h-3 w-3" />
                      </Button>
                    </>
                  )}
                </div>
              </div>

              {sec.status === "ready" && isOpen && !isEditing && (
                <div className="prose prose-sm dark:prose-invert max-w-none border-t pt-2 max-h-96 overflow-auto text-xs">
                  <ReactMarkdown>{sec.content}</ReactMarkdown>
                </div>
              )}

              {isEditing && (
                <div className="space-y-2 border-t pt-2">
                  <Textarea
                    value={editing[sec.key] || ""}
                    onChange={(e) => setEditing((s) => ({ ...s, [sec.key]: e.target.value }))}
                    rows={12}
                    className="font-mono text-xs"
                  />
                  <div className="flex gap-2">
                    <Button size="sm" onClick={() => saveEdit(sec)}>
                      Salvar edição
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setEditing((e) => ({ ...e, [sec.key]: null }))}
                    >
                      Cancelar
                    </Button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
