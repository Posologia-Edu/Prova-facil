import { useState, useEffect, useMemo, useRef } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useLanguage } from "@/i18n/LanguageContext";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { StatusBadge } from "@/components/ui/status-badge";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { ImportClassStudentsButton } from "@/components/classes/ImportClassStudentsButton";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsListLine, TabsTriggerLine } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/hooks/use-toast";
import { ArrowLeft, Plus, Trash2, Users, FileText, Settings, Play, GripVertical, Download, AlertTriangle, CheckCircle, Pencil, Check, X, Star, BookmarkPlus, FileDown, BookOpen, Save } from "lucide-react";
import ClinicalCaseBankDialog from "@/components/ClinicalCaseBankDialog";
import ClinicalCaseContent from "@/components/ClinicalCaseContent";
import { CaseScriptContent } from "@/components/simulation/PatientScriptView";
import type { PatientRoteiro } from "@/lib/vp-patient-roteiro";
import { exportFormToPDF } from "@/lib/form-pdf-export";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import FormBuilder from "@/components/forms/FormBuilder";
import type { FormField } from "@/components/forms/types";
import { Checkbox } from "@/components/ui/checkbox";
import FormTemplateDialog, { SaveAsTemplateDialog } from "@/components/forms/FormTemplateDialog";
import ModuleHelpGuide from "@/components/ModuleHelpGuide";
import { emailJaNaSala, emailValido, separarImportaveis, resumoImportacao } from "@/lib/aluno-email";
import { CompetencySelector } from "@/components/CompetencySelector";


type Participant = {
  id?: string;
  room_id: string;
  student_name: string;
  student_email: string;
  pair_index: number;
  pair_position: string;
  participant_role: string;
};

// FormField type imported from @/components/forms/types

type SimForm = {
  id?: string;
  room_id: string;
  form_type: string;
  title: string;
  content_json: FormField[];
};

export default function SimulationEditor() {
  const { roomId } = useParams<{ roomId: string }>();
  const { t } = useLanguage();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [restartOpen, setRestartOpen] = useState(false);
  const initialsOf = (name?: string | null) => (name || "").split(/s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join("") || "?";

  const { data: room, isLoading: roomLoading } = useQuery({
    queryKey: ["simulation-room", roomId],
    queryFn: async () => {
      const { data, error } = await supabase.from("simulation_rooms").select("*").eq("id", roomId!).single();
      if (error) throw error;
      return data;
    },
    enabled: !!roomId,
  });

  const { data: participants = [], refetch: refetchParticipants } = useQuery({
    queryKey: ["simulation-participants", roomId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("simulation_participants")
        .select("*")
        .eq("room_id", roomId!)
        .order("pair_index", { ascending: true })
        .order("pair_position", { ascending: true });
      if (error) throw error;
      return data;
    },
    enabled: !!roomId,
  });

  const { data: forms = [], refetch: refetchForms } = useQuery({
    queryKey: ["simulation-forms", roomId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("simulation_forms")
        .select("*")
        .eq("room_id", roomId!)
        .order("created_at", { ascending: true });
      if (error) throw error;
      return data as any[];
    },
    enabled: !!roomId,
  });

  const [caseBankOpen, setCaseBankOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [profName, setProfName] = useState("");
  const [profEmail, setProfEmail] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editEmail, setEditEmail] = useState("");

  const professor = participants.find((p: any) => p.participant_role === "professor");
  const students = participants.filter((p: any) => p.participant_role === "student");

  const isValidEmail = (email: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

  const addParticipant = async (role: string) => {
    const name = role === "professor" ? profName : newName;
    const email = role === "professor" ? profEmail : newEmail;
    if (!name.trim()) return;
    if (email && !isValidEmail(email)) {
      toast({ title: t("sim_invalid_email"), variant: "destructive" });
      return;
    }
    if (emailJaNaSala(participants as any[], email)) {
      toast({ title: "Esse e-mail já está na sala", description: "Dois participantes com o mesmo e-mail: o segundo entra como o primeiro.", variant: "destructive" });
      return;
    }

    const { error } = await supabase.from("simulation_participants").insert({
      room_id: roomId!,
      student_name: name,
      student_email: email.trim().toLowerCase(),
      pair_index: -1,
      pair_position: "X",
      participant_role: role,
    });
    if (error) {
      toast({ title: "Erro", description: error.message, variant: "destructive" });
    } else {
      if (role === "professor") {
        setProfName("");
        setProfEmail("");
      } else {
        setNewName("");
        setNewEmail("");
      }
      refetchParticipants();
    }
  };

  const removeParticipant = async (id: string) => {
    await supabase.from("simulation_participants").delete().eq("id", id);
    refetchParticipants();
  };

  const startEditing = (p: any) => {
    setEditingId(p.id);
    setEditName(p.student_name);
    setEditEmail(p.student_email || "");
  };

  const saveEdit = async (id: string) => {
    if (!editName.trim()) return;
    if (editEmail && !isValidEmail(editEmail)) {
      toast({ title: t("sim_invalid_email"), variant: "destructive" });
      return;
    }
    if (emailJaNaSala((participants as any[]).filter((p) => p.id !== id), editEmail)) {
      toast({ title: "Esse e-mail já está na sala", description: "Dois participantes com o mesmo e-mail: o segundo entra como o primeiro.", variant: "destructive" });
      return;
    }
    await supabase.from("simulation_participants").update({
      student_name: editName,
      student_email: editEmail.trim().toLowerCase(),
    }).eq("id", id);
    setEditingId(null);
    refetchParticipants();
  };

  const formTypes = [
    { value: "anamnesis", label: t("sim_form_anamnesis") },
    { value: "patient_script", label: t("sim_form_patient_script") },
    { value: "observer_eval", label: t("sim_form_observer_eval") },
    { value: "professor_eval", label: t("sim_form_professor_eval") },
  ];

  const [activeFormType, setActiveFormType] = useState("anamnesis");
  const activeForm = forms.find((f: any) => f.form_type === activeFormType);
  const [formFields, setFormFields] = useState<FormField[]>([]);
  const [formTitle, setFormTitle] = useState("");
  const [clinicalCases, setClinicalCases] = useState<{ id: string; title: string; script: string; roteiro?: PatientRoteiro; source_vp_id?: string }[]>([]);
  const lastSavedFormSnapshotRef = useRef("");
  const skipNextAutoSaveRef = useRef(true);
  const [templateDialogOpen, setTemplateDialogOpen] = useState(false);
  const [saveTemplateDialogOpen, setSaveTemplateDialogOpen] = useState(false);
  const [saveTemplateForm, setSaveTemplateForm] = useState<any>(null);

  useEffect(() => {
    if (activeForm) {
      setFormTitle(activeForm.title || "");
      if (activeFormType === "patient_script") {
        const content = activeForm.content_json as any;
        if (Array.isArray(content) && content.length > 0 && content[0]?.cases) {
          setClinicalCases(content[0].cases);
          lastSavedFormSnapshotRef.current = JSON.stringify({
            formType: activeFormType,
            title: activeForm.title || "",
            content: [{ id: "cases_container", cases: content[0].cases, type: "cases" }],
          });
        } else if (Array.isArray(content) && content.length > 0 && content[0]?.label) {
          // Migrate old single-case format
          setClinicalCases([{ id: crypto.randomUUID(), title: `${t("sim_case_number")} 1`, script: content[0].label }]);
          lastSavedFormSnapshotRef.current = JSON.stringify({
            formType: activeFormType,
            title: activeForm.title || "",
            content: [{ id: "cases_container", cases: [{ id: "legacy", title: `${t("sim_case_number")} 1`, script: content[0].label }], type: "cases" }],
          });
        } else {
          setClinicalCases([]);
          lastSavedFormSnapshotRef.current = JSON.stringify({ formType: activeFormType, title: activeForm.title || "", content: [] });
        }
      } else {
        setFormFields(Array.isArray(activeForm.content_json) ? activeForm.content_json as FormField[] : []);
        lastSavedFormSnapshotRef.current = JSON.stringify({
          formType: activeFormType,
          title: activeForm.title || "",
          content: Array.isArray(activeForm.content_json) ? activeForm.content_json : [],
        });
      }
    } else {
      setFormTitle("");
      setFormFields([]);
      setClinicalCases([]);
      lastSavedFormSnapshotRef.current = JSON.stringify({ formType: activeFormType, title: "", content: [] });
    }
    skipNextAutoSaveRef.current = true;
  }, [activeForm, activeFormType]);

  // Calculate total scores for professor and observer forms (each should be 10, student grade = average)
  const scoreValidation = useMemo(() => {
    const profForm = forms.find((f: any) => f.form_type === "professor_eval");
    const obsForm = forms.find((f: any) => f.form_type === "observer_eval");

    let profTotal = 0;
    let obsTotal = 0;

    if (profForm && Array.isArray(profForm.content_json)) {
      (profForm.content_json as FormField[]).forEach(f => { if (f.type !== "section_header") profTotal += (f.max_score || 0); });
    }
    if (obsForm && Array.isArray(obsForm.content_json)) {
      (obsForm.content_json as FormField[]).forEach(f => { if (f.type !== "section_header") obsTotal += (f.max_score || 0); });
    }

    // If currently editing one of these forms, use the local formFields
    if (activeFormType === "professor_eval") {
      profTotal = formFields.filter(f => f.type !== "section_header").reduce((sum, f) => sum + (f.max_score || 0), 0);
    } else if (activeFormType === "observer_eval") {
      obsTotal = formFields.filter(f => f.type !== "section_header").reduce((sum, f) => sum + (f.max_score || 0), 0);
    }

    const profValid = profTotal === 10 || profTotal === 0;
    const obsValid = obsTotal === 10 || obsTotal === 0;
    const allValid = profValid && obsValid;
    return { profTotal, obsTotal, profValid, obsValid, allValid };
  }, [forms, formFields, activeFormType]);

  // Os alunos são atribuídos ao caso pela POSIÇÃO na lista. Com rodadas já geradas, remover um caso muda (ou invalida) o caso de quem foi atribuído a ele ou depois dele.
  const removerCaso = async (i: number) => {
    const { count } = await supabase.from("simulation_rounds").select("id", { count: "exact", head: true }).eq("room_id", roomId!);
    if ((count || 0) > 0 && !window.confirm(i < clinicalCases.length - 1
      ? "Já existem rodadas. Remover este caso muda o caso de quem foi atribuído a ele e aos seguintes. Continuar?"
      : "Já existem rodadas. Quem foi atribuído a este caso ficará sem caso. Continuar?")) return;
    setClinicalCases((prev) => prev.filter((_, idx) => idx !== i));
  };

  const saveForm = async (silent = false) => {
    const contentJson = activeFormType === "patient_script"
      ? [{ id: "cases_container", cases: clinicalCases, type: "cases" as const }]
      : formFields;

    // Score validation is only enforced when starting the simulation

    if (activeForm) {
      await supabase.from("simulation_forms").update({
        title: formTitle,
        content_json: contentJson as any,
      }).eq("id", activeForm.id);
    } else {
      await supabase.from("simulation_forms").insert({
        room_id: roomId!,
        form_type: activeFormType,
        title: formTitle,
        content_json: contentJson as any,
      });
    }
    lastSavedFormSnapshotRef.current = JSON.stringify({ formType: activeFormType, title: formTitle, content: contentJson });
    if (!activeForm) {
      await refetchForms();
    } else if (!silent) {
      refetchForms();
    }
    if (!silent) {
      toast({ title: t("save"), description: t("sim_form_saved") });
    }
  };

  useEffect(() => {
    if (!roomId) return;

    const hasContent = activeFormType === "patient_script"
      ? clinicalCases.length > 0 || formTitle.trim().length > 0
      : formFields.length > 0 || formTitle.trim().length > 0;

    if (!hasContent && !activeForm) return;

    const contentJson = activeFormType === "patient_script"
      ? [{ id: "cases_container", cases: clinicalCases, type: "cases" as const }]
      : formFields;

    const currentSnapshot = JSON.stringify({ formType: activeFormType, title: formTitle, content: contentJson });

    if (skipNextAutoSaveRef.current) {
      skipNextAutoSaveRef.current = false;
      lastSavedFormSnapshotRef.current = currentSnapshot;
      return;
    }

    if (currentSnapshot === lastSavedFormSnapshotRef.current) return;

    const timeout = window.setTimeout(() => {
      void saveForm(true);
    }, 800);

    return () => window.clearTimeout(timeout);
  }, [roomId, activeForm, activeFormType, clinicalCases, formFields, formTitle]);

  // Field management delegated to FormBuilder component

  const [roomTitle, setRoomTitle] = useState("");
  const [roomDesc, setRoomDesc] = useState("");
  const [roomDuration, setRoomDuration] = useState(10);

  useEffect(() => {
    if (room) {
      setRoomTitle(room.title);
      setRoomDesc(room.description || "");
      setRoomDuration(room.duration_minutes);
    }
  }, [room]);

  const saveSettings = async () => {
    await supabase.from("simulation_rooms").update({
      title: roomTitle,
      description: roomDesc,
      duration_minutes: roomDuration,
    }).eq("id", roomId!);
    queryClient.invalidateQueries({ queryKey: ["simulation-room", roomId] });
    toast({ title: t("save") });
  };

  const resumeSimulation = () => {
    if (!room?.id) return;
    navigate(`/simulation/join?sala=${room.id}`);
  };

  const restartSimulation = async () => {
    if (!roomId) return;

    const { data: roomRounds } = await supabase
      .from("simulation_rounds")
      .select("id")
      .eq("room_id", roomId);

    const roundIds = (roomRounds || []).map((round: any) => round.id);

    if (roundIds.length > 0) {
      await supabase.from("simulation_responses").delete().in("round_id", roundIds);
      await supabase.from("simulation_round_assignments").delete().in("round_id", roundIds);
      await supabase.from("simulation_rounds").delete().in("id", roundIds);
    }

    await Promise.all([
      supabase
        .from("simulation_participants")
        .update({ status: "waiting", assigned_role: "waiting" })
        .eq("room_id", roomId),
      supabase
        .from("simulation_rooms")
        .update({ status: "active", current_cycle: 1, current_round: 0 })
        .eq("id", roomId),
    ]);

    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["simulation-room", roomId] }),
      queryClient.invalidateQueries({ queryKey: ["simulation-participants", roomId] }),
      queryClient.invalidateQueries({ queryKey: ["simulation-forms", roomId] }),
    ]);

    toast({ title: "Atividade reiniciada" });
  };

  // Import functionality
  const [importOpen, setImportOpen] = useState(false);
  const [importRoomId, setImportRoomId] = useState("");
  const [importParticipants, setImportParticipants] = useState(false);
  const [importForms, setImportForms] = useState(false);
  const [importing, setImporting] = useState(false);

  const { data: otherRooms = [] } = useQuery({
    queryKey: ["simulation-rooms-all"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("simulation_rooms")
        .select("id, title, access_code")
        .neq("id", roomId!)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
    enabled: importOpen,
  });

  const handleImport = async () => {
    if (!importRoomId) return;
    if (!importParticipants && !importForms) {
      toast({ title: t("sim_import_nothing"), variant: "destructive" });
      return;
    }
    setImporting(true);

    try {
      if (importParticipants) {
        const { data: srcParticipants } = await supabase
          .from("simulation_participants")
          .select("*")
          .eq("room_id", importRoomId);
        if (srcParticipants?.length) {
          // Pula quem já está na sala (mesmo e-mail) e avisa de quem está sem e-mail.
          const separados = separarImportaveis(srcParticipants as any[], participants as any[]);
          const newParticipants = separados.novos.map(({ id, room_id, created_at, ...rest }: any) => ({
            ...rest,
            room_id: roomId!,
          }));
          if (newParticipants.length) await supabase.from("simulation_participants").insert(newParticipants);
          toast({ title: "Participantes importados", description: resumoImportacao(newParticipants.length, separados) });
          refetchParticipants();
        }
      }

      if (importForms) {
        const { data: srcForms } = await supabase
          .from("simulation_forms")
          .select("*")
          .eq("room_id", importRoomId);
        if (srcForms?.length) {
          for (const form of srcForms) {
            const existing = forms.find((f: any) => f.form_type === form.form_type);
            if (existing) {
              await supabase.from("simulation_forms").update({
                title: form.title,
                content_json: form.content_json,
              }).eq("id", existing.id);
            } else {
              await supabase.from("simulation_forms").insert({
                room_id: roomId!,
                form_type: form.form_type,
                title: form.title,
                content_json: form.content_json,
              });
            }
          }
          refetchForms();
        }
      }

      toast({ title: t("sim_import_success") });
      setImportOpen(false);
      setImportRoomId("");
      setImportParticipants(false);
      setImportForms(false);
    } catch (err: any) {
      toast({ title: "Erro", description: err.message, variant: "destructive" });
    } finally {
      setImporting(false);
    }
  };

  const startSimulation = async () => {
    if (!professor) {
      toast({ title: "Erro", description: t("sim_need_professor"), variant: "destructive" });
      return;
    }
    if (students.length < 2) {
      toast({ title: "Erro", description: t("sim_need_students"), variant: "destructive" });
      return;
    }

    // Validate scores before starting - each form must total 10
    if (!scoreValidation.allValid) {
      const msgs: string[] = [];
      if (!scoreValidation.profValid) msgs.push(`${t("sim_form_professor_eval")}: ${scoreValidation.profTotal}/10`);
      if (!scoreValidation.obsValid) msgs.push(`${t("sim_form_observer_eval")}: ${scoreValidation.obsTotal}/10`);
      toast({
        title: t("sim_score_total"),
        description: t("sim_score_warning_each") + " " + msgs.join(", "),
        variant: "destructive",
      });
      return;
    }

    // Just activate the room - professor will form pairs and generate rounds in the room
    await supabase.from("simulation_rooms").update({ status: "active" }).eq("id", roomId!);
    queryClient.invalidateQueries({ queryKey: ["simulation-room", roomId] });
    toast({ title: t("sim_started") });
    navigate(`/simulations/${roomId}/control`);
  };

  if (roomLoading) return <p className="p-6 text-muted-foreground">{t("loading")}</p>;
  if (!room) return <p className="p-6 text-destructive">Sala não encontrada</p>;

  const isEvalForm = activeFormType === "observer_eval" || activeFormType === "professor_eval";

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <ModuleHelpGuide moduleKey="anamnese" />
      <div className="space-y-3">
        <Button variant="ghost" size="sm" className="-ml-2" onClick={() => navigate("/simulations")}>
          <ArrowLeft className="h-4 w-4" />Simulações
        </Button>
        <PageHeader
          eyebrow="Anamnese · Editar sala"
          title={room.title}
          actions={
            <>
              <StatusBadge tone={room.status === "active" ? "info" : room.status === "completed" ? "ok" : "warn"} dot={room.status !== "completed"}>
                {room.status === "active" ? "Ativa" : room.status === "completed" ? "Concluída" : "Rascunho"}
              </StatusBadge>
              <span className="text-xs text-muted-foreground">PIN <b className="font-mono font-medium text-foreground">{room.access_code}</b></span>
              <Button variant="outline" size="sm" onClick={() => setImportOpen(true)}>
                <Download className="h-4 w-4" />Importar de outra sala
              </Button>
              {room.status === "draft" && (
                <Button size="sm" onClick={startSimulation}>
                  <Play className="h-4 w-4" />Iniciar simulação
                </Button>
              )}
            </>
          }
        />
      </div>

      {room.status === "draft" && !scoreValidation.allValid && (
        <div className="flex items-start gap-3 rounded-lg border border-warning/40 bg-warning/10 p-4 text-sm text-warning-ink">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            <strong>Falta ajustar as notas para iniciar.</strong> Cada avaliação precisa somar 10: a do professor soma {scoreValidation.profTotal} e a do observador soma {scoreValidation.obsTotal}. Ajuste na aba Formulários.
          </span>
        </div>
      )}

      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="font-heading text-xl font-medium">{t("sim_import_from")}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            {otherRooms.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("sim_no_other_rooms")}</p>
            ) : (
              <>
                <div className="space-y-2">
                  <Label>{t("sim_import_select_room")}</Label>
                  <Select value={importRoomId} onValueChange={setImportRoomId}>
                    <SelectTrigger>
                      <SelectValue placeholder={t("sim_import_select_room")} />
                    </SelectTrigger>
                    <SelectContent>
                      {otherRooms.map((r: any) => (
                        <SelectItem key={r.id} value={r.id}>{r.title} ({r.access_code})</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-3">
                  <div className="flex items-center space-x-2">
                    <Checkbox id="import-participants" checked={importParticipants} onCheckedChange={(c) => setImportParticipants(!!c)} />
                    <Label htmlFor="import-participants" className="flex items-center gap-1">
                      <Users className="h-4 w-4" />{t("sim_import_participants")}
                    </Label>
                  </div>
                  <div className="flex items-center space-x-2">
                    <Checkbox id="import-forms" checked={importForms} onCheckedChange={(c) => setImportForms(!!c)} />
                    <Label htmlFor="import-forms" className="flex items-center gap-1">
                      <FileText className="h-4 w-4" />{t("sim_import_forms")}
                    </Label>
                  </div>
                </div>
                <Button onClick={handleImport} disabled={!importRoomId || importing} className="w-full">
                  {importing ? t("loading") : t("sim_import")}
                </Button>
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <Tabs defaultValue="participants">
        <TabsListLine>
          <TabsTriggerLine value="participants"><Users className="h-4 w-4" />{t("sim_tab_participants")} <span className="font-mono text-xs text-muted-foreground">{students.length}</span></TabsTriggerLine>
          <TabsTriggerLine value="forms"><FileText className="h-4 w-4" />{t("sim_tab_forms")} <span className="font-mono text-xs text-muted-foreground">{forms.length}</span></TabsTriggerLine>
          <TabsTriggerLine value="settings"><Settings className="h-4 w-4" />{t("nav_settings")}</TabsTriggerLine>
        </TabsListLine>

        {/* Participants Tab */}
        <TabsContent value="participants" className="mt-6">
          <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
            <Card className="overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4">
                <h3 className="font-heading text-lg font-medium">{t("sim_students_list")}</h3>
                <ImportClassStudentsButton type="simulation_anamnese" roomId={roomId!} participantsTable="simulation_participants" existingEmails={participants.map((p: any) => p.student_email)} onDone={refetchParticipants} />
              </div>
              {students.length > 0 ? (
                <div className="divide-y">
                  {students.map((p: any) => (
                    editingId === p.id ? (
                      <div key={p.id} className="flex items-center gap-2 bg-sunken p-3">
                        <Input value={editName} onChange={(e) => setEditName(e.target.value)} className="flex-1" />
                        <Input value={editEmail} onChange={(e) => setEditEmail(e.target.value)} type="email" className="flex-1" />
                        <Button variant="ghost" size="sm" onClick={() => saveEdit(p.id)} aria-label="Salvar">
                          <Check className="h-4 w-4 text-success" />
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => setEditingId(null)} aria-label="Cancelar">
                          <X className="h-4 w-4" />
                        </Button>
                      </div>
                    ) : (
                      <div key={p.id} className="flex items-center gap-3 px-5 py-3">
                        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-brand-soft text-xs font-medium text-brand-text">{initialsOf(p.student_name)}</span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium">{p.student_name}</p>
                          {p.student_email && <p className="truncate text-xs text-muted-foreground">{p.student_email}</p>}
                        </div>
                        <Button variant="ghost" size="sm" onClick={() => startEditing(p)} aria-label="Editar">
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => removeParticipant(p.id)} aria-label="Remover">
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    )
                  ))}
                </div>
              ) : (
                <p className="px-5 py-8 text-center text-sm text-muted-foreground">{t("sim_add_student")}</p>
              )}

              <div className="border-t bg-sunken px-5 py-4">
                <p className="label-mono mb-2">{t("sim_add_student")}</p>
                <div className="flex gap-2">
                  <Input placeholder={t("sim_name_placeholder")} value={newName} onChange={(e) => setNewName(e.target.value)} />
                  <Input placeholder="E-mail" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} type="email" />
                  <Button onClick={() => addParticipant("student")} disabled={!newName.trim()} aria-label="Adicionar aluno">
                    <Plus className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </Card>

            <div className="space-y-4">
              <Card className="p-5">
                <h3 className="font-heading text-lg font-medium mb-3">{t("sim_professor")}</h3>
                {professor ? (
                  editingId === (professor as any).id ? (
                    <div className="flex items-center gap-2">
                      <Input value={editName} onChange={(e) => setEditName(e.target.value)} className="flex-1" />
                      <Input value={editEmail} onChange={(e) => setEditEmail(e.target.value)} type="email" className="flex-1" />
                      <Button variant="ghost" size="sm" onClick={() => saveEdit((professor as any).id)} aria-label="Salvar">
                        <Check className="h-4 w-4 text-success" />
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => setEditingId(null)} aria-label="Cancelar">
                        <X className="h-4 w-4" />
                      </Button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-3">
                      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-highlight/20 text-xs font-medium text-warning-ink">{initialsOf((professor as any).student_name)}</span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{(professor as any).student_name}</p>
                        <p className="truncate text-xs text-muted-foreground">{(professor as any).student_email}</p>
                      </div>
                      <Button variant="ghost" size="sm" onClick={() => startEditing(professor)} aria-label="Editar">
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => removeParticipant((professor as any).id)} aria-label="Remover">
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  )
                ) : (
                  <div className="space-y-2">
                    <Input placeholder={t("sim_name_placeholder")} value={profName} onChange={(e) => setProfName(e.target.value)} />
                    <Input placeholder="E-mail" value={profEmail} onChange={(e) => setProfEmail(e.target.value)} type="email" />
                    <Button onClick={() => addParticipant("professor")} disabled={!profName.trim()} className="w-full">
                      <Plus className="h-4 w-4" />Adicionar professor
                    </Button>
                  </div>
                )}
              </Card>
              <p className="rounded-lg bg-sunken p-4 text-xs text-muted-foreground">
                Os alunos entram na sala com o PIN e o e-mail cadastrado aqui. Para trazer uma turma inteira, use o botão de importar turma.
              </p>
            </div>
          </div>
        </TabsContent>

        {/* Forms Tab */}
        <TabsContent value="forms" className="mt-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              {formTypes.map((ft) => (
                <Button
                  key={ft.value}
                  variant={activeFormType === ft.value ? "default" : "outline"}
                  size="sm"
                  onClick={() => setActiveFormType(ft.value)}
                >
                  {ft.label}
                </Button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => setTemplateDialogOpen(true)}><Star className="h-4 w-4" />Usar template</Button>
              {activeForm && (
                <Button variant="outline" size="sm" onClick={() => { setSaveTemplateForm({ title: formTitle, form_type: activeFormType, content_json: activeFormType === "patient_script" ? clinicalCases : formFields }); setSaveTemplateDialogOpen(true); }}><BookmarkPlus className="h-4 w-4" />Salvar como template</Button>
              )}
              {activeForm && activeFormType !== "patient_script" && formFields.length > 0 && (
                <Button variant="outline" size="sm" onClick={() => exportFormToPDF({ title: formTitle || formTypes.find(f => f.value === activeFormType)?.label || "Formulário", fields: formFields, formType: formTypes.find(f => f.value === activeFormType)?.label, showScores: isEvalForm })}><FileDown className="h-4 w-4" />Baixar PDF</Button>
              )}
            </div>
          </div>

          <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
            <Card className="p-6 space-y-4">
              <div className="flex items-baseline justify-between">
                <h3 className="font-heading text-lg font-medium">{formTypes.find(f => f.value === activeFormType)?.label}</h3>
                {activeFormType !== "patient_script" && <span className="text-xs text-muted-foreground">{formFields.length} {formFields.length === 1 ? "campo" : "campos"}</span>}
              </div>
              <div className="space-y-2">
                <Label>{t("sim_form_title")}</Label>
                <Input value={formTitle} onChange={(e) => setFormTitle(e.target.value)} />
              </div>

              {activeFormType === "patient_script" ? (
                <div className="space-y-4">
                  {clinicalCases.map((c, i) => (
                    <div key={c.id} className="rounded-lg border bg-sunken p-4 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="label-mono">{t("sim_case_number")} {i + 1}</span>
                        <div className="flex gap-1">
                          <Button variant="ghost" size="sm" title="Salvar no Banco" onClick={async () => {
                            const { data: { session } } = await supabase.auth.getSession();
                            if (!session || !c.title.trim()) return;
                            await supabase.from("clinical_case_bank").insert({ user_id: session.user.id, phase: "anamnesis" as const, title: c.title, content: c.script });
                            toast({ title: "Caso salvo no banco!" });
                          }}>
                            <Save className="h-3.5 w-3.5" />
                          </Button>
                          <Button variant="ghost" size="sm" onClick={() => removerCaso(i)} aria-label="Remover caso">
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                      <Input
                        placeholder={`${t("sim_case_number")} ${i + 1}`}
                        value={c.title}
                        onChange={(e) => {
                          const updated = [...clinicalCases];
                          updated[i] = { ...updated[i], title: e.target.value };
                          setClinicalCases(updated);
                        }}
                      />
                      {c.roteiro ? (
                        <div className="space-y-2">
                          <p className="text-xs text-muted-foreground">
                            Caso copiado de um paciente virtual. O roteiro abaixo é o que o aluno-paciente verá. Para mudá-lo, edite o paciente virtual e aplique-o de novo.
                          </p>
                          <div className="rounded-xl border border-border bg-card p-4">
                            <CaseScriptContent caseItem={c} />
                          </div>
                        </div>
                      ) : (
                        <>
                          <Textarea
                            value={c.script}
                            onChange={(e) => {
                              const updated = [...clinicalCases];
                              updated[i] = { ...updated[i], script: e.target.value };
                              setClinicalCases(updated);
                            }}
                            rows={8}
                            placeholder={t("sim_patient_script_placeholder")}
                            className="font-mono text-sm leading-6 bg-card"
                          />
                          {c.script.trim() && (
                            <div className="rounded-xl border border-border bg-card p-4">
                              <p className="label-mono mb-3">Pré-visualização</p>
                              <ClinicalCaseContent content={c.script} />
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  ))}
                  <div className="flex gap-2">
                    <Button variant="outline" size="sm" onClick={() => setClinicalCases([...clinicalCases, { id: crypto.randomUUID(), title: `${t("sim_case_number")} ${clinicalCases.length + 1}`, script: "" }])}>
                      <Plus className="h-4 w-4" />{t("sim_add_case")}
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => setCaseBankOpen(true)}>
                      <BookOpen className="h-4 w-4" />Banco de casos
                    </Button>
                  </div>
                  <ClinicalCaseBankDialog
                    open={caseBankOpen}
                    onOpenChange={setCaseBankOpen}
                    phase="anamnesis"
                    existingTitles={clinicalCases.map(c => c.title)}
                    onImport={(title, content) => setClinicalCases([...clinicalCases, { id: crypto.randomUUID(), title, script: content }])}
                  />
                </div>
              ) : (
                <FormBuilder
                  fields={formFields}
                  onChange={setFormFields}
                  showScores={isEvalForm}
                  scoreLabel={t("sim_max_score")}
                />
              )}

              <div className="flex items-center justify-between border-t pt-4">
                <span className="text-xs text-muted-foreground">Salvamento automático ativado.</span>
                <Button onClick={() => saveForm()}>{t("save")}</Button>
              </div>
            </Card>

            <Card className="p-5 space-y-3 self-start">
              <h3 className="font-heading text-lg font-medium">Notas dos formulários</h3>
              <p className="text-xs text-muted-foreground">{t("sim_score_average_info")}</p>
              {[
                { label: t("sim_form_professor_eval"), total: scoreValidation.profTotal, valid: scoreValidation.profValid },
                { label: t("sim_form_observer_eval"), total: scoreValidation.obsTotal, valid: scoreValidation.obsValid },
              ].map((row) => (
                <div key={row.label} className="flex items-center justify-between gap-3 text-sm">
                  <span>{row.label}</span>
                  <StatusBadge tone={row.total === 10 ? "ok" : !row.valid ? "bad" : "neutral"}>
                    <span className="font-mono">{row.total}/10</span>{row.total === 10 && " ✓"}
                  </StatusBadge>
                </div>
              ))}
              <p className="rounded-md bg-sunken p-3 text-xs text-muted-foreground">Para iniciar, cada avaliação precisa somar exatamente 10.</p>
            </Card>
          </div>
        </TabsContent>

        {/* Settings Tab */}
        <TabsContent value="settings" className="mt-6 space-y-6">
          <div className="grid gap-6 lg:grid-cols-2">
            <Card className="p-6 space-y-4">
              <h3 className="font-heading text-lg font-medium">Geral</h3>
              <div className="space-y-2">
                <Label>{t("sim_name")}</Label>
                <Input value={roomTitle} onChange={(e) => setRoomTitle(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label>{t("sim_description")}</Label>
                <Textarea value={roomDesc} onChange={(e) => setRoomDesc(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label>{t("sim_duration")} ({t("sim_minutes")})</Label>
                <Input type="number" value={roomDuration} onChange={(e) => setRoomDuration(Number(e.target.value))} min={1} className="w-32" />
              </div>
              <Button onClick={saveSettings}>{t("save")}</Button>
            </Card>

            <Card className="p-6 space-y-4">
              <h3 className="font-heading text-lg font-medium">Competências e acesso</h3>
              <CompetencySelector
                selectedIds={room.competency_ids || []}
                onChange={async (ids) => {
                  await supabase.from("simulation_rooms").update({ competency_ids: ids }).eq("id", roomId!);
                  queryClient.invalidateQueries({ queryKey: ["simulation-room", roomId] });
                }}
              />
              <div className="rounded-lg bg-sunken p-4">
                <p className="label-mono mb-2">PIN da sala</p>
                <p className="font-mono text-2xl font-medium tracking-[0.14em]">{room.access_code}</p>
              </div>
            </Card>
          </div>

          {(room.status === "active" || room.status === "completed") && (
            <Card className="border-destructive/30 p-6">
              <h3 className="font-heading text-lg font-medium">Controle da atividade</h3>
              <p className="mt-1 text-sm text-muted-foreground">Retomar libera a atividade pausada. Reiniciar apaga as rodadas e as respostas e volta ao começo.</p>
              <div className="mt-4 flex flex-wrap gap-2">
                {room.status === "active" && (
                  <Button variant="outline" onClick={resumeSimulation}>Retomar atividade</Button>
                )}
                <Button variant="destructive" onClick={() => setRestartOpen(true)}>Reiniciar do começo</Button>
              </div>
            </Card>
          )}

          {room.status === "draft" && (
            <Card className="p-6 flex flex-wrap items-center justify-between gap-4">
              <p className="text-sm text-muted-foreground max-w-xl">{t("sim_start_hint")}</p>
              <Button onClick={startSimulation} size="lg">
                <Play className="h-4 w-4" />{t("sim_start")}
              </Button>
            </Card>
          )}
        </TabsContent>
      </Tabs>

      <AlertDialog open={restartOpen} onOpenChange={setRestartOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Reiniciar a simulação do começo?</AlertDialogTitle>
            <AlertDialogDescription>
              As rodadas e as respostas desta sala são apagadas e não podem ser recuperadas. Participantes e formulários permanecem.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => { setRestartOpen(false); restartSimulation(); }}>Reiniciar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <FormTemplateDialog
        open={templateDialogOpen}
        onOpenChange={setTemplateDialogOpen}
        area="pharmacy"
        moduleType="anamnese"
        onApply={(title, ft, fields) => { setFormTitle(title); setFormFields(fields); }}
        virtualPatients={activeFormType === "patient_script" ? { onApplyCase: (c) => setClinicalCases((prev) => [...prev, { id: crypto.randomUUID(), ...c }]) } : undefined}
      />
      {saveTemplateForm && <SaveAsTemplateDialog open={saveTemplateDialogOpen} onOpenChange={setSaveTemplateDialogOpen} area="pharmacy" moduleType="anamnese" formTitle={saveTemplateForm.title} formType={saveTemplateForm.form_type} contentJson={Array.isArray(saveTemplateForm.content_json) ? saveTemplateForm.content_json : []} />}
    </div>
  );
}
