import FormAnswersView, { formatAnswerText } from "@/components/forms/FormAnswersView";
import type { FormField } from "@/components/forms/types";
import { notaDaRodada, notaDoRegistro } from "@/lib/anamnese-registro";
import { RegistroScoring } from "@/components/simulation/RegistroScoring";
import { montarRetornos, retornoDaRodada } from "@/lib/anamnese-retorno-paciente";
import { useState, useEffect, useMemo } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useLanguage } from "@/i18n/LanguageContext";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/status-badge";
import { Tabs, TabsContent, TabsListLine, TabsTriggerLine } from "@/components/ui/tabs";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { ArrowLeft, Users, Clock, CheckCircle, BarChart3, FileText, Stethoscope, Eye, GraduationCap, Play, BookOpen, Square, PauseCircle, PlayCircle, SkipForward, UserCog } from "lucide-react";
import { toast } from "@/hooks/use-toast";
import { SimulationReportGenerator, type PairReport, type ReportSection } from "@/components/SimulationReportGenerator";
import { ModuleControlHeader } from "@/components/simulation/ModuleControlHeader";
import { MessageSquareText } from "lucide-react";
import RoteiroDevolutiva from "@/components/simulation/RoteiroDevolutiva";
import { RubricaMetodologia } from "@/components/simulation/RubricaMetodologia";
import { RUBRICA_ANAMNESE } from "@/lib/rubrica-metodologia/anamnese";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { SimulationProgressPanel } from "@/components/simulation/SimulationProgressPanel";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export default function SimulationControl() {
  const { roomId } = useParams<{ roomId: string }>();
  const { t } = useLanguage();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const { data: room } = useQuery({
    queryKey: ["simulation-room", roomId],
    queryFn: async () => {
      const { data, error } = await supabase.from("simulation_rooms").select("*").eq("id", roomId!).single();
      if (error) throw error;
      return data;
    },
    enabled: !!roomId,
  });

  const { data: rounds = [] } = useQuery({
    queryKey: ["simulation-rounds", roomId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("simulation_rounds")
        .select("*")
        .eq("room_id", roomId!)
        .order("round_number", { ascending: true });
      if (error) throw error;
      return data;
    },
    enabled: !!roomId,
    refetchInterval: 5000,
  });

  const { data: participants = [] } = useQuery({
    queryKey: ["simulation-participants", roomId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("simulation_participants")
        .select("*")
        .eq("room_id", roomId!)
        .order("pair_index", { ascending: true });
      if (error) throw error;
      return data;
    },
    enabled: !!roomId,
    refetchInterval: 5000,
  });

  const { data: assignments = [] } = useQuery({
    queryKey: ["simulation-assignments", roomId],
    queryFn: async () => {
      const roundIds = rounds.map((r: any) => r.id);
      if (!roundIds.length) return [];
      const { data, error } = await supabase
        .from("simulation_round_assignments")
        .select("*, simulation_participants(*)")
        .in("round_id", roundIds);
      if (error) throw error;
      return data;
    },
    enabled: rounds.length > 0,
    refetchInterval: 5000,
  });

  const { data: responses = [] } = useQuery({
    queryKey: ["simulation-responses", roomId],
    queryFn: async () => {
      const roundIds = rounds.map((r: any) => r.id);
      if (!roundIds.length) return [];
      const { data, error } = await supabase
        .from("simulation_responses")
        .select("*")
        .in("round_id", roundIds);
      if (error) throw error;
      return data;
    },
    enabled: rounds.length > 0,
    refetchInterval: 5000,
  });

  const { data: forms = [] } = useQuery({
    queryKey: ["simulation-forms", roomId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("simulation_forms")
        .select("*")
        .eq("room_id", roomId!);
      if (error) throw error;
      return data as any[];
    },
    enabled: !!roomId,
  });

  const { data: sessions = [] } = useQuery({
    queryKey: ["simulation-sessions", roomId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("simulation_sessions" as any)
        .select("*")
        .eq("room_id", roomId!)
        .order("session_number", { ascending: true });
      if (error) throw error;
      return (data || []) as any[];
    },
    enabled: !!roomId,
    refetchInterval: 10000,
  });

  const [pauseDialogOpen, setPauseDialogOpen] = useState(false);

  const professor = participants.find((participant: any) => participant.participant_role === "professor");
  const students = participants.filter((participant: any) => participant.participant_role === "student");
  const readyStudentsCount = students.filter((participant: any) => participant.status === "ready").length;
  const activeRound = rounds.find((r: any) => r.status === "active");
  const nextPendingRound = rounds.find((r: any) => r.status === "pending");
  const allRoundsCompleted = rounds.length > 0 && rounds.every((r: any) => r.status === "completed");

  // Determine if materials need releasing for the next pending round's cycle
  const needsMaterialRelease = useMemo(() => {
    if (!nextPendingRound || activeRound) return false;
    const cycle = nextPendingRound.cycle;
    const cycleRounds = rounds.filter((r: any) => r.cycle === cycle);
    return cycleRounds.length > 0 && !cycleRounds.some((r: any) => r.materials_released);
  }, [rounds, nextPendingRound, activeRound]);

  const materialsReleasedButNotStarted = useMemo(() => {
    if (!nextPendingRound || activeRound) return false;
    const cycle = nextPendingRound.cycle;
    const cycleRounds = rounds.filter((r: any) => r.cycle === cycle);
    return cycleRounds.some((r: any) => r.materials_released) && !cycleRounds.some((r: any) => r.status === "active");
  }, [rounds, nextPendingRound, activeRound]);

  // Realtime subscription for participants
  useEffect(() => {
    if (!roomId) return;
    const channel = supabase
      .channel(`sim-participants-${roomId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "simulation_participants", filter: `room_id=eq.${roomId}` },
        () => {
          queryClient.invalidateQueries({ queryKey: ["simulation-participants", roomId] });
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "simulation_rounds", filter: `room_id=eq.${roomId}` },
        () => {
          queryClient.invalidateQueries({ queryKey: ["simulation-rounds", roomId] });
        }
      )
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [roomId, queryClient]);

  // Presença em tempo real dos alunos conectados
  const [onlineIds, setOnlineIds] = useState<string[]>([]);
  useEffect(() => {
    if (!roomId) return;
    const presence = supabase.channel(`sim-presence-${roomId}`, {
      config: { presence: { key: `ctrl-${roomId}` } },
    });
    const sync = () => {
      const state = presence.presenceState() as Record<string, any[]>;
      setOnlineIds(Object.keys(state).filter((k) => !k.startsWith("ctrl-")));
    };
    presence
      .on("presence", { event: "sync" }, sync)
      .on("presence", { event: "join" }, sync)
      .on("presence", { event: "leave" }, sync)
      .subscribe();
    return () => { supabase.removeChannel(presence); };
  }, [roomId]);

  const openProfessorRoom = () => {
    if (!room?.id) return;
    navigate(`/simulation/join?sala=${room.id}`);
  };

  // Professor actions
  const releaseMaterials = async () => {
    if (!nextPendingRound || !room) return;
    const cycle = nextPendingRound.cycle;
    const cycleRoundIds = rounds.filter((r: any) => r.cycle === cycle).map((r: any) => r.id);
    await Promise.all([
      supabase.from("simulation_rounds").update({ materials_released: true }).in("id", cycleRoundIds),
      supabase.from("simulation_participants").update({ status: "waiting" }).eq("room_id", room.id).eq("participant_role", "student"),
      supabase.from("simulation_rooms").update({ current_cycle: cycle, current_round: 0, status: "active" }).eq("id", room.id),
    ]);
    queryClient.invalidateQueries({ queryKey: ["simulation-rounds", roomId] });
    queryClient.invalidateQueries({ queryKey: ["simulation-participants", roomId] });
    toast({ title: "Materiais liberados para o ciclo " + cycle });
  };

  const startNextRound = async () => {
    if (!nextPendingRound || !room) return;
    await Promise.all([
      supabase.from("simulation_rounds").update({ status: "active", started_at: new Date().toISOString(), released_by: "professor" }).eq("id", nextPendingRound.id),
      supabase.from("simulation_rooms").update({ current_cycle: nextPendingRound.cycle, current_round: nextPendingRound.round_number, status: "active" }).eq("id", room.id),
    ]);
    queryClient.invalidateQueries({ queryKey: ["simulation-rounds", roomId] });
    queryClient.invalidateQueries({ queryKey: ["simulation-room", roomId] });
    toast({ title: `Rodada ${nextPendingRound.round_number} iniciada!` });
  };

  // Start a specific pending round (allows skipping over earlier pending rounds in the same cycle)
  const startSpecificRound = async (round: any) => {
    if (!room || activeRound) {
      toast({ title: "Encerre a rodada ativa antes de iniciar outra.", variant: "destructive" });
      return;
    }
    const cycleRounds = rounds.filter((r: any) => r.cycle === round.cycle);
    const needRelease = !cycleRounds.some((r: any) => r.materials_released);
    const ops: Promise<any>[] = [];
    if (needRelease) {
      ops.push(
        supabase.from("simulation_rounds").update({ materials_released: true }).in("id", cycleRounds.map((r: any) => r.id)) as any,
        supabase.from("simulation_participants").update({ status: "waiting" }).eq("room_id", room.id).eq("participant_role", "student") as any,
      );
    }
    ops.push(
      supabase.from("simulation_rounds").update({ status: "active", started_at: new Date().toISOString(), released_by: "professor" }).eq("id", round.id) as any,
      supabase.from("simulation_rooms").update({ current_cycle: round.cycle, current_round: round.round_number, status: "active" }).eq("id", room.id) as any,
    );
    await Promise.all(ops);
    queryClient.invalidateQueries({ queryKey: ["simulation-rounds", roomId] });
    queryClient.invalidateQueries({ queryKey: ["simulation-room", roomId] });
    toast({ title: `Rodada ${round.round_number} iniciada (fora da ordem).` });
  };

  // Swap the participant of a specific assignment within a round (substituir aluno ausente).
  // If the chosen student is already assigned in the same round, the two participants trade places.
  const swapAssignmentParticipant = async (assignmentId: string, newParticipantId: string) => {
    const current = assignments.find((a: any) => a.id === assignmentId);
    const conflict = assignments.find(
      (a: any) => a.round_id === current?.round_id && a.participant_id === newParticipantId && a.id !== assignmentId
    );

    const { error } = await supabase.rpc("swap_simulation_assignment" as any, {
      _assignment_id: assignmentId,
      _new_participant_id: newParticipantId,
      _access_code: room?.access_code ?? null,
    });
    if (error) {
      toast({ title: "Erro ao substituir", description: error.message, variant: "destructive" });
      return;
    }

    await queryClient.invalidateQueries({ queryKey: ["simulation-assignments", roomId] });
    toast({ title: conflict ? "Papéis trocados entre os alunos." : "Participante substituído." });
  };



  // Change the clinical case assigned to a simulated patient in a specific round.
  const changeAssignmentCase = async (assignmentId: string, caseIndex: number) => {
    const { error } = await supabase.rpc("set_simulation_assignment_case" as any, {
      _assignment_id: assignmentId,
      _case_index: caseIndex,
      _access_code: room?.access_code ?? null,
    });
    if (error) {
      toast({ title: "Erro ao alterar o caso", description: error.message, variant: "destructive" });
      return;
    }
    await queryClient.invalidateQueries({ queryKey: ["simulation-assignments", roomId] });
    await queryClient.refetchQueries({ queryKey: ["simulation-assignments", roomId] });
    toast({ title: "Caso clínico atualizado." });
  };


  const endActiveRound = async () => {
    if (!activeRound || !room) return;
    const remainingPending = rounds.filter((r: any) => r.id !== activeRound.id && r.status === "pending");
    await Promise.all([
      supabase.from("simulation_rounds").update({ status: "completed", finished_at: new Date().toISOString() }).eq("id", activeRound.id),
      supabase.from("simulation_rooms").update({ current_cycle: activeRound.cycle, current_round: activeRound.round_number, status: remainingPending.length === 0 ? "completed" : "active" }).eq("id", room.id),
    ]);
    queryClient.invalidateQueries({ queryKey: ["simulation-rounds", roomId] });
    queryClient.invalidateQueries({ queryKey: ["simulation-room", roomId] });
    toast({ title: `Rodada ${activeRound.round_number} encerrada!` });
  };

  const pauseSimulation = async () => {
    if (!room) return;
    // Close the open session, if any
    const openSession = sessions.find((s: any) => !s.ended_at);
    await supabase.from("simulation_rooms").update({ status: "paused" }).eq("id", room.id);
    if (openSession) {
      await supabase
        .from("simulation_sessions" as any)
        .update({ ended_at: new Date().toISOString() })
        .eq("id", openSession.id);
    }
    queryClient.invalidateQueries({ queryKey: ["simulation-room", roomId] });
    queryClient.invalidateQueries({ queryKey: ["simulation-sessions", roomId] });
    setPauseDialogOpen(false);
    toast({ title: "Simulação pausada", description: "Os alunos verão uma tela informando que a sessão continuará em outro dia." });
  };

  const resumeSimulation = async () => {
    if (!room) return;
    const nextNumber = (sessions.length || 0) + 1;
    await supabase.from("simulation_rooms").update({ status: "active" }).eq("id", room.id);
    await supabase
      .from("simulation_sessions" as any)
      .insert({ room_id: room.id, session_number: nextNumber, started_at: new Date().toISOString() });
    queryClient.invalidateQueries({ queryKey: ["simulation-room", roomId] });
    queryClient.invalidateQueries({ queryKey: ["simulation-sessions", roomId] });
    toast({ title: `Sessão ${nextNumber} iniciada`, description: "Os alunos pendentes podem entrar normalmente com o PIN." });
  };

  // Auto-create the first session when first round becomes active and no session exists yet
  useEffect(() => {
    if (!room || !roomId) return;
    if (room.status !== "active") return;
    if (sessions.length > 0) return;
    if (!rounds.some((r: any) => r.status === "active" || r.status === "completed")) return;
    supabase
      .from("simulation_sessions" as any)
      .insert({ room_id: roomId, session_number: 1, started_at: new Date().toISOString() })
      .then(() => queryClient.invalidateQueries({ queryKey: ["simulation-sessions", roomId] }));
  }, [room?.status, sessions.length, rounds, roomId, queryClient]);

  const isPaused = room?.status === "paused";
  const hasPendingRounds = rounds.some((r: any) => r.status === "pending");
  const canPause = !isPaused && hasPendingRounds && rounds.some((r: any) => r.status === "completed");

  const [timeLeft, setTimeLeft] = useState<number | null>(null);

  useEffect(() => {
    if (!activeRound?.started_at || !room?.duration_minutes) {
      setTimeLeft(null);
      return;
    }
    const interval = setInterval(() => {
      const elapsed = Math.floor((Date.now() - new Date(activeRound.started_at).getTime()) / 1000);
      const remaining = room.duration_minutes * 60 - elapsed;
      setTimeLeft(remaining > 0 ? remaining : 0);
    }, 1000);
    return () => clearInterval(interval);
  }, [activeRound, room]);

  const formatTime = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
  };

  const roleLabels: Record<string, string> = {
    professional: t("sim_role_professional"),
    patient: t("sim_role_patient"),
    observer: t("sim_role_observer"),
    professor: t("sim_professor"),
  };


  // Analytics computations
  const getParticipantName = (id: string) => participants.find((p: any) => p.id === id)?.student_name || id;

  // Clinical cases available in this room (from the patient script form)
  const availableCases = useMemo(() => {
    const patientScriptForm = forms.find((f: any) => f.form_type === "patient_script");
    const content = patientScriptForm?.content_json as any;
    const cases = Array.isArray(content) && content[0]?.cases ? content[0].cases : [];
    return cases.map((c: any, index: number) => ({ index, title: c?.title || `Caso ${index + 1}` }));
  }, [forms]);

  // Casos completos (roteiro estruturado ou texto) para os pontos-chave na pontuação do registro
  const fullCases = useMemo(() => {
    const patientScriptForm = forms.find((f: any) => f.form_type === "patient_script");
    const content = patientScriptForm?.content_json as any;
    return Array.isArray(content) && content[0]?.cases ? (content[0].cases as { title?: string; script: string; roteiro?: unknown }[]) : [];
  }, [forms]);

  // Retorno do observador ao aluno-paciente, por e-mail (revisado e disparado pelo professor)
  const [sendingFeedback, setSendingFeedback] = useState(false);
  const retornosPaciente = useMemo(() => {
    const obsForm = forms.find((f: any) => f.form_type === "observer_eval");
    const observerFields: FormField[] = Array.isArray(obsForm?.content_json) ? (obsForm!.content_json as unknown as FormField[]) : [];
    const caseTitles = fullCases.map((c, i) => c?.title || `Caso ${i + 1}`);
    return montarRetornos(
      rounds
        .filter((r: any) => r.status === "completed")
        .map((round: any) => {
          const patientAssign = assignments.find((a: any) => a.round_id === round.id && a.assigned_role === "patient");
          const observerAssign = assignments.find((a: any) => a.round_id === round.id && a.assigned_role === "observer");
          const patient = patientAssign ? participants.find((p: any) => p.id === patientAssign.participant_id) : null;
          const obsResponse = observerAssign
            ? responses.find((r: any) => r.round_id === round.id && r.participant_id === observerAssign.participant_id && r.form_id === obsForm?.id)
            : null;
          return {
            round_number: round.round_number,
            patient: patient ? { email: patient.student_email, name: patient.student_name } : null,
            caso: patientAssign ? caseTitles[patientAssign.case_index ?? 0] : undefined,
            observerFields,
            observerAnswers: obsResponse?.answers_json as Record<string, any> | undefined,
          };
        }),
    );
  }, [rounds, assignments, participants, responses, forms, fullCases]);

  const enviarRetornoPacientes = async () => {
    if (retornosPaciente.length === 0) return;
    if (!window.confirm(`Enviar por e-mail o retorno do observador a ${retornosPaciente.length} aluno(s) que fizeram o paciente? O e-mail não leva nota, só a resposta sobre o roteiro e as observações.`)) return;
    setSendingFeedback(true);
    try {
      const { data, error } = await supabase.functions.invoke("send-patient-feedback", {
        body: { room_id: roomId, room_title: room?.title || "", itens: retornosPaciente },
      });
      if (error || data?.error) throw new Error(data?.error || error?.message || "Falha ao enviar");
      const results = (data?.results || []) as { email: string; success: boolean; error?: string }[];
      const ok = results.filter((r) => r.success).length;
      const falhas = results.filter((r) => !r.success);
      toast({
        title: `Retorno enviado a ${ok} de ${results.length} aluno(s)`,
        description: falhas.length ? falhas.map((f) => `${f.email}: ${f.error}`).join("; ") : undefined,
        variant: falhas.length ? "destructive" : undefined,
      });
    } catch (e) {
      toast({ title: "Erro ao enviar o retorno", description: e instanceof Error ? e.message : String(e), variant: "destructive" });
    } finally {
      setSendingFeedback(false);
    }
  };

  const analyticsData = useMemo(() => {
    const completedRounds = rounds.filter((r: any) => r.status === "completed");
    const profForm = forms.find((f: any) => f.form_type === "professor_eval");
    const obsForm = forms.find((f: any) => f.form_type === "observer_eval");
    const anamnesisForm = forms.find((f: any) => f.form_type === "anamnesis");

    // Group responses by round
    const roundAnalytics = completedRounds.map((round: any) => {
      const roundAssigns = assignments.filter((a: any) => a.round_id === round.id);
      const roundResponses = responses.filter((r: any) => r.round_id === round.id);

      // Get the professional for this round
      const professionalAssign = roundAssigns.find((a: any) => a.assigned_role === "professional");
      const patientAssign = roundAssigns.find((a: any) => a.assigned_role === "patient");
      const observerAssign = roundAssigns.find((a: any) => a.assigned_role === "observer");

      // Find professor and observer scores
      const profResponse = roundResponses.find((r: any) => r.form_id === profForm?.id);
      const obsResponse = roundResponses.find((r: any) => r.form_id === obsForm?.id);
      const anamnesisResponse = roundResponses.find((r: any) => r.form_id === anamnesisForm?.id);

      const profScore = profResponse?.score || 0;
      const obsScore = obsResponse?.score || 0;
      const registroScore = notaDoRegistro(anamnesisResponse);
      // Rodada encerrada, a sala tem o formulário de registro e o aluno não enviou nada: o registro vale 0.
      const registroAusente = !!anamnesisForm && !anamnesisResponse?.submitted_at;
      const { nota: totalScore, comRegistro, registroZerado } = notaDaRodada(
        profResponse?.score != null ? profScore : null,
        obsResponse?.score != null ? obsScore : null,
        registroScore,
        registroAusente,
      );

      return {
        round,
        professionalName: professionalAssign ? getParticipantName(professionalAssign.participant_id) : "—",
        patientName: patientAssign ? getParticipantName(patientAssign.participant_id) : "—",
        observerName: observerAssign ? getParticipantName(observerAssign.participant_id) : "—",
        profScore,
        obsScore,
        registroScore,
        comRegistro,
        registroZerado,
        caseIndex: patientAssign?.case_index ?? 0,
        totalScore,
        profFeedback: (profResponse?.answers_json as any)?._feedback || null,
        obsFeedback: (obsResponse?.answers_json as any)?._feedback || null,
        anamnesisResponse,
        profResponse,
        obsResponse,
        responseCount: roundResponses.filter((r: any) => r.submitted_at).length,
      };
    });

    // Per-student summary
    const studentMap: Record<string, { name: string; scores: number[]; roundCount: number }> = {};
    roundAnalytics.forEach((ra) => {
      if (ra.professionalName !== "—") {
        if (!studentMap[ra.professionalName]) studentMap[ra.professionalName] = { name: ra.professionalName, scores: [], roundCount: 0 };
        studentMap[ra.professionalName].scores.push(ra.totalScore);
        studentMap[ra.professionalName].roundCount++;
      }
    });

    const studentSummaries = Object.values(studentMap).map(s => ({
      ...s,
      avg: s.scores.length > 0 ? (s.scores.reduce((a, b) => a + b, 0) / s.scores.length).toFixed(1) : "—",
    }));

    return { roundAnalytics, studentSummaries };
  }, [rounds, responses, assignments, forms, participants]);

  const renderFormResponseReadOnly = (response: any, form: any) => {
    if (!response || !form) return null;
    const fields = Array.isArray(form.content_json) ? form.content_json : [];
    const answersData = response.answers_json || {};
    const naCount = (fields as FormField[]).filter((f) => f.allow_na && answersData[f.id] === "__na__").length;

    return (
      <div className="space-y-2">
        {naCount > 0 && (
          <p className="text-xs text-warning-ink bg-warning/10 rounded px-2 py-1">
            {naCount} {naCount === 1 ? "critério marcado" : "critérios marcados"} como “Não se aplica”: a nota foi recalculada sem {naCount === 1 ? "ele" : "eles"}.
          </p>
        )}
        <FormAnswersView fields={fields as FormField[]} answers={answersData} />
        {answersData._feedback && (
          <div className="space-y-1 border-t pt-2">
            <p className="text-xs font-medium text-foreground">{t("sim_feedback_label")}</p>
            <p className="text-xs text-muted-foreground bg-muted p-1.5 rounded">{answersData._feedback}</p>
          </div>
        )}
      </div>
    );
  };

  const studentsOnly = participants.filter((p: any) => p.participant_role === "student");
  const presentCount = studentsOnly.filter((p: any) => onlineIds.includes(p.id) || p.status === "ready").length;
  const completedRounds = rounds.filter((r: any) => r.status === "completed").length;
  const maxCycle = rounds.reduce((m: number, r: any) => Math.max(m, r.cycle || 0), 0);
  const currentCycle = activeRound?.cycle ?? nextPendingRound?.cycle ?? maxCycle;
  const currentRoundNumber = activeRound?.round_number ?? Math.min(completedRounds + 1, rounds.length);
  const submittedCount = responses.filter((r: any) => r.submitted_at).length;

  const roleTone: Record<string, "info" | "ok" | "warn"> = { professional: "info", patient: "ok", observer: "warn" };

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <ModuleControlHeader
        accent="anamnese"
        moduleLabel="Anamnese"
        moduleIcon={MessageSquareText}
        title={room?.title || ""}
        pin={room?.access_code}
        backTo="/simulations"
        meta={
          <span className="flex flex-wrap items-center gap-3">
            <StatusBadge tone={isPaused ? "warn" : room?.status === "completed" ? "ok" : "info"} dot>
              {isPaused ? "Pausada" : room?.status === "completed" ? "Concluída" : "Ativa"}
            </StatusBadge>
            <span>A liberação das rodadas é feita pelo professor na sala virtual.</span>
          </span>
        }
        rightSlot={
          <>
            <Button onClick={openProfessorRoom} variant="outline" className="gap-2">
              <Play className="h-4 w-4" />
              Abrir sala virtual
            </Button>
            {timeLeft !== null && (
              <div className={`flex items-center gap-2 rounded-lg px-3 py-2 font-mono text-xl font-medium tabular-nums ${
                timeLeft <= 60 ? "bg-destructive/10 text-destructive ring-1 ring-destructive/30" : "bg-sunken"
              }`}>
                <Clock className="h-4 w-4" />
                {formatTime(timeLeft)}
              </div>
            )}
            {analyticsData.studentSummaries.length > 0 && (
          <SimulationReportGenerator
            stageName="Anamnese"
            stageType="anamnese"
            roomTitle={room?.title || ""}
          roomId={roomId}
          roomKind="simulation"
            pairs={analyticsData.studentSummaries.map((s, idx) => {
              const student = students.find(st => st.student_name === s.name);
              const studentRounds = analyticsData.roundAnalytics.filter(ra => ra.professionalName === s.name);
              
              const sections: ReportSection[] = studentRounds.map(ra => {
                const items: { label: string; value: string; score?: string }[] = [
                  { label: "Nota do Professor", value: ra.profScore.toFixed(1), score: `${ra.profScore.toFixed(1)}/10` },
                  { label: "Nota do Observador", value: ra.obsScore.toFixed(1), score: `${ra.obsScore.toFixed(1)}/10` },
                  ...(ra.registroScore != null ? [{ label: "Nota do Registro Escrito", value: ra.registroScore.toFixed(1), score: `${ra.registroScore.toFixed(1)}/10` }] : []),
                  { label: ra.registroZerado ? "Nota da Rodada (70% avaliações; registro não enviado vale 0)" : ra.comRegistro ? "Nota da Rodada (70% avaliações + 30% registro)" : "Média da Rodada (registro ainda não pontuado)", value: ra.totalScore.toFixed(1), score: `${ra.totalScore.toFixed(1)}/10` },
                ];
                if (ra.profFeedback) items.push({ label: "Feedback do Professor", value: ra.profFeedback });
                if (ra.obsFeedback) items.push({ label: "Feedback do Observador", value: ra.obsFeedback });
                
                // Add anamnesis answers if available
                if (ra.anamnesisResponse?.answers_json) {
                  const anamneseForm = forms.find((f: any) => f.form_type === "anamnesis");
                  const campos: FormField[] = Array.isArray(anamneseForm?.content_json) ? (anamneseForm!.content_json as unknown as FormField[]) : [];
                  const respostas = ra.anamnesisResponse.answers_json as Record<string, any>;
                  if (campos.length > 0) {
                    campos
                      .filter((f) => f.type !== "section_header" && f.type !== "image_block" && f.type !== "video_block")
                      .forEach((f) => items.push({ label: f.label, value: formatAnswerText(f, respostas[f.id]) }));
                  } else {
                    Object.entries(respostas)
                      .filter(([k]) => !k.startsWith("_"))
                      .forEach(([k, v]) => items.push({ label: k, value: String(v || "—") }));
                  }
                }
                return { title: `Rodada ${ra.round.round_number} — Paciente: ${ra.patientName}`, items };
              });
      
              const avg = s.scores.length > 0 ? s.scores.reduce((a, b) => a + b, 0) / s.scores.length : 0;
              return {
                pairIndex: idx,
                students: [{ name: s.name, email: student?.student_email || undefined }],
                score: avg,
                maxScore: 10,
                details: [],
                sections,
                adminScore: avg || null,
              } as PairReport;
            })}
          />
        )}
          </>
        }
      />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Card className="p-5">
          <div className="label-mono">Presentes</div>
          <div className="mt-3 font-heading text-4xl font-medium tabular-nums">{presentCount}<span className="text-xl text-muted-foreground"> /{studentsOnly.length}</span></div>
          <div className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
            {presentCount > 0 && <span className="h-1.5 w-1.5 rounded-full bg-success" />}em tempo real
          </div>
        </Card>
        <Card className="p-5">
          <div className="label-mono">Ciclo</div>
          <div className="mt-3 font-heading text-4xl font-medium tabular-nums">{rounds.length ? currentCycle : "—"}<span className="text-xl text-muted-foreground">{rounds.length ? ` /${maxCycle}` : ""}</span></div>
          <div className="mt-1 text-xs text-muted-foreground">{needsMaterialRelease ? "materiais a liberar" : "materiais liberados"}</div>
        </Card>
        <Card className="p-5">
          <div className="label-mono">Rodada</div>
          <div className="mt-3 font-heading text-4xl font-medium tabular-nums">{rounds.length ? currentRoundNumber : "—"}<span className="text-xl text-muted-foreground">{rounds.length ? ` /${rounds.length}` : ""}</span></div>
          <div className="mt-1 text-xs text-muted-foreground">{completedRounds} {completedRounds === 1 ? "concluída" : "concluídas"}</div>
        </Card>
        <Card className="p-5">
          <div className="label-mono">Respostas</div>
          <div className="mt-3 font-heading text-4xl font-medium tabular-nums">{submittedCount}</div>
          <div className="mt-1 text-xs text-muted-foreground">formulários enviados</div>
        </Card>
      </div>

      {rounds.length > 0 && (
        <SimulationProgressPanel
          rounds={rounds as any}
          assignments={assignments as any}
          participants={participants as any}
          sessions={sessions as any}
          roomStatus={room?.status}
        />
      )}

      <AlertDialog open={pauseDialogOpen} onOpenChange={setPauseDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Pausar e continuar em outro dia?</AlertDialogTitle>
            <AlertDialogDescription>
              {activeRound
                ? `Há uma rodada ativa (Rodada ${activeRound.round_number}). Encerre-a antes de pausar para preservar as notas. Você pode também pausar agora — a rodada ativa continuará disponível para retomar.`
                : "As rodadas concluídas e suas notas ficarão salvas. As rodadas pendentes permanecerão prontas para retomar em outra sessão."}
              {" "}Os alunos verão uma tela informando que a simulação continuará em outro dia.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={pauseSimulation}>Pausar simulação</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Tabs defaultValue="monitoring">
        <TabsListLine>
          <TabsTriggerLine value="monitoring"><Users className="h-4 w-4" />{t("sim_round")}</TabsTriggerLine>
          <TabsTriggerLine value="analytics"><BarChart3 className="h-4 w-4" />{t("sim_tab_analytics")}</TabsTriggerLine>
          <TabsTriggerLine value="rubrica"><BookOpen className="h-4 w-4" />Rubrica e metodologia</TabsTriggerLine>
        </TabsListLine>

        {/* Monitoring Tab */}
        <TabsContent value="monitoring" className="mt-6 space-y-4">
          <RoteiroDevolutiva />
          {rounds.length === 0 && students.length > 0 && (
            <Card className="border-primary/30 bg-brand-soft p-5 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              <div className="space-y-1">
                <p className="font-medium text-foreground">A simulação ainda não foi preparada.</p>
                <p className="text-sm text-muted-foreground">
                  {readyStudentsCount > 0
                    ? `${readyStudentsCount}/${students.length} alunos prontos. Abra a sala do professor para formar duplas, gerar as rodadas e liberar a atividade.`
                    : `${students.length} alunos cadastrados. Abra a sala do professor para formar duplas, gerar as rodadas e liberar a atividade.`}
                </p>
              </div>
              <Button onClick={openProfessorRoom} className="gap-2 shrink-0">
                <Play className="h-4 w-4" />
                Abrir sala do professor
              </Button>
            </Card>
          )}

          {/* Professor action buttons */}
          {rounds.length > 0 && (
            <Card className="p-4">
              <div className="flex flex-wrap items-center gap-3">
                {needsMaterialRelease && (
                  <Button onClick={releaseMaterials} className="gap-2">
                    <BookOpen className="h-4 w-4" />
                    Liberar materiais — ciclo {nextPendingRound?.cycle}
                  </Button>
                )}
                {materialsReleasedButNotStarted && (
                  <Button onClick={startNextRound} className="gap-2">
                    <Play className="h-4 w-4" />
                    Iniciar rodada {nextPendingRound?.round_number}
                  </Button>
                )}
                {activeRound && (
                  <Button variant="destructive" onClick={endActiveRound} className="gap-2">
                    <Square className="h-4 w-4" />
                    Encerrar rodada {activeRound.round_number}
                  </Button>
                )}
                {!needsMaterialRelease && !materialsReleasedButNotStarted && !activeRound && rounds.every((r: any) => r.status === "completed") && (
                  <StatusBadge tone="ok"><CheckCircle className="h-3.5 w-3.5" /> Todas as rodadas concluídas</StatusBadge>
                )}
                {!needsMaterialRelease && !materialsReleasedButNotStarted && !activeRound && nextPendingRound && (
                  <Button onClick={releaseMaterials} className="gap-2">
                    <BookOpen className="h-4 w-4" />
                    Liberar materiais — ciclo {nextPendingRound.cycle}
                  </Button>
                )}

                {/* Pause / Resume controls for multi-day execution */}
                {isPaused && (
                  <Button onClick={resumeSimulation} className="gap-2 ml-auto">
                    <PlayCircle className="h-4 w-4" />
                    Retomar simulação
                  </Button>
                )}
                {canPause && (
                  <Button variant="outline" onClick={() => setPauseDialogOpen(true)} className="gap-2 ml-auto">
                    <PauseCircle className="h-4 w-4" />
                    Pausar e continuar em outro dia
                  </Button>
                )}
              </div>
            </Card>
          )}

          {/* All participants */}
          {participants.length > 0 && (
            <Card className="p-5">
              <div className="flex items-baseline justify-between gap-3 mb-3">
                <h3 className="font-heading text-lg font-medium">Participantes <span className="font-mono text-sm text-muted-foreground">{participants.length}</span></h3>
                <span className="text-xs text-muted-foreground">{`${readyStudentsCount}/${students.length} alunos prontos`}</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                {participants.map((p: any) => (
                  <div key={p.id} className="flex items-center gap-2 rounded-lg bg-sunken p-2.5">
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-brand-soft text-xs font-medium text-brand-text">
                      {(p.student_name || "?").split(/\s+/).filter(Boolean).slice(0, 2).map((w: string) => w[0]?.toUpperCase()).join("")}
                    </span>
                    <div className="min-w-0 flex-1">
                      <span className="text-sm font-medium block truncate">{p.student_name}</span>
                      {p.student_email && (
                        <span className="text-xs text-muted-foreground block truncate">{p.student_email}</span>
                      )}
                    </div>
                    <StatusBadge tone={p.status === "ready" ? "ok" : onlineIds.includes(p.id) ? "info" : "neutral"} className="shrink-0">
                      {p.status === "ready" ? "Pronto" : onlineIds.includes(p.id) ? "Na sala" : "Aguardando"}
                    </StatusBadge>
                  </div>
                ))}
              </div>
            </Card>
          )}

          {rounds.length === 0 && participants.length === 0 && (
            <Card className="flex flex-col items-center justify-center py-14 text-center">
              <Users className="h-10 w-10 text-muted-foreground/40 mb-4" />
              <p className="text-muted-foreground">Nenhum aluno acessou a sala ainda.</p>
              <p className="text-sm text-muted-foreground mt-1">Compartilhe o PIN <span className="font-mono font-semibold text-foreground">{room?.access_code}</span> com os alunos.</p>
              <Button onClick={openProfessorRoom} variant="outline" className="mt-4 gap-2">
                <Play className="h-4 w-4" />
                Abrir sala do professor
              </Button>
            </Card>
          )}

          {rounds.map((round: any) => {
            const roundAssignments = assignments.filter((a: any) => a.round_id === round.id);
            const roundResponses = responses.filter((r: any) => r.round_id === round.id);
            const isActive = round.status === "active";
            const isCompleted = round.status === "completed";
            const isPending = round.status === "pending";

            // Eligible substitutes: every student in the room. Students free in this round come first;
            // students already assigned here can also be chosen (roles are traded).
            const usedRoleById = new Map<string, string>(
              roundAssignments.map((a: any) => [a.participant_id, a.assigned_role])
            );
            const swapCandidates = [...students].sort((a: any, b: any) => {
              const au = usedRoleById.has(a.id) ? 1 : 0;
              const bu = usedRoleById.has(b.id) ? 1 : 0;
              if (au !== bu) return au - bu;
              return (a.student_name || "").localeCompare(b.student_name || "");
            });

            return (
              <Card key={round.id} className={`overflow-hidden ${isActive ? "ring-2 ring-primary" : ""}`}>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b bg-sunken px-5 py-3">
                  <h3 className="font-heading text-lg font-medium">
                    {t("sim_round")} {round.round_number} <span className="text-sm text-muted-foreground">· {t("sim_cycle")} {round.cycle}</span>
                  </h3>
                  <div className="flex items-center gap-2">
                    {isCompleted && <StatusBadge tone="ok"><CheckCircle className="h-3 w-3" />{t("sim_status_completed")}</StatusBadge>}
                    {isActive && <StatusBadge tone="info" dot>{t("sim_status_active")}</StatusBadge>}
                    {isPending && <StatusBadge tone="neutral">{t("sim_status_pending")}</StatusBadge>}
                    {isPending && !activeRound && nextPendingRound?.id !== round.id && (
                      <Button size="sm" variant="outline" onClick={() => startSpecificRound(round)} className="gap-1">
                        <SkipForward className="h-3.5 w-3.5" />
                        Iniciar esta rodada
                      </Button>
                    )}
                  </div>
                </div>
                <div className="divide-y">
                  {roundAssignments.map((a: any) => {
                    let caseLabel = "";
                    if (a.assigned_role === "patient" && a.case_index != null) {
                      const patientScriptForm = forms.find((f: any) => f.form_type === "patient_script");
                      const content = patientScriptForm?.content_json as any;
                      if (Array.isArray(content) && content[0]?.cases) {
                        caseLabel = content[0].cases[a.case_index]?.title || `Caso ${a.case_index + 1}`;
                      }
                    }
                    const canSwap = !isCompleted && (a.assigned_role === "patient" || a.assigned_role === "observer");
                    const canChangeCase = !isCompleted && a.assigned_role === "patient" && availableCases.length > 0;
                    return (
                      <div key={a.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                        <StatusBadge tone={roleTone[a.assigned_role] || "neutral"} className="w-28 justify-center">
                          {roleLabels[a.assigned_role] || a.assigned_role}
                        </StatusBadge>
                        <span className="text-sm font-medium">
                          {a.simulation_participants?.student_name || "—"}
                        </span>
                        {caseLabel && (
                          <span className="text-xs text-muted-foreground">({caseLabel})</span>
                        )}
                        {roundResponses.some((r: any) => r.participant_id === a.participant_id && r.submitted_at) && (
                          <StatusBadge tone="ok"><CheckCircle className="h-3 w-3" />Enviou</StatusBadge>
                        )}
                        <div className="ml-auto flex flex-wrap items-center gap-2">
                          {canChangeCase && (
                            <Select
                              value={a.case_index != null ? String(a.case_index) : undefined}
                              onValueChange={(val) => changeAssignmentCase(a.id, Number(val))}
                            >
                              <SelectTrigger className="h-8 w-auto text-xs gap-1 border-dashed">
                                <FileText className="h-3 w-3" />
                                <SelectValue placeholder="Trocar caso" />
                              </SelectTrigger>
                              <SelectContent>
                                {availableCases.map((c) => (
                                  <SelectItem key={c.index} value={String(c.index)} className="text-xs">
                                    {c.title}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          )}
                          {canSwap && swapCandidates.length > 0 && (
                            <Select onValueChange={(val) => swapAssignmentParticipant(a.id, val)}>
                              <SelectTrigger className="h-8 w-auto text-xs gap-1 border-dashed">
                                <UserCog className="h-3 w-3" />
                                <SelectValue placeholder="Substituir" />
                              </SelectTrigger>
                              <SelectContent>
                                {swapCandidates
                                  .filter((c: any) => c.id !== a.participant_id)
                                  .map((c: any) => {
                                    const busyRole = usedRoleById.get(c.id);
                                    return (
                                      <SelectItem key={c.id} value={c.id} className="text-xs">
                                        {c.student_name}
                                        {busyRole ? ` — trocar com ${roleLabels[busyRole] || busyRole}` : ""}
                                      </SelectItem>
                                    );
                                  })}
                              </SelectContent>
                            </Select>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </Card>
            );
          })}
        </TabsContent>

        {/* Analytics Tab */}
        <TabsContent value="rubrica" className="mt-6">
          <RubricaMetodologia conteudo={RUBRICA_ANAMNESE} />
        </TabsContent>

        <TabsContent value="analytics" className="mt-6 space-y-6">
          {analyticsData.studentSummaries.length > 0 ? (
            <>
              {retornosPaciente.length > 0 && (
                <Card className="flex flex-col gap-3 p-5 md:flex-row md:items-center md:justify-between">
                  <div className="space-y-1">
                    <p className="font-medium">Retorno aos alunos-pacientes</p>
                    <p className="text-sm text-muted-foreground">
                      {retornosPaciente.length} aluno(s) têm retorno do observador (seguiu o roteiro e observações). Revise nas rodadas abaixo e envie por e-mail, sem nota.
                    </p>
                  </div>
                  <Button onClick={enviarRetornoPacientes} disabled={sendingFeedback}>{sendingFeedback ? "Enviando..." : "Enviar retorno por e-mail"}</Button>
                </Card>
              )}
              <Card className="p-6">
                <h3 className="font-heading text-lg font-medium mb-4">{t("sim_analytics_avg")} — {t("sim_analytics_student")}</h3>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("sim_analytics_student")}</TableHead>
                      <TableHead className="text-center">{t("sim_round")}</TableHead>
                      <TableHead className="text-center">{t("sim_analytics_avg")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {analyticsData.studentSummaries.map((s) => (
                      <TableRow key={s.name}>
                        <TableCell className="font-medium">{s.name}</TableCell>
                        <TableCell className="text-center font-mono">{s.roundCount}</TableCell>
                        <TableCell className="text-center font-mono font-medium">{s.avg}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Card>

              <Card className="p-6">
                <h3 className="font-heading text-lg font-medium mb-2">{t("sim_analytics_responses")}</h3>
                <Accordion type="single" collapsible className="w-full">
                  {analyticsData.roundAnalytics.map((ra) => (
                    <AccordionItem key={ra.round.id} value={ra.round.id}>
                      <AccordionTrigger className="text-sm">
                        <div className="flex flex-wrap items-center gap-3">
                          <span>{t("sim_round")} {ra.round.round_number} · {t("sim_cycle")} {ra.round.cycle}</span>
                          <StatusBadge tone="neutral">
                            <Stethoscope className="h-3 w-3" />{ra.professionalName}
                          </StatusBadge>
                          <span className="font-mono font-medium">{ra.totalScore.toFixed(1)}/10</span>
                          {ra.anamnesisResponse && !ra.comRegistro && <StatusBadge tone="warn">registro a pontuar</StatusBadge>}
                          {ra.registroZerado && <StatusBadge tone="bad">registro não enviado (vale 0)</StatusBadge>}
                        </div>
                      </AccordionTrigger>
                      <AccordionContent className="space-y-4">
                        <div className="grid grid-cols-3 gap-2 text-sm">
                          <div className="flex items-center gap-1.5">
                            <Stethoscope className="h-4 w-4 text-info" />
                            <span>{ra.professionalName}</span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <Users className="h-4 w-4 text-success" />
                            <span>{ra.patientName}</span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <Eye className="h-4 w-4 text-warning-ink" />
                            <span>{ra.observerName}</span>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                          <div className="rounded-lg bg-sunken p-3">
                            <p className="label-mono">{t("sim_form_professor_eval")}</p>
                            <p className="mt-2 font-heading text-2xl font-medium tabular-nums">{ra.profScore.toFixed(1)}<span className="text-sm text-muted-foreground">/10</span></p>
                          </div>
                          <div className="rounded-lg bg-sunken p-3">
                            <p className="label-mono">{t("sim_form_observer_eval")}</p>
                            <p className="mt-2 font-heading text-2xl font-medium tabular-nums">{ra.obsScore.toFixed(1)}<span className="text-sm text-muted-foreground">/10</span></p>
                          </div>
                          <div className="rounded-lg bg-sunken p-3">
                            <p className="label-mono">Registro escrito</p>
                            <p className="mt-2 font-heading text-2xl font-medium tabular-nums">{ra.registroScore != null ? ra.registroScore.toFixed(1) : "—"}<span className="text-sm text-muted-foreground">/10</span></p>
                          </div>
                          <div className="rounded-lg bg-brand-soft p-3">
                            <p className="label-mono">{ra.comRegistro ? "Nota da rodada" : t("sim_score_average_label")}</p>
                            <p className="mt-2 font-heading text-2xl font-medium tabular-nums text-brand-text">{ra.totalScore.toFixed(1)}<span className="text-sm">/10</span></p>
                          </div>
                        </div>

                        {ra.anamnesisResponse && (
                          <div className="rounded-lg border p-3">
                            <p className="text-sm font-medium mb-2 flex items-center gap-1.5">
                              <FileText className="h-4 w-4" /> {t("sim_form_anamnesis")}
                            </p>
                            {renderFormResponseReadOnly(ra.anamnesisResponse, forms.find((f: any) => f.form_type === "anamnesis"))}
                          </div>
                        )}

                        {ra.anamnesisResponse && (
                          <RegistroScoring
                            key={`${ra.anamnesisResponse.id}-${ra.comRegistro}`}
                            roomId={roomId!}
                            response={ra.anamnesisResponse}
                            anamneseFields={(() => {
                              const f = forms.find((x: any) => x.form_type === "anamnesis");
                              return Array.isArray(f?.content_json) ? (f!.content_json as unknown as FormField[]) : [];
                            })()}
                            caseItem={fullCases[ra.caseIndex] || fullCases[0]}
                            seguiuRoteiro={(() => {
                              const f = forms.find((x: any) => x.form_type === "observer_eval");
                              return retornoDaRodada(Array.isArray(f?.content_json) ? (f!.content_json as unknown as FormField[]) : [], (ra.obsResponse?.answers_json as Record<string, any> | undefined))?.seguiu_roteiro;
                            })()}
                            onSaved={() => queryClient.invalidateQueries({ queryKey: ["simulation-responses", roomId] })}
                          />
                        )}

                        {ra.profResponse && (
                          <div className="rounded-lg border p-3">
                            <p className="text-sm font-medium mb-2 flex items-center gap-1.5">
                              <GraduationCap className="h-4 w-4" /> {t("sim_form_professor_eval")}
                            </p>
                            {renderFormResponseReadOnly(ra.profResponse, forms.find((f: any) => f.form_type === "professor_eval"))}
                          </div>
                        )}

                        {ra.obsResponse && (
                          <div className="rounded-lg border p-3">
                            <p className="text-sm font-medium mb-2 flex items-center gap-1.5">
                              <Eye className="h-4 w-4" /> {t("sim_form_observer_eval")}
                            </p>
                            {renderFormResponseReadOnly(ra.obsResponse, forms.find((f: any) => f.form_type === "observer_eval"))}
                          </div>
                        )}
                      </AccordionContent>
                    </AccordionItem>
                  ))}
                </Accordion>
              </Card>
            </>
          ) : (
            <Card className="flex flex-col items-center justify-center py-14 text-center">
              <BarChart3 className="h-10 w-10 text-muted-foreground/40 mb-4" />
              <p className="text-muted-foreground">{t("sim_analytics_no_data")}</p>
            </Card>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
