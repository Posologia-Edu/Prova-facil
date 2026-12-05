import { useState, useEffect, useCallback, useRef } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger, TabsListLine, TabsTriggerLine } from "@/components/ui/tabs";
import { PageHeader } from "@/components/ui/page-header";
import { ImportClassStudentsButton } from "@/components/classes/ImportClassStudentsButton";
import { StatusBadge } from "@/components/ui/status-badge";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";
import { ArrowLeft, Plus, Trash2, Users, FileText, Sparkles, Copy, Shuffle, Gavel, ClipboardList, BarChart3, Upload, X, Pencil, RefreshCw, CheckCircle2, Library, Save, Loader2, AlertTriangle } from "lucide-react";
import { Progress } from "@/components/ui/progress";
import FormBuilder from "@/components/forms/FormBuilder";
import type { FormField } from "@/components/forms/types";
import { JURY_RESPONSE_TEMPLATE } from "@/lib/mock-trial-evaluation-templates";
import { generateDistribution, balanceStudents } from "@/lib/mock-trial-distribution";
import { parseBatchStudents } from "@/lib/mock-trial-utils";
import ModuleHelpGuide from "@/components/ModuleHelpGuide";
import { MockTrialEvaluationForm } from "@/components/mock-trial/MockTrialEvaluationForm";
import { ensureEvaluationForms, consolidateScores } from "@/lib/mock-trial-evaluations";
import { ROLE_LABELS as EVAL_ROLE_LABELS } from "@/lib/mock-trial-evaluation-templates";
import { ResultsPanel } from "@/components/mock-trial/ResultsPanel";
import { MockTrialCaseBankDialog } from "@/components/mock-trial/MockTrialCaseBankDialog";
import { CaseImagesPanel } from "@/components/mock-trial/CaseImagesPanel";
import { WitnessesEditor } from "@/components/mock-trial/WitnessesEditor";
import { InlineEditInput } from "@/components/mock-trial/InlineEditInput";
import { MockTrialSectionsBuilder } from "@/components/mock-trial/MockTrialSectionsBuilder";
import { TeacherGuidePanel } from "@/components/mock-trial/TeacherGuidePanel";
import { StudentScoresPanel } from "@/components/mock-trial/StudentScoresPanel";

export default function MockTrialEditor() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  // Trial data
  const { data: trial, isLoading } = useQuery({
    queryKey: ["mock-trial", id],
    queryFn: async () => {
      const { data, error } = await supabase.from("mock_trials").select("*").eq("id", id!).single();
      if (error) throw error;
      return data;
    },
    enabled: !!id,
  });

  // Cases
  const { data: cases = [], refetch: refetchCases } = useQuery({
    queryKey: ["mock-trial-cases", id],
    queryFn: async () => {
      const { data, error } = await supabase.from("mock_trial_cases").select("*").eq("mock_trial_id", id!).order("position");
      if (error) throw error;
      return data;
    },
    enabled: !!id,
  });

  // Groups
  const { data: groups = [], refetch: refetchGroups, isFetched: groupsFetched } = useQuery({
    queryKey: ["mock-trial-groups", id],
    queryFn: async () => {
      const { data, error } = await supabase.from("mock_trial_groups").select("*").eq("mock_trial_id", id!).order("group_number");
      if (error) throw error;
      return data;
    },
    enabled: !!id,
  });

  // Students
  const { data: students = [], refetch: refetchStudents } = useQuery({
    queryKey: ["mock-trial-students", id],
    queryFn: async () => {
      const { data, error } = await supabase.from("mock_trial_students").select("*").eq("mock_trial_id", id!).order("created_at");
      if (error) throw error;
      return data;
    },
    enabled: !!id,
  });

  // Assignments
  const { data: assignments = [], refetch: refetchAssignments } = useQuery({
    queryKey: ["mock-trial-assignments", id, cases],
    queryFn: async () => {
      if (cases.length === 0) return [];
      const caseIds = cases.map(c => c.id);
      const { data, error } = await supabase.from("mock_trial_assignments").select("*").in("case_id", caseIds);
      if (error) throw error;
      return data;
    },
    enabled: cases.length > 0,
  });

  // Forms
  const { data: forms = [], refetch: refetchForms } = useQuery({
    queryKey: ["mock-trial-forms", id],
    queryFn: async () => {
      const { data, error } = await supabase.from("mock_trial_forms").select("*").eq("mock_trial_id", id!).order("created_at");
      if (error) throw error;
      return data as any[];
    },
    enabled: !!id,
  });

  // Sessions (one per case)
  const { data: sessions = [], refetch: refetchSessions } = useQuery({
    queryKey: ["mock-trial-sessions", id, cases.length],
    queryFn: async () => {
      if (cases.length === 0) return [];
      const caseIds = cases.map(c => c.id);
      const { data, error } = await supabase
        .from("mock_trial_sessions")
        .select("*")
        .in("case_id", caseIds);
      if (error) throw error;
      return data || [];
    },
    enabled: cases.length > 0,
  });

  // Responses (FIX: query keyed on form ids, refetched on realtime)
  const { data: responses = [], refetch: refetchResponses } = useQuery({
    queryKey: ["mock-trial-responses", id, forms.map((f: any) => f.id).join(",")],
    queryFn: async () => {
      if (forms.length === 0) return [];
      const formIds = forms.map((f: any) => f.id);
      const { data, error } = await supabase
        .from("mock_trial_responses")
        .select("*")
        .in("form_id", formIds)
        .order("created_at");
      if (error) throw error;
      return data || [];
    },
    enabled: forms.length > 0,
  });

  // Evaluations (judge / teacher / ai_jury)
  const { data: evaluations = [], refetch: refetchEvaluations } = useQuery({
    queryKey: ["mock-trial-evaluations", id, cases.length],
    queryFn: async () => {
      if (cases.length === 0) return [];
      const caseIds = cases.map(c => c.id);
      const { data, error } = await supabase
        .from("mock_trial_evaluations")
        .select("*")
        .in("case_id", caseIds);
      if (error) throw error;
      return data || [];
    },
    enabled: cases.length > 0,
  });

  // Evaluation forms (judge / teacher templates)
  const { data: evaluationForms = [], refetch: refetchEvaluationForms } = useQuery({
    queryKey: ["mock-trial-evaluation-forms", id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("mock_trial_evaluation_forms")
        .select("*")
        .eq("mock_trial_id", id!);
      if (error) throw error;
      return data || [];
    },
    enabled: !!id,
  });

  // Realtime: refresh responses + evaluations live
  useEffect(() => {
    if (!id) return;
    const ch = supabase
      .channel(`mt-editor-${id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "mock_trial_responses" }, () => {
        refetchResponses();
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "mock_trial_evaluations" }, () => {
        refetchEvaluations();
      })
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [id, refetchResponses, refetchEvaluations]);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [judgeName, setJudgeName] = useState("");
  // Código próprio do juiz (tabela privada: o aluno não consegue ler)
  const [judgeCode, setJudgeCode] = useState("");
  const [newStudentName, setNewStudentName] = useState("");
  const [newStudentEmail, setNewStudentEmail] = useState("");
  const [selectedGroupForAdd, setSelectedGroupForAdd] = useState<string>("");
  const [studentAddMode, setStudentAddMode] = useState<"single" | "batch">("single");
  const [batchStudentsText, setBatchStudentsText] = useState("");
  const [batchStudentsLoading, setBatchStudentsLoading] = useState(false);
  const [aiDialogOpen, setAiDialogOpen] = useState(false);
  const [aiObjectives, setAiObjectives] = useState("");
  const [aiGenerating, setAiGenerating] = useState(false);
  const [aiPdfFile, setAiPdfFile] = useState<File | null>(null);
  const [aiMode, setAiMode] = useState<"skeleton" | "full">("skeleton");
  const [skeletonCaseId, setSkeletonCaseId] = useState<string | null>(null);
  const [aiPdfExtracting, setAiPdfExtracting] = useState(false);
  const [editingCaseId, setEditingCaseId] = useState<string | null>(null);
  const [editingCaseContent, setEditingCaseContent] = useState("");
  const [regeneratingCaseId, setRegeneratingCaseId] = useState<string | null>(null);
  const [formDrafts, setFormDrafts] = useState<Record<string, FormField[]>>({});
  const formSaveTimersRef = useRef<Record<string, number>>({});
  const [bankOpen, setBankOpen] = useState(false);
  const [savingToBankId, setSavingToBankId] = useState<string | null>(null);

  const buildContentFromSections = (c: any): string => {
    if (c.process_content && c.process_content.trim()) return c.process_content;
    const sections = Array.isArray(c.sections_json) ? c.sections_json : [];
    return sections
      .filter((s: any) => s?.content && String(s.content).trim())
      .map((s: any) => `## ${s.title || s.id}\n\n${s.content}`)
      .join("\n\n---\n\n");
  };

  const saveCaseToBank = async (c: any) => {
    setSavingToBankId(c.id);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        toast.error("Você precisa estar autenticado");
        return;
      }
      const { data: caseImages, error: imagesError } = await (supabase as any)
        .from("mock_trial_case_images")
        .select("slug, anchor, title, caption, prompt, status, image_url, storage_path")
        .eq("case_id", c.id)
        .order("created_at");
      if (imagesError) throw imagesError;
      const consolidated = buildContentFromSections(c);
      if (!consolidated.trim()) {
        toast.error("Gere ao menos uma parte do processo antes de salvar no banco");
        return;
      }
      const { error } = await (supabase as any).from("mock_trial_case_bank").insert({
        user_id: user.id,
        title: c.title || "Processo sem título",
        case_number: c.case_number || null,
        learning_objectives: c.learning_objectives || null,
        process_content: consolidated,
        characters_json: c.characters_json || [],
        images_json: caseImages || [],
        source_case_id: c.id,
      });
      if (error) throw error;
      toast.success("Processo salvo no banco — disponível para reuso em outros Júris Simulados");
    } catch (e: any) {
      toast.error(e.message || "Erro ao salvar no banco");
    } finally {
      setSavingToBankId(null);
    }
  };

  useEffect(() => {
    if (trial) {
      setTitle(trial.title);
      setDescription(trial.description || "");
      setJudgeName(trial.judge_name || "");
    }
  }, [trial]);

  useEffect(() => {
    if (!id) return;
    (supabase as any).from("mock_trial_judge_codes").select("code").eq("mock_trial_id", id).maybeSingle()
      .then(({ data }: any) => setJudgeCode(data?.code || ""));
  }, [id]);

  const generateJudgeCode = async () => {
    if (!id) return;
    if (judgeCode && !window.confirm("Gerar um novo código invalida o anterior: o juiz precisará do novo para entrar. Continuar?")) return;
    const alfabeto = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const bytes = crypto.getRandomValues(new Uint8Array(6));
    const code = Array.from(bytes, (b) => alfabeto[b % alfabeto.length]).join("");
    const { error } = await (supabase as any).from("mock_trial_judge_codes").upsert({ mock_trial_id: id, code }, { onConflict: "mock_trial_id" });
    if (error) { toast.error("Não foi possível salvar o código (o SQL do lote 3 já foi rodado?): " + error.message); return; }
    setJudgeCode(code);
    toast.success("Código do juiz gerado");
  };

  // Garantir templates de avaliação (juiz/professor)
  useEffect(() => {
    if (id) {
      ensureEvaluationForms(id).then(() => refetchEvaluationForms());
    }
  }, [id, refetchEvaluationForms]);

  useEffect(() => {
    setFormDrafts((prev) => {
      const next: Record<string, FormField[]> = {};
      for (const form of forms) {
        next[form.id] = prev[form.id] ?? ((form.fields_json || []) as FormField[]);
      }
      return next;
    });
  }, [forms]);

  useEffect(() => {
    return () => {
      Object.values(formSaveTimersRef.current).forEach((timerId) => window.clearTimeout(timerId));
    };
  }, []);

  // Auto-save trial metadata
  const saveTrial = useCallback(async (updates: Record<string, any>) => {
    if (!id) return;
    await supabase.from("mock_trials").update(updates).eq("id", id);
  }, [id]);

  useEffect(() => {
    if (!trial) return;
    const timer = setTimeout(() => {
      saveTrial({ title, description, judge_name: judgeName });
    }, 800);
    return () => clearTimeout(timer);
  }, [title, description, judgeName, saveTrial, trial]);

  // CASES
  const addCase = async () => {
    if (!id) return;
    const position = cases.length;
    const { error } = await supabase.from("mock_trial_cases").insert({
      mock_trial_id: id,
      position,
      case_number: `${String(position + 1).padStart(3, "0")}/${new Date().getFullYear()}`,
      title: `Processo ${position + 1}`,
    });
    if (error) toast.error("Erro ao adicionar processo");
    else refetchCases();
  };

  const deleteCase = async (caseId: string) => {
    const alvo: any = (cases as any[]).find((x: any) => x.id === caseId);
    if (activeJobId) {
      toast.error("Há uma geração em andamento neste júri. Espere terminar (ou cancele) antes de excluir um processo.");
      return;
    }
    const nome = alvo?.title || alvo?.case_number || "este processo";
    if (!window.confirm(`Excluir "${nome}"?\n\nIsso apaga também as seções, imagens, sessões, respostas, avaliações e distribuição de grupos deste processo. Não dá para desfazer.`)) return;
    const { error } = await supabase.from("mock_trial_cases").delete().eq("id", caseId);
    if (error) { toast.error("Não foi possível excluir: " + error.message); return; }
    refetchCases();
    toast.success("Processo excluído");
  };

  // Volta o(s) processo(s) ao estado "não iniciado": fase, cronômetro e pausa. Opcionalmente apaga respostas e avaliações.
  const resetCaseSessions = async (caseIds: string[], label: string) => {
    const sessionIds = sessions.filter((s: any) => caseIds.includes(s.case_id)).map((s: any) => s.id);
    if (sessionIds.length === 0) { toast.info("Nada a reiniciar: este júri ainda não foi iniciado."); return; }
    if (!window.confirm(`Reiniciar ${label}? A fase atual e o cronômetro voltam ao início, como se o júri não tivesse começado.`)) return;
    const clearData = window.confirm("Apagar também as respostas dos formulários e as avaliações (de IA e do juiz) desta sessão?\n\nOK = apagar (definitivo)\nCancelar = manter");
    if (clearData) {
      const { error: evErr } = await supabase.from("mock_trial_evaluations").delete().in("session_id", sessionIds);
      const { error: rsErr } = await supabase.from("mock_trial_responses").delete().in("session_id", sessionIds);
      if (evErr || rsErr) { toast.error("Erro ao apagar respostas/avaliações: " + (evErr || rsErr)!.message); return; }
    }
    const { error } = await supabase.from("mock_trial_sessions").update({
      status: "pending",
      current_phase_started_at: null,
      phase_duration_seconds: null,
      is_paused: false,
      paused_remaining_seconds: null,
    }).in("id", sessionIds);
    if (error) { toast.error("Erro ao reiniciar: " + error.message); return; }
    toast.success(`${label} reiniciado`);
    refetchSessions();
  };

  const saveCaseContent = async (caseId: string, content: string) => {
    const alvo: any = (cases as any[]).find((x: any) => x.id === caseId);
    const porPartes = Array.isArray(alvo?.sections_json) && alvo.sections_json.length > 0;
    // Texto editado à mão e construção por partes não convivem: a próxima seção gerada remontaria o processo
    // e apagaria a edição. Ao salvar o texto inteiro, a construção por partes é encerrada e o texto passa a valer.
    if (porPartes && !window.confirm("Este processo foi montado por partes. Salvar o texto completo encerra a construção por partes (as seções deixam de existir) e mantém o texto como você editou. Continuar?")) return;
    const { error } = await supabase.from("mock_trial_cases")
      .update(porPartes ? { process_content: content, sections_json: [] } : { process_content: content })
      .eq("id", caseId);
    if (error) { toast.error("Não foi possível salvar o processo: " + error.message); return; }
    refetchCases();
    toast.success("Processo salvo");
  };

  const extractPdfText = async (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        // Send as base64 to edge function for extraction
        const base64 = (reader.result as string).split(",")[1];
        resolve(base64);
      };
      reader.onerror = () => reject(new Error("Erro ao ler arquivo"));
      reader.readAsDataURL(file);
    });
  };

  // ---- Job-based generation (async, multi-step, validated) ----
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [jobProgress, setJobProgress] = useState<any>(null);
  // Última geração que falhou (ou foi cancelada/travou): fica visível com o motivo e o botão Retomar
  const [failedJob, setFailedJob] = useState<any>(null);

  const jobAction = async (action: "cancel" | "resume" | "expire", jobId: string) => {
    const { data, error } = await supabase.functions.invoke("mock-trial-job", { body: { action, jobId } });
    if (error || data?.error) throw new Error(data?.error || error?.message || "Erro");
    return data;
  };
  const cancelJob = async () => {
    if (!activeJobId) return;
    if (!window.confirm("Cancelar a geração? O que já foi gerado fica salvo e você pode retomar depois.")) return;
    try {
      await jobAction("cancel", activeJobId);
      toast.info("Geração cancelada");
    } catch (e: any) { toast.error("Não foi possível cancelar: " + e.message); }
  };
  const resumeJob = async () => {
    if (!failedJob) return;
    try {
      await jobAction("resume", failedJob.id);
      setActiveJobId(failedJob.id);
      setJobProgress({ ...failedJob, status: "generating_section", last_error: null, current_step: "Retomando" });
      setFailedJob(null);
    } catch (e: any) { toast.error("Não foi possível retomar: " + e.message); }
  };

  // On mount / trial change: resume tracking any in-flight job for this trial
  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    (async () => {
      const { data } = await (supabase as any)
        .from("mock_trial_generation_jobs")
        .select("*")
        .eq("mock_trial_id", id)
        .in("status", ["queued", "planning", "generating_section", "generating_annex", "assembling"])
        .order("created_at", { ascending: false })
        .limit(1);
      if (cancelled) return;
      const job = (data || [])[0];
      if (job) {
        setActiveJobId(job.id);
        setJobProgress(job);
      } else {
        // sem geração rodando: mostra a última que falhou nas últimas 24 h, se nenhuma outra terminou depois
        const { data: ult } = await (supabase as any)
          .from("mock_trial_generation_jobs")
          .select("*")
          .eq("mock_trial_id", id)
          .order("created_at", { ascending: false })
          .limit(1);
        const u = (ult || [])[0];
        if (!cancelled && u?.status === "failed" && Date.now() - new Date(u.updated_at).getTime() < 24 * 3600 * 1000) setFailedJob(u);
      }
    })();
    return () => { cancelled = true; };
  }, [id]);

  useEffect(() => {
    if (!activeJobId) return;
    let cancelled = false;
    const fetchJob = async () => {
      const { data } = await (supabase as any)
        .from("mock_trial_generation_jobs")
        .select("*")
        .eq("id", activeJobId)
        .single();
      if (cancelled || !data) return;
      setJobProgress(data);
      if (data.status === "completed") {
        toast.success("Processo gerado com sucesso!");
        setActiveJobId(null);
        setRegeneratingCaseId(null);
        setAiGenerating(false);
        setAiDialogOpen(false);
        setAiObjectives("");
        setAiPdfFile(null);
        refetchCases();
      } else if (data.status === "failed") {
        toast.error(data.last_error || "Falha na geração do processo");
        setFailedJob(data);
        setActiveJobId(null);
        setRegeneratingCaseId(null);
        setAiGenerating(false);
      }
    };
    fetchJob();
    const ch = supabase
      .channel(`mt-job-${activeJobId}`)
      .on("postgres_changes", {
        event: "UPDATE",
        schema: "public",
        table: "mock_trial_generation_jobs",
        filter: `id=eq.${activeJobId}`,
      }, (payload) => {
        setJobProgress(payload.new);
        const s = (payload.new as any).status;
        if (s === "completed" || s === "failed") fetchJob();
      })
      .subscribe();
    return () => { cancelled = true; supabase.removeChannel(ch); };
  }, [activeJobId, refetchCases]);

  // Vigia: geração sem nenhum sinal há mais de 5 minutos é dada como travada (o servidor confere o prazo)
  useEffect(() => {
    if (!activeJobId) return;
    const t = setInterval(async () => {
      const ultimo = jobProgress?.updated_at ? new Date(jobProgress.updated_at).getTime() : Date.now();
      if (Date.now() - ultimo < 5 * 60 * 1000) return;
      try { await jobAction("expire", activeJobId); } catch { /* tenta no próximo ciclo */ }
    }, 30_000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeJobId, jobProgress?.updated_at]);

  const generateWithAI = async () => {
    if (!aiObjectives.trim() && !aiPdfFile) {
      toast.error("Informe os objetivos ou envie um PDF");
      return;
    }

    // SKELETON MODE: criar caso vazio e gerar esqueleto por partes
    if (aiMode === "skeleton") {
      setAiGenerating(true);
      let criadoId: string | null = null;
      try {
        const caseNumber = `${String(cases.length + 1).padStart(3, "0")}/${new Date().getFullYear()}`;
        // Cria o case row primeiro
        const { data: newCase, error: insErr } = await supabase
          .from("mock_trial_cases")
          .insert({
            mock_trial_id: id!,
            position: cases.length,
            case_number: caseNumber,
            title: "Gerando esqueleto…",
            learning_objectives: aiObjectives,
            generation_status: "skeleton_generating",
          })
          .select()
          .single();
        if (insErr || !newCase) throw new Error(insErr?.message || "Erro ao criar processo");
        criadoId = newCase.id;

        const { data, error } = await supabase.functions.invoke("mock-trial-skeleton", {
          body: {
            caseId: newCase.id,
            learningObjectives: aiObjectives,
            caseNumber,
          },
        });
        if (error || !data?.ok) {
          throw new Error(error?.message || data?.error || "Falha ao gerar esqueleto");
        }
        toast.success("Esqueleto gerado — agora gere cada parte individualmente");
        setAiDialogOpen(false);
        setAiObjectives("");
        setSkeletonCaseId(newCase.id);
        await refetchCases();
      } catch (e: any) {
        // Não deixa para trás um processo vazio "Gerando esqueleto…"
        if (criadoId) {
          await supabase.from("mock_trial_cases").delete().eq("id", criadoId);
          refetchCases();
        }
        toast.error(e.message || "Erro ao gerar esqueleto");
      } finally {
        setAiGenerating(false);
      }
      return;
    }

    // FULL MODE (legado): geração tudo-de-uma-vez
    setAiGenerating(true);
    try {
      let pdfContent: string | undefined;
      if (aiPdfFile) {
        pdfContent = await extractPdfText(aiPdfFile);
      }
      const caseNumber = `${String(cases.length + 1).padStart(3, "0")}/${new Date().getFullYear()}`;
      const { data, error } = await supabase.functions.invoke("mock-trial-job", {
        body: {
          mockTrialId: id,
          mode: "create",
          learningObjectives: aiObjectives,
          caseNumber,
          pdfContent,
        },
      });
      if (error || !data?.jobId) {
        throw new Error(error?.message || data?.error || "Falha ao iniciar geração");
      }
      setActiveJobId(data.jobId);
      toast.info("Geração iniciada — acompanhe o progresso na tela");
    } catch (e: any) {
      toast.error(e.message || "Erro ao gerar processo");
      setAiGenerating(false);
    }
  };

  const regenerateCase = async (existingCase: any) => {
    const objectives = (existingCase.learning_objectives || "").trim();
    if (!objectives) {
      toast.error("Este processo não tem objetivos de aprendizagem salvos. Edite-o ou gere um novo.");
      return;
    }
    if (!confirm(`Substituir o conteúdo do processo "${existingCase.title}" por uma nova geração de IA? O conteúdo atual será perdido.`)) {
      return;
    }
    setRegeneratingCaseId(existingCase.id);
    try {
      const { data, error } = await supabase.functions.invoke("mock-trial-job", {
        body: {
          mockTrialId: id,
          caseId: existingCase.id,
          mode: "regenerate",
          learningObjectives: objectives,
          caseNumber: existingCase.case_number,
        },
      });
      if (error || !data?.jobId) {
        throw new Error(error?.message || data?.error || "Falha ao iniciar regeneração");
      }
      setActiveJobId(data.jobId);
      toast.info("Regeneração iniciada — acompanhe o progresso na tela");
    } catch (e: any) {
      toast.error(e.message || "Erro ao regenerar processo");
      setRegeneratingCaseId(null);
    }
  };


  const initGroupsRanRef = useRef(false);
  const initGroups = async () => {
    if (!id || initGroupsRanRef.current) return;
    initGroupsRanRef.current = true;
    const inserts = Array.from({ length: 5 }, (_, i) => ({
      mock_trial_id: id,
      group_number: i + 1,
      name: `Grupo ${i + 1}`,
    }));
    // ON CONFLICT DO NOTHING via unique constraint (mock_trial_id, group_number)
    await supabase.from("mock_trial_groups").upsert(inserts, { onConflict: "mock_trial_id,group_number", ignoreDuplicates: true });
    refetchGroups();
  };

  useEffect(() => {
    if (id && groupsFetched && groups.length === 0 && !initGroupsRanRef.current) {
      initGroups();
    }
  }, [id, groupsFetched, groups.length]);

  const addStudent = async () => {
    if (!id || !newStudentName.trim()) return;
    const emailNovo = newStudentEmail.trim().toLowerCase();
    if (emailNovo && students.some((s: any) => (s.student_email || "").trim().toLowerCase() === emailNovo)) {
      toast.error("Já existe um aluno com este e-mail neste júri.");
      return;
    }
    const { error } = await supabase.from("mock_trial_students").insert({
      mock_trial_id: id,
      group_id: selectedGroupForAdd || null,
      student_name: newStudentName.trim(),
      student_email: newStudentEmail.trim() || null,
    });
    if (error) toast.error("Erro ao adicionar aluno");
    else {
      setNewStudentName("");
      setNewStudentEmail("");
      refetchStudents();
    }
  };

  const addBatchStudents = async () => {
    if (!id || !batchStudentsText.trim()) { toast.error("Cole os dados dos alunos."); return; }
    setBatchStudentsLoading(true);

    const existentes = new Set(students.map((s: any) => (s.student_email || "").trim().toLowerCase()).filter(Boolean));
    const { students: novos, duplicates, invalid } = parseBatchStudents(batchStudentsText, existentes);
    const avisos = [
      duplicates.length ? `${duplicates.length} e-mail(s) repetido(s) ignorado(s)` : "",
      invalid.length ? `${invalid.length} linha(s) inválida(s) ignorada(s): ${invalid.slice(0, 2).join(" | ")}${invalid.length > 2 ? "…" : ""}` : "",
    ].filter(Boolean).join(". ");

    if (novos.length === 0) {
      toast.error(`Nenhum aluno novo para importar.${avisos ? " " + avisos : ""}`);
      setBatchStudentsLoading(false);
      return;
    }

    const inserts = novos.map((st) => ({ mock_trial_id: id, group_id: null, student_name: st.name, student_email: st.email }));
    const { error } = await supabase.from("mock_trial_students").insert(inserts);
    setBatchStudentsLoading(false);
    if (error) { toast.error("Erro ao importar alunos."); return; }
    setBatchStudentsText("");
    toast.success(`${inserts.length} aluno(s) importado(s). Distribua-os nos grupos abaixo.${avisos ? " " + avisos : ""}`);
    refetchStudents();
  };

  const removeStudent = async (studentId: string) => {
    await supabase.from("mock_trial_students").delete().eq("id", studentId);
    refetchStudents();
  };

  const moveStudent = async (studentId: string, newGroupId: string) => {
    await supabase.from("mock_trial_students").update({ group_id: newGroupId }).eq("id", studentId);
    refetchStudents();
  };

  const distributeUnassignedStudents = async () => {
    const unassigned = students.filter(s => !s.group_id);
    if (unassigned.length === 0 || groups.length === 0) return;
    // Equilibra contando quem já está em cada grupo (antes começava sempre pelo primeiro grupo)
    const contagem: Record<string, number> = {};
    for (const st of students) if (st.group_id) contagem[st.group_id] = (contagem[st.group_id] || 0) + 1;
    const destino = balanceStudents(unassigned.map(s => s.id), groups.map(g => ({ id: g.id, group_number: g.group_number })), contagem);
    const results = await Promise.all(
      unassigned.map((s) =>
        supabase.from("mock_trial_students").update({ group_id: destino[s.id] }).eq("id", s.id)
      )
    );
    if (results.some(r => r.error)) toast.error("Erro ao distribuir alunos");
    else toast.success("Alunos distribuídos nos grupos!");
    refetchStudents();
  };

  const deleteGroup = async (groupId: string) => {
    const grp = groups.find(g => g.id === groupId);
    const studentCount = students.filter(s => s.group_id === groupId).length;
    const confirmMsg = studentCount > 0
      ? `Excluir "${grp?.name}"? Os ${studentCount} aluno(s) deste grupo também serão removidos e as distribuições do grupo serão apagadas.`
      : `Excluir "${grp?.name}"? Distribuições associadas serão apagadas.`;
    if (!window.confirm(confirmMsg)) return;
    // Cascade manually: students, assignments, then group
    await supabase.from("mock_trial_students").delete().eq("group_id", groupId);
    await supabase.from("mock_trial_assignments").delete().eq("group_id", groupId);
    const { error } = await supabase.from("mock_trial_groups").delete().eq("id", groupId);
    if (error) { toast.error("Erro ao excluir grupo: " + error.message); return; }
    toast.success("Grupo excluído");
    refetchGroups();
    refetchStudents();
    refetchAssignments();
  };

  // DISTRIBUTION
  const generateAutoDistribution = async () => {
    if (groups.length < 3 || cases.length === 0) {
      toast.error("Necessário pelo menos 3 grupos e 1 processo");
      return;
    }

    const caseIds = cases.map(c => c.id);
    const anteriores = (assignments as any[]).filter(a => caseIds.includes(a.case_id));
    if (anteriores.length > 0 && !window.confirm("Já existe distribuição de papéis. Gerar de novo substitui TODA a distribuição atual, inclusive os ajustes manuais. Continuar?")) return;

    const dist = generateDistribution(
      groups.map(g => ({ id: g.id, group_number: g.group_number })),
      cases.map(c => ({ id: c.id, position: c.position }))
    );

    const inserts = dist.flatMap(d =>
      d.assignments.map(a => ({
        case_id: d.caseId,
        group_id: a.groupId,
        role: a.role,
      }))
    );

    // Grupo sem aluno nos papéis sorteados: avisa antes de gravar
    const semAluno = Array.from(new Set(inserts.map(i => i.group_id)))
      .filter(gid => !students.some((st: any) => st.group_id === gid))
      .map(gid => groups.find(g => g.id === gid)?.name || "grupo");
    if (semAluno.length > 0 && !window.confirm(`Estes grupos entrariam na distribuição sem nenhum aluno: ${semAluno.join(", ")}. Gerar mesmo assim?`)) return;

    const { error: delErr } = await supabase.from("mock_trial_assignments").delete().in("case_id", caseIds);
    if (delErr) { toast.error("Não foi possível limpar a distribuição anterior: " + delErr.message); return; }
    const { error } = await supabase.from("mock_trial_assignments").insert(inserts);
    if (error) {
      // devolve o que existia: a distribuição anterior não se perde por causa de uma falha
      if (anteriores.length > 0) {
        await supabase.from("mock_trial_assignments").insert(anteriores.map(a => ({ case_id: a.case_id, group_id: a.group_id, role: a.role })));
        refetchAssignments();
      }
      toast.error("Erro ao gerar distribuição: " + error.message + (anteriores.length > 0 ? " (a distribuição anterior foi mantida)" : ""));
    } else {
      toast.success("Distribuição gerada!");
      refetchAssignments();
    }
  };

  // Manually change a single group's role on a single case (or remove)
  const updateAssignment = async (caseId: string, groupId: string, newRole: string) => {
    // newRole: "prosecution" | "defense" | "jury" | "none"
    if (newRole === "none") {
      const { error } = await supabase
        .from("mock_trial_assignments")
        .delete()
        .eq("case_id", caseId)
        .eq("group_id", groupId);
      if (error) toast.error("Erro ao remover atribuição");
      else {
        toast.success("Grupo removido deste processo");
        refetchAssignments();
      }
      return;
    }

    // Prevent two groups holding the same role on the same case: remove any other group with same role
    const conflict = (assignments as any[]).find(
      (a) => a.case_id === caseId && a.role === newRole && a.group_id !== groupId,
    );
    if (conflict) {
      await supabase.from("mock_trial_assignments").delete().eq("id", conflict.id);
    }

    // Upsert: delete previous row of this group on this case, then insert
    await supabase
      .from("mock_trial_assignments")
      .delete()
      .eq("case_id", caseId)
      .eq("group_id", groupId);

    const { error } = await supabase
      .from("mock_trial_assignments")
      .insert({ case_id: caseId, group_id: groupId, role: newRole });

    if (error) toast.error("Erro ao atualizar atribuição");
    else {
      toast.success("Atribuição atualizada");
      refetchAssignments();
    }
  };
  const addForm = async (targetRole: string) => {
    if (!id) return;
    const roleLabels: Record<string, string> = { prosecution: "Acusação", defense: "Defesa", jury: "Júri" };
    const { error } = await supabase.from("mock_trial_forms").insert({
      mock_trial_id: id,
      target_role: targetRole,
      title: `Formulário - ${roleLabels[targetRole] || targetRole}`,
      // O formulário do júri já nasce com as perguntas que a avaliação precisa (perguntas, fatos decisivos, veredito e justificativa).
      ...(targetRole === "jury" ? { fields_json: JURY_RESPONSE_TEMPLATE.fields as any } : {}),
    });
    if (error) toast.error("Erro ao criar formulário");
    else refetchForms();
  };

  const deleteForm = async (formId: string) => {
    await supabase.from("mock_trial_forms").delete().eq("id", formId);
    refetchForms();
  };

  const saveFormFields = (formId: string, fields: FormField[]) => {
    setFormDrafts((prev) => ({ ...prev, [formId]: fields }));

    const existingTimer = formSaveTimersRef.current[formId];
    if (existingTimer) window.clearTimeout(existingTimer);

    formSaveTimersRef.current[formId] = window.setTimeout(async () => {
      const { error } = await supabase
        .from("mock_trial_forms")
        .update({ fields_json: fields as any })
        .eq("id", formId);

      if (error) {
        toast.error("Erro ao salvar formulário");
        return;
      }

      queryClient.setQueryData(["mock-trial-forms", id], (current: any[] | undefined) =>
        current?.map((form) => (form.id === formId ? { ...form, fields_json: fields } : form)) || []
      );

      delete formSaveTimersRef.current[formId];
    }, 500);
  };

  const [mtTab, setMtTab] = useState("cases");
  const roleLabels: Record<string, string> = { prosecution: "Acusação", defense: "Defesa", jury: "Júri" };
  const MT_STEPS = [
    { label: "Preparar", tabs: [{ value: "cases", label: "Processos", icon: FileText }] },
    { label: "Distribuir", tabs: [{ value: "groups", label: "Grupos", icon: Users }, { value: "distribution", label: "Distribuição", icon: Shuffle }] },
    { label: "Aplicar", tabs: [{ value: "forms", label: "Formulários", icon: ClipboardList }, { value: "judge", label: "Painel do Juiz", icon: Gavel }] },
    { label: "Resultados", tabs: [{ value: "results", label: "Resultados", icon: BarChart3 }, { value: "student-scores", label: "Notas dos Alunos", icon: Users }] },
  ];
  const currentStepIndex = Math.max(0, MT_STEPS.findIndex((st) => st.tabs.some((t) => t.value === mtTab)));

  const accessCode = trial?.access_code || "";
  const judgeLink = trial ? `${window.location.origin}/mock-trial/judge/${accessCode}` : "";

  if (isLoading) return <div className="p-6"><div className="animate-pulse h-8 bg-muted rounded w-1/3" /></div>;

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <ModuleHelpGuide moduleKey="mock_trial" />
      <div className="space-y-3">
        <Button variant="ghost" size="sm" className="-ml-2" onClick={() => navigate("/mock-trials")}>
          <ArrowLeft className="h-4 w-4" /> Júris
        </Button>
        <PageHeader
          eyebrow="Júri Simulado · Editar"
          title={
            <Input
              aria-label="Título do Júri Simulado"
              value={title}
              onChange={e => setTitle(e.target.value)}
              className="h-auto border-0 bg-transparent p-0 font-heading text-[2rem] font-medium leading-[1.1] shadow-none focus-visible:ring-0 md:text-[2rem]"
              placeholder="Título do Júri Simulado"
            />
          }
          actions={
            <>
              <StatusBadge tone={trial?.status === "active" ? "ok" : trial?.status === "finished" ? "neutral" : "warn"} dot>
                {trial?.status === "active" ? "Ativo" : trial?.status === "finished" ? "Finalizado" : "Rascunho"}
              </StatusBadge>
              {accessCode && (
                <Button size="sm" variant="outline" title="Copiar PIN de acesso" onClick={() => { navigator.clipboard.writeText(accessCode); toast.success("PIN copiado!"); }}>
                  <span className="label-mono mr-2">PIN</span><span className="font-mono tracking-widest">{accessCode}</span>
                </Button>
              )}
        <Button
          size="sm"
          variant="outline"
          onClick={() => resetCaseSessions(cases.map((c: any) => c.id), "todos os processos")}
          title="Voltar todos os processos ao estado não iniciado"
        >
          <RefreshCw className="h-4 w-4 mr-1" /> Reiniciar
        </Button>
        {trial?.status !== "active" ? (
          <Button
            size="sm"
            onClick={async () => {
              const { error } = await supabase.from("mock_trials").update({ status: "active" }).eq("id", id!);
              if (error) { toast.error("Erro ao ativar"); return; }
              toast.success("Júri Simulado ativado! Os alunos já podem acessar.");
              queryClient.invalidateQueries({ queryKey: ["mock-trial", id] });
            }}
          >
            <Gavel className="h-4 w-4 mr-1" /> Ativar
          </Button>
        ) : (
          <Button
            size="sm"
            variant="outline"
            onClick={async () => {
              const { error } = await supabase.from("mock_trials").update({ status: "draft" }).eq("id", id!);
              if (error) { toast.error("Erro ao desativar"); return; }
              toast.success("Júri Simulado desativado");
              queryClient.invalidateQueries({ queryKey: ["mock-trial", id] });
            }}
          >
            Desativar
          </Button>
        )}
            </>
          }
        />
      </div>

      {activeJobId && jobProgress && (
        <Card className="border-primary/40 bg-primary/5 sticky top-2 z-20 shadow-lg">
          <CardHeader className="pb-3">
            <CardTitle className="font-heading text-lg font-medium flex items-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin text-primary" />
              {jobProgress.mode === "regenerate" ? "Regenerando processo" : "Gerando novo processo"}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>{jobProgress.current_step || "Aguardando…"}</span>
              <span className="font-mono">{Math.min(100, Math.round(jobProgress.progress || 0))}%</span>
            </div>
            <Progress value={Math.min(100, jobProgress.progress || 0)} />
            {typeof jobProgress.completed_steps === "number" && typeof jobProgress.total_steps === "number" && jobProgress.total_steps > 0 && (
              <p className="text-xs text-muted-foreground">
                Etapa {jobProgress.completed_steps} de {jobProgress.total_steps} • Status: {jobProgress.status}
              </p>
            )}
            {Array.isArray(jobProgress.validation_issues) && jobProgress.validation_issues.length > 0 && (
              <div className="rounded-md border border-warning/40 bg-warning/5 p-2 text-xs text-warning-ink flex gap-2">
                <AlertTriangle className="h-3 w-3 mt-0.5 shrink-0" />
                <div>
                  <strong>Avisos de validação:</strong>
                  <ul className="list-disc ml-4 mt-1 space-y-0.5">
                    {jobProgress.validation_issues.slice(-5).map((iss: string, i: number) => (
                      <li key={i}>{iss}</li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
            <p className="text-[11px] text-muted-foreground">
              A geração roda em segundo plano (até ~6 min). Você pode navegar por outras abas — o progresso continua.
            </p>
            <Button size="sm" variant="outline" onClick={cancelJob}>Cancelar geração</Button>
          </CardContent>
        </Card>
      )}

      {!activeJobId && failedJob && (
        <Card className="border-destructive/40 bg-destructive/5">
          <CardContent className="py-3 space-y-2">
            <p className="text-sm font-medium flex items-center gap-2"><AlertTriangle className="h-4 w-4 text-destructive" />A última geração de processo não terminou</p>
            <p className="text-xs text-muted-foreground">{failedJob.last_error || "Falha na geração."} Etapa {failedJob.completed_steps ?? 0} de {failedJob.total_steps ?? "?"}: o que já foi gerado está salvo.</p>
            <div className="flex gap-2">
              <Button size="sm" onClick={resumeJob}>Retomar de onde parou</Button>
              <Button size="sm" variant="ghost" onClick={() => setFailedJob(null)}>Dispensar</Button>
            </div>
          </CardContent>
        </Card>
      )}

      <Tabs value={mtTab} onValueChange={setMtTab} className="space-y-6">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {MT_STEPS.map((st, i) => (
            <button
              key={st.label}
              type="button"
              onClick={() => setMtTab(st.tabs[0].value)}
              className={`flex items-center gap-3 rounded-lg border p-3 text-left transition-colors ${i === currentStepIndex ? "border-primary bg-brand-soft" : "hover:bg-muted"}`}
            >
              <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full font-mono text-xs font-medium ${i === currentStepIndex ? "bg-primary text-primary-foreground" : "bg-sunken text-muted-foreground"}`}>{i + 1}</span>
              <span className="min-w-0">
                <span className="block text-sm font-medium">{st.label}</span>
                <span className="block truncate text-xs text-muted-foreground">{st.tabs.map((t) => t.label).join(" · ")}</span>
              </span>
            </button>
          ))}
        </div>
        <TabsListLine className="flex-wrap">
          {MT_STEPS[currentStepIndex].tabs.map((t) => (
            <TabsTriggerLine key={t.value} value={t.value}><t.icon className="h-4 w-4" />{t.label}</TabsTriggerLine>
          ))}
        </TabsListLine>

        {/* PROCESSOS TAB */}
        <TabsContent value="cases" className="space-y-4">
          <div className="flex gap-2 flex-wrap">
            <Button onClick={addCase} disabled={!!activeJobId}><Plus className="h-4 w-4 mr-1" />Adicionar Processo</Button>
            <Button variant="secondary" onClick={() => setAiDialogOpen(true)} disabled={!!activeJobId}>
              <Sparkles className="h-4 w-4 mr-1" />
              {activeJobId ? "Gerando..." : "Gerar com IA"}
            </Button>
            <Button variant="outline" onClick={() => setBankOpen(true)} disabled={!!activeJobId}>
              <Library className="h-4 w-4 mr-1" />Banco de Processos
            </Button>
          </div>

          {cases.map((c: any) => (
            <Card key={c.id}>
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex-1 min-w-[260px] space-y-1">
                    <InlineEditInput
                      value={c.title || ""}
                      onCommit={async (v) => {
                        await supabase.from("mock_trial_cases").update({ title: v }).eq("id", c.id);
                        queryClient.setQueryData(["mock-trial-cases", id], (curr: any[] | undefined) =>
                          curr?.map(x => x.id === c.id ? { ...x, title: v } : x) || []
                        );
                      }}
                      className="text-base font-semibold border-none px-0 focus-visible:ring-0 h-auto"
                      placeholder="Título do processo"
                    />
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-muted-foreground">Processo nº</span>
                      <InlineEditInput
                        value={c.case_number || ""}
                        onCommit={async (v) => {
                          await supabase.from("mock_trial_cases").update({ case_number: v }).eq("id", c.id);
                          queryClient.setQueryData(["mock-trial-cases", id], (curr: any[] | undefined) =>
                            curr?.map(x => x.id === c.id ? { ...x, case_number: v } : x) || []
                          );
                        }}
                        className="h-7 text-xs w-40"
                        placeholder="000/2026"
                      />
                    </div>
                  </div>
                  <div className="flex gap-1 flex-wrap">
                    <Button size="sm" variant="outline" onClick={() => { setEditingCaseId(c.id); setEditingCaseContent(c.process_content || ""); }}>
                      <FileText className="h-3 w-3 mr-1" />Editar Processo
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => regenerateCase(c)}
                      disabled={regeneratingCaseId === c.id || !!activeJobId || !c.learning_objectives}
                      title={c.learning_objectives ? "Substituir o conteúdo deste processo por uma nova geração de IA" : "Sem objetivos de aprendizagem salvos para regenerar"}
                    >
                      <Sparkles className="h-3 w-3 mr-1" />
                      {regeneratingCaseId === c.id ? "Regenerando..." : "Regerar com IA"}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => saveCaseToBank(c)}
                      disabled={savingToBankId === c.id || (!c.process_content && !(Array.isArray(c.sections_json) && c.sections_json.some((s: any) => s?.content && String(s.content).trim())))}
                      title="Salvar este processo no banco para reutilizar em outros Júris Simulados"
                    >
                      <Save className="h-3 w-3 mr-1" />
                      {savingToBankId === c.id ? "Salvando..." : "Salvar no banco"}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => resetCaseSessions([c.id], `o processo ${c.case_number || ""}`.trim())}
                      title="Voltar este processo ao estado não iniciado"
                    >
                      <RefreshCw className="h-3 w-3 mr-1" />Reiniciar
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => deleteCase(c.id)}><Trash2 className="h-3 w-3" /></Button>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                <WitnessesEditor
                  caseId={c.id}
                  characters={(c.characters_json as any[]) || []}
                  onChange={(updated) => {
                    queryClient.setQueryData(["mock-trial-cases", id], (curr: any[] | undefined) =>
                      curr?.map(x => x.id === c.id ? { ...x, characters_json: updated } : x) || []
                    );
                  }}
                />
                {Array.isArray(c.sections_json) && c.sections_json.length > 0 && (
                  <MockTrialSectionsBuilder
                    caseId={c.id}
                    sections={c.sections_json as any}
                    onChange={(updated) => {
                      queryClient.setQueryData(["mock-trial-cases", id], (curr: any[] | undefined) =>
                        curr?.map(x => x.id === c.id ? { ...x, sections_json: updated } : x) || []
                      );
                    }}
                  />
                )}
                {c.process_content && (!Array.isArray(c.sections_json) || c.sections_json.length === 0) && (
                  <p className="text-xs text-muted-foreground mt-2 line-clamp-3">{c.process_content.substring(0, 200)}...</p>
                )}
                <TeacherGuidePanel
                  caseId={c.id}
                  teacherGuide={(c as any).teacher_guide || null}
                  hasContent={!!c.process_content || (Array.isArray(c.sections_json) && c.sections_json.some((s: any) => s?.content && String(s.content).trim()))}
                  onUpdated={(newGuide) => {
                    queryClient.setQueryData(["mock-trial-cases", id], (curr: any[] | undefined) =>
                      curr?.map(x => x.id === c.id ? { ...x, teacher_guide: newGuide } : x) || []
                    );
                  }}
                />
                <CaseImagesPanel caseId={c.id} />
              </CardContent>
            </Card>
          ))}

          {/* AI Generation Dialog */}
          <Dialog open={aiDialogOpen} onOpenChange={setAiDialogOpen}>
            <DialogContent className="max-w-lg">
              <DialogHeader>
                <DialogTitle>Gerar Processo com IA</DialogTitle>
              </DialogHeader>
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setAiMode("skeleton")}
                    className={`text-left rounded-lg border p-3 text-xs transition-colors ${aiMode === "skeleton" ? "border-primary bg-primary/5" : "hover:bg-muted/50"}`}
                  >
                    <p className="font-semibold mb-1">📋 Por Partes (recomendado)</p>
                    <p className="text-muted-foreground">Gera o esqueleto com 10 seções. Você gera cada parte completa individualmente, garantindo qualidade.</p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setAiMode("full")}
                    className={`text-left rounded-lg border p-3 text-xs transition-colors ${aiMode === "full" ? "border-primary bg-primary/5" : "hover:bg-muted/50"}`}
                  >
                    <p className="font-semibold mb-1">⚡ Tudo de Uma Vez (legado)</p>
                    <p className="text-muted-foreground">Geração única em background. Mais rápido, mas pode falhar ou fugir do tema.</p>
                  </button>
                </div>
                <div>
                  <Label>Objetivos de Aprendizagem</Label>
                  <Textarea value={aiObjectives} onChange={e => setAiObjectives(e.target.value)} placeholder="Descreva os objetivos de aprendizagem para o caso clínico..." rows={4} />
                </div>
                <div>
                  <Label>PDF de Referência (opcional)</Label>
                  <div className="mt-1.5">
                    {aiPdfFile ? (
                      <div className="flex items-center gap-2 p-3 rounded-md border bg-muted/50">
                        <FileText className="h-4 w-4 text-primary shrink-0" />
                        <span className="text-sm truncate flex-1">{aiPdfFile.name}</span>
                        <Button variant="ghost" size="icon" className="h-6 w-6 shrink-0" onClick={() => setAiPdfFile(null)}>
                          <X className="h-3 w-3" />
                        </Button>
                      </div>
                    ) : (
                      <label className="flex items-center justify-center gap-2 p-4 rounded-md border-2 border-dashed cursor-pointer hover:border-primary/50 hover:bg-muted/30 transition-colors">
                        <Upload className="h-4 w-4 text-muted-foreground" />
                        <span className="text-sm text-muted-foreground">Clique para enviar um PDF da aula</span>
                        <input
                          type="file"
                          accept=".pdf"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) {
                              if (file.size > 20 * 1024 * 1024) {
                                toast.error("Arquivo muito grande (máx. 20MB)");
                                return;
                              }
                              setAiPdfFile(file);
                            }
                          }}
                        />
                      </label>
                    )}
                  </div>
                </div>
                <Button onClick={generateWithAI} disabled={aiGenerating || !!activeJobId || (!aiObjectives.trim() && !aiPdfFile)} className="w-full">
                  {aiGenerating ? "Gerando…" : aiMode === "skeleton" ? "Gerar Esqueleto (10 partes)" : "Gerar Processo Completo"}
                  <Sparkles className="h-4 w-4 ml-2" />
                </Button>
              </div>
            </DialogContent>
          </Dialog>

          {/* Edit Case Content Dialog */}
          <Dialog open={!!editingCaseId} onOpenChange={(open) => { if (!open) setEditingCaseId(null); }}>
            <DialogContent className="max-w-4xl max-h-[80vh]">
              <DialogHeader>
                <DialogTitle>Editar Processo</DialogTitle>
              </DialogHeader>
              <Textarea value={editingCaseContent} onChange={e => setEditingCaseContent(e.target.value)} rows={20} className="font-mono text-sm" />
              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={() => setEditingCaseId(null)}>Cancelar</Button>
                <Button onClick={() => { saveCaseContent(editingCaseId!, editingCaseContent); setEditingCaseId(null); }}>Salvar</Button>
              </div>
            </DialogContent>
          </Dialog>

          {/* Banco de Processos */}
          <MockTrialCaseBankDialog
            open={bankOpen}
            onOpenChange={setBankOpen}
            mockTrialId={id!}
            nextPosition={cases.length}
            onImported={() => refetchCases()}
          />
        </TabsContent>

        {/* GRUPOS TAB */}
        <TabsContent value="groups" className="space-y-4">
          <Card>
            <CardHeader className="flex-row items-center justify-between space-y-0">
              <CardTitle className="font-heading text-lg font-medium">Adicionar Aluno</CardTitle>
              <ImportClassStudentsButton
                type="mock_trial"
                roomId={id!}
                participantsTable="mock_trial_students"
                existingEmails={students.map((s: any) => s.student_email)}
                rowBuilder={(s) => ({ mock_trial_id: id, student_name: s.student_name, student_email: s.student_email, group_id: null })}
                onDone={() => refetchStudents()}
              />
            </CardHeader>
            <CardContent>
              <Tabs value={studentAddMode} onValueChange={(v) => setStudentAddMode(v as "single" | "batch")}>
                <TabsList className="w-full">
                  <TabsTrigger value="single" className="flex-1">Individual</TabsTrigger>
                  <TabsTrigger value="batch" className="flex-1">Em Lote</TabsTrigger>
                </TabsList>

                <TabsContent value="single" className="pt-3">
                  <div className="flex gap-2 items-end flex-wrap">
                    <div className="flex-1 min-w-[150px]">
                      <Label>Nome</Label>
                      <Input value={newStudentName} onChange={e => setNewStudentName(e.target.value)} placeholder="Nome do aluno" />
                    </div>
                    <div className="flex-1 min-w-[150px]">
                      <Label>Email</Label>
                      <Input value={newStudentEmail} onChange={e => setNewStudentEmail(e.target.value)} placeholder="email@exemplo.com" />
                    </div>
                    <div className="w-48">
                      <Label>Grupo</Label>
                      <Select value={selectedGroupForAdd} onValueChange={setSelectedGroupForAdd}>
                        <SelectTrigger><SelectValue placeholder="Distribuir depois" /></SelectTrigger>
                        <SelectContent>
                          {groups.map(g => <SelectItem key={g.id} value={g.id}>{g.name}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                    <Button onClick={addStudent} disabled={!newStudentName.trim()}>
                      <Plus className="h-4 w-4 mr-1" />Adicionar
                    </Button>
                  </div>
                </TabsContent>

                <TabsContent value="batch" className="pt-3 space-y-3">
                  <p className="text-xs text-muted-foreground">
                    Cole os dados dos alunos, um por linha. Separe nome e e-mail com <strong>;</strong> ou <strong>Tab</strong> (e-mail é opcional).
                    Os alunos entram sem grupo — distribua-os depois na lista abaixo.
                  </p>
                  <Textarea
                    placeholder={"João Silva; joao@email.com\nMaria Santos; maria@email.com\nPedro Souza"}
                    value={batchStudentsText}
                    onChange={(e) => setBatchStudentsText(e.target.value)}
                    rows={6}
                    className="font-mono text-xs"
                  />
                  <Button onClick={addBatchStudents} disabled={batchStudentsLoading || !batchStudentsText.trim()}>
                    {batchStudentsLoading ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Upload className="h-4 w-4 mr-1" />}
                    Importar {batchStudentsText.trim().split("\n").filter(l => l.trim()).length} Aluno(s)
                  </Button>
                </TabsContent>
              </Tabs>
            </CardContent>
          </Card>

          {students.some(s => !s.group_id) && (
            <Card className="border-dashed">
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <CardTitle className="font-heading text-lg font-medium">
                    Alunos sem grupo ({students.filter(s => !s.group_id).length})
                  </CardTitle>
                  <Button size="sm" variant="secondary" onClick={distributeUnassignedStudents} disabled={groups.length === 0}>
                    <Shuffle className="h-3.5 w-3.5 mr-1" />Distribuir automaticamente
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="space-y-1.5">
                {students.filter(s => !s.group_id).map(s => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between gap-2 p-2 rounded-md border border-foreground/10 bg-background/60"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-sm truncate">{s.student_name}</p>
                      {s.student_email && (
                        <p className="text-xs text-muted-foreground truncate">{s.student_email}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <Select onValueChange={(val) => moveStudent(s.id, val)}>
                        <SelectTrigger className="h-8 w-40 text-xs">
                          <SelectValue placeholder="Atribuir a um grupo" />
                        </SelectTrigger>
                        <SelectContent>
                          {groups.map(g => (
                            <SelectItem key={g.id} value={g.id}>{g.name}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-8 w-8 p-0 text-muted-foreground hover:text-destructive"
                        onClick={() => removeStudent(s.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {groups.map((g, gIdx) => {
              const groupStudents = students.filter(s => s.group_id === g.id);
              return (
                <Card
                  key={g.id}
                  className="relative overflow-hidden border-foreground/15 bg-gradient-to-b from-card to-muted/20 shadow-sm hover:shadow-md transition-shadow"
                >
                  {/* Faixa lateral estilo capa de processo */}
                  <div className="absolute left-0 top-0 bottom-0 w-1.5 bg-gradient-to-b from-primary to-primary/60" />
                  <CardHeader className="pb-2 pl-5">
                    <div className="flex items-start justify-between gap-1">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.18em] text-muted-foreground mb-1">
                          <Users className="h-3 w-3" />
                          <span>Câmara</span>
                          <span className="font-mono text-foreground/70">{String(gIdx + 1).padStart(2, "0")}</span>
                        </div>
                        <CardTitle className="font-heading text-lg font-medium truncate text-foreground">{g.name}</CardTitle>
                        <p className="text-[11px] text-muted-foreground mt-0.5">
                          {groupStudents.length} integrante(s) cadastrado(s)
                        </p>
                      </div>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 w-7 p-0 text-destructive hover:text-destructive hover:bg-destructive/10"
                        onClick={() => deleteGroup(g.id)}
                        title="Excluir grupo"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </CardHeader>
                  <CardContent className="pl-5 space-y-1.5">
                    <div className="h-px bg-foreground/10 mb-2" />
                    {groupStudents.map((s, sIdx) => (
                      <div
                        key={s.id}
                        className="flex items-center justify-between gap-2 p-2 rounded-md border border-foreground/10 bg-background/60 hover:bg-muted/40 transition-colors"
                      >
                        <div className="flex items-start gap-2 min-w-0 flex-1">
                          <span className="font-mono text-[10px] text-muted-foreground mt-0.5 shrink-0 w-5">
                            {String(sIdx + 1).padStart(2, "0")}
                          </span>
                          <div className="min-w-0">
                            <p className="font-medium text-xs leading-tight truncate text-foreground">{s.student_name}</p>
                            {s.student_email && (
                              <p className="text-[10px] text-muted-foreground truncate">{s.student_email}</p>
                            )}
                          </div>
                        </div>
                        <div className="flex gap-0.5 shrink-0">
                          <Select onValueChange={(val) => moveStudent(s.id, val)}>
                            <SelectTrigger
                              className="h-6 w-6 p-0 border-none hover:bg-muted"
                              title="Mover para outro grupo"
                            >
                              <Shuffle className="h-3 w-3" />
                            </SelectTrigger>
                            <SelectContent>
                              {groups.filter(og => og.id !== g.id).map(og => (
                                <SelectItem key={og.id} value={og.id}>{og.name}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-6 w-6 p-0 text-muted-foreground hover:text-destructive"
                            onClick={() => removeStudent(s.id)}
                          >
                            <Trash2 className="h-3 w-3" />
                          </Button>
                        </div>
                      </div>
                    ))}
                    {groupStudents.length === 0 && (
                      <p className="text-xs text-muted-foreground text-center py-3 italic">
                        Câmara sem integrantes
                      </p>
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </TabsContent>

        {/* DISTRIBUIÇÃO TAB */}
        <TabsContent value="distribution" className="space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div>
              <h3 className="text-sm font-semibold uppercase tracking-[0.15em] text-muted-foreground flex items-center gap-2">
                <ClipboardList className="h-4 w-4" />
                Pauta de Distribuição dos Autos
              </h3>
              <p className="text-xs text-muted-foreground mt-1">
                Atribua cada câmara como Acusação, Defesa ou Júri Técnico em cada processo.
              </p>
            </div>
            <Button onClick={generateAutoDistribution} variant="default">
              <Shuffle className="h-4 w-4 mr-1" />Gerar Distribuição Automática
            </Button>
          </div>

          {cases.length > 0 && groups.length > 0 && (
            <Card className="border-foreground/15 overflow-hidden bg-gradient-to-b from-card to-muted/10">
              <CardContent className="p-0 overflow-x-auto">
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="bg-muted/60 border-b-2 border-foreground/15">
                      <th className="text-left px-4 py-3 text-[10px] font-bold uppercase tracking-[0.18em] text-muted-foreground border-r border-foreground/10 min-w-[140px]">
                        Câmara / Autos
                      </th>
                      {cases.map((c: any, idx: number) => (
                        <th
                          key={c.id}
                          className="text-center px-3 py-3 border-r border-foreground/10 last:border-r-0 min-w-[180px]"
                        >
                          <div className="flex flex-col items-center gap-1">
                            <span className="font-mono text-[10px] text-muted-foreground">
                              Nº {c.case_number || String(idx + 1).padStart(3, "0")}
                            </span>
                            <span className="text-xs font-semibold text-foreground line-clamp-2 leading-tight px-1">
                              {c.title}
                            </span>
                          </div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {groups.map((g, gIdx) => (
                      <tr
                        key={g.id}
                        className={`border-b border-foreground/10 ${gIdx % 2 === 0 ? "bg-background" : "bg-muted/20"} hover:bg-primary/5 transition-colors`}
                      >
                        <td className="px-4 py-3 border-r border-foreground/10 align-middle">
                          <div className="flex items-center gap-2">
                            <div className="h-7 w-1 rounded-full bg-gradient-to-b from-primary to-primary/60" />
                            <div>
                              <div className="font-mono text-[10px] text-muted-foreground leading-tight">
                                Câmara {String(gIdx + 1).padStart(2, "0")}
                              </div>
                              <div className="font-semibold text-xs text-foreground">{g.name}</div>
                            </div>
                          </div>
                        </td>
                        {cases.map((c: any) => {
                          const assignment = assignments.find((a: any) => a.case_id === c.id && a.group_id === g.id);
                          const currentRole = assignment ? (assignment as any).role : "none";
                          const roleStyle =
                            currentRole === "prosecution"
                              ? "border-destructive/40 bg-destructive/5 text-destructive"
                              : currentRole === "defense"
                                ? "border-primary/40 bg-primary/5 text-primary"
                                : currentRole === "jury"
                                  ? "border-warning/40 bg-warning/5 text-warning-ink"
                                  : "border-dashed border-foreground/20 text-muted-foreground";
                          return (
                            <td key={c.id} className="text-center px-2 py-2 border-r border-foreground/10 last:border-r-0">
                              <Select
                                value={currentRole}
                                onValueChange={(v) => updateAssignment(c.id, g.id, v)}
                              >
                                <SelectTrigger className={`h-9 w-full mx-auto text-xs font-semibold border ${roleStyle}`}>
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="none">— Não participa</SelectItem>
                                  <SelectItem value="prosecution">⚖️ Acusação</SelectItem>
                                  <SelectItem value="defense">🛡️ Defesa</SelectItem>
                                  <SelectItem value="jury">🏛️ Júri Técnico</SelectItem>
                                </SelectContent>
                              </Select>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        {/* FORMULÁRIOS TAB */}
        <TabsContent value="forms" className="space-y-4">
          <div className="flex gap-2">
            <Button onClick={() => addForm("prosecution")} variant="destructive" size="sm">
              <Plus className="h-4 w-4 mr-1" />Formulário Acusação
            </Button>
            <Button onClick={() => addForm("defense")} size="sm">
              <Plus className="h-4 w-4 mr-1" />Formulário Defesa
            </Button>
            <Button onClick={() => addForm("jury")} variant="secondary" size="sm">
              <Plus className="h-4 w-4 mr-1" />Formulário Júri
            </Button>
          </div>

          {forms.map((form: any) => (
            <Card key={form.id}>
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <CardTitle className="font-heading text-lg font-medium">{form.title}</CardTitle>
                    <Badge variant={
                      form.target_role === "prosecution" ? "destructive" :
                      form.target_role === "defense" ? "default" : "secondary"
                    }>
                      {roleLabels[form.target_role] || form.target_role}
                    </Badge>
                  </div>
                  <Button size="sm" variant="ghost" onClick={() => deleteForm(form.id)}>
                    <Trash2 className="h-3 w-3" />
                  </Button>
                </div>
              </CardHeader>
              <CardContent>
                {form.target_role === "jury" && ((formDrafts[form.id] ?? form.fields_json ?? []) as FormField[]).length === 0 && (
                  <div className="mb-3 flex items-center justify-between gap-2 rounded-md border border-dashed p-3 text-sm">
                    <span className="text-muted-foreground">Este formulário do júri está vazio. A avaliação do júri depende do que ele registra.</span>
                    <Button size="sm" onClick={() => saveFormFields(form.id, JURY_RESPONSE_TEMPLATE.fields)}>
                      Aplicar formulário padrão
                    </Button>
                  </div>
                )}
                <FormBuilder
                  fields={(formDrafts[form.id] ?? form.fields_json ?? []) as FormField[]}
                  onChange={(fields) => saveFormFields(form.id, fields)}
                />
              </CardContent>
            </Card>
          ))}
        </TabsContent>

        {/* PAINEL DO JUIZ TAB */}
        <TabsContent value="judge" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="font-heading text-lg font-medium">Configurações do Juiz</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <Label>Nome do(a) Juiz(a)</Label>
                <Input value={judgeName} onChange={e => setJudgeName(e.target.value)} placeholder="Nome do juiz" />
              </div>
              <div>
                <Label>Código do juiz</Label>
                <div className="flex gap-2">
                  <Input readOnly value={judgeCode} placeholder="Ainda não gerado" className="font-mono uppercase tracking-widest text-center text-lg" />
                  <Button size="sm" variant="outline" onClick={generateJudgeCode}>{judgeCode ? "Gerar novo" : "Gerar"}</Button>
                  <Button size="sm" variant="outline" disabled={!judgeCode} onClick={() => { navigator.clipboard.writeText(judgeCode); toast.success("Código copiado!"); }}>
                    <Copy className="h-4 w-4" />
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground mt-1">
                  O juiz entra com o PIN do júri, o nome acima e este código. Os alunos não conhecem o código. Sem código gerado, vale só o nome (menos seguro).
                </p>
              </div>
              <div>
                <Label>Descrição</Label>
                <Textarea value={description} onChange={e => setDescription(e.target.value)} placeholder="Descrição do júri simulado" rows={3} />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="font-heading text-lg font-medium">Acesso via Portal de Avaliação</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div>
                <Label>PIN de Acesso (alunos e juiz)</Label>
                <div className="flex gap-2">
                  <Input readOnly value={accessCode} className="font-mono uppercase tracking-widest text-center text-lg" />
                  <Button size="sm" variant="outline" onClick={() => { navigator.clipboard.writeText(accessCode); toast.success("PIN copiado!"); }}>
                    <Copy className="h-4 w-4" />
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground mt-1">
                  Alunos e juiz acessam pelo Portal de Avaliação informando email e este PIN.
                </p>
              </div>
              <div>
                <Label>Link direto do Juiz (opcional)</Label>
                <div className="flex gap-2">
                  <Input readOnly value={judgeLink} />
                  <Button size="sm" variant="outline" onClick={() => { navigator.clipboard.writeText(judgeLink); toast.success("Link copiado!"); }}>
                    <Copy className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* RESULTADOS TAB */}
        <TabsContent value="results" className="space-y-6">
          <ResultsPanel
            cases={cases}
            groups={groups}
            students={students}
            assignments={assignments}
            forms={forms}
            responses={responses}
            evaluations={evaluations}
            sessions={sessions}
            evaluationForms={evaluationForms}
            onRefresh={() => { refetchEvaluations(); refetchResponses(); }}
          />
        </TabsContent>

        {/* NOTAS DOS ALUNOS TAB */}
        <TabsContent value="student-scores" className="space-y-4">
          <StudentScoresPanel
            mockTrialId={id!}
            cases={cases}
            groups={groups}
            students={students}
            assignments={assignments}
            evaluations={evaluations}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
