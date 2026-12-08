import { PROFESSOR_V2 } from "@/lib/anamnese-v2-criterios";
import FormAnswersView from "@/components/forms/FormAnswersView";
import { useState, useEffect, useRef, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import FormRenderer from "@/components/forms/FormRenderer";
import type { FormField } from "@/components/forms/types";
import { isPatientRoteiro, roteiroToText } from "@/lib/vp-patient-roteiro";
import { CaseScriptContent, ObserverScriptSummary } from "@/components/simulation/PatientScriptView";
import { supabase } from "@/integrations/supabase/client";
import { useLanguage } from "@/i18n/LanguageContext";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Checkbox } from "@/components/ui/checkbox";
import { Slider } from "@/components/ui/slider";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sparkles, Clock, FileText, Users, Stethoscope, Eye, GraduationCap, Send, Play, Square, ChevronRight, RefreshCw, BookOpen, CheckCircle, Trash2, UserRound, PauseCircle, PlayCircle, UserCog, SkipForward } from "lucide-react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { toast } from "@/hooks/use-toast";
import { generateRounds } from "@/lib/simulation-distribution";
import {
  areCycleMaterialsReleased,
  canAccessCycleMaterials,
  getCycleCaseIndex,
  getMaterialStudyRole,
  hasCycleStarted,
  getMaterialCycle,
  getPendingRoundsSorted,
} from "@/lib/simulation-materials";
import SimulationPausedView from "@/components/simulation/SimulationPausedView";
import { useFormDraft } from "@/hooks/use-form-draft";
import DraftStatusBadge from "@/components/forms/DraftStatusBadge";
import MakeupSetupDialog from "@/components/simulation/MakeupSetupDialog";


// FormField type imported from @/components/forms/types

const normalizeParticipantEmail = (value: string) => value.trim().toLowerCase();
const normalizeAccessCode = (value: string) => value.trim().toLowerCase();
const shouldMarkParticipantAsJoined = (participantStatus: string, rounds: any[]) =>
  participantStatus === "waiting" &&
  !rounds.some((round: any) => round.materials_released || round.status === "active" || round.status === "completed");

/** Chama a função do aluno da anamnese (PIN + e-mail). Lança Error com a mensagem do servidor. */
async function chamarSim(body: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke("sim-aluno", { body });
  if (error) {
    let msg = error.message;
    try { const j = await (error as any).context?.json?.(); if (j?.error) msg = j.error; } catch { /* mantém */ }
    throw new Error(msg);
  }
  if (data?.error) throw new Error(data.error);
  return data;
}

export default function SimulationJoin() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const [pin, setPin] = useState(() => sessionStorage.getItem("sim_pin") || "");
  const [email, setEmail] = useState(() => sessionStorage.getItem("sim_email") || "");
  const [joined, setJoined] = useState(false);
  const [room, setRoom] = useState<any>(null);
  const [participant, setParticipant] = useState<any>(null);
  const [activeRound, setActiveRound] = useState<any>(null);
  const [assignment, setAssignment] = useState<any>(null);
  const [forms, setForms] = useState<any[]>([]);
  const [answers, setAnswers] = useState<Record<string, any>>({});
  const [feedback, setFeedback] = useState("");
  const [feedbackAiLoading, setFeedbackAiLoading] = useState(false);
  const [feedbackAiNotas, setFeedbackAiNotas] = useState<{ acrescentado: string[]; divergencias: string[] } | null>(null);
  const [timeLeft, setTimeLeft] = useState<number | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [allRounds, setAllRounds] = useState<any[]>([]);
  const [completedResponses, setCompletedResponses] = useState<any[]>([]);
  const [allParticipants, setAllParticipants] = useState<any[]>([]);
  const [allAssignments, setAllAssignments] = useState<any[]>([]);
  const [materialsReady, setMaterialsReady] = useState(false);
  const [studentsReady, setStudentsReady] = useState<string[]>([]);
  const [redirectSeconds, setRedirectSeconds] = useState<number | null>(null);
  const [pauseDialogOpen, setPauseDialogOpen] = useState(false);
  const [makeupDialogOpen, setMakeupDialogOpen] = useState(false);

  const pauseSimulation = async () => {
    if (!room?.id) return;
    const { error } = await supabase.from("simulation_rooms").update({ status: "paused" }).eq("id", room.id);
    setPauseDialogOpen(false);
    if (error) {
      toast({ title: "Erro ao pausar", description: error.message, variant: "destructive" });
      return;
    }
    setRoom((prev: any) => prev ? { ...prev, status: "paused" } : prev);
    toast({ title: "Simulação pausada", description: "Os alunos verão uma tela informando que a sessão continuará em outro dia." });
  };

  const resumeSimulation = async () => {
    if (!room?.id) return;
    const { error } = await supabase.from("simulation_rooms").update({ status: "active" }).eq("id", room.id);
    if (error) {
      toast({ title: "Erro ao retomar", description: error.message, variant: "destructive" });
      return;
    }
    setRoom((prev: any) => prev ? { ...prev, status: "active" } : prev);
    toast({ title: "Simulação retomada", description: "Você pode continuar a partir da próxima rodada pendente." });
  };

  const syncJoinedPresence = async (
    participantRecord: any,
    participantsData: any[],
    roundsData: any[],
  ) => {
    if (!participantRecord || !shouldMarkParticipantAsJoined(participantRecord.status, roundsData)) {
      return { participantRecord, participantsData };
    }

    const { error } = await supabase
      .from("simulation_participants")
      .update({ status: "joined" })
      .eq("id", participantRecord.id)
      .eq("status", "waiting");

    if (error) {
      return { participantRecord, participantsData };
    }

    const joinedParticipant = { ...participantRecord, status: "joined" };

    return {
      participantRecord: joinedParticipant,
      participantsData: participantsData.map((currentParticipant: any) =>
        currentParticipant.id === joinedParticipant.id ? joinedParticipant : currentParticipant
      ),
    };
  };

  /** Aplica na tela o estado que a função devolve para o aluno (entrada e atualização periódica). */
  const aplicarEstadoAluno = (r: any) => {
    setRoom(r.sala);
    setParticipant(r.participante);
    setForms(r.formularios || []);
    setAllParticipants([r.participante]);
    setAllRounds(r.rodadas || []);
    setAllAssignments(r.atribuicoes || []);
    setActiveRound(r.rodadaAtiva || null);
    setAssignment(r.minhaAtribuicao || null);
    setSubmitted(!!r.enviou);
    setMaterialsReady(!!r.materiaisProntos);
  };

  /** Professor logado abre a própria sala pelo painel (?sala=<id>), sem digitar PIN nem e-mail. */
  const entrarComoDono = async (roomId: string) => {
    const { data: sess } = await supabase.auth.getSession();
    const user = sess.session?.user;
    if (!user) {
      navigate(`/auth?voltar=${encodeURIComponent(`/simulation/join?sala=${roomId}`)}`);
      return;
    }
    const { data: sala } = await supabase.from("simulation_rooms").select("id, access_code, user_id").eq("id", roomId).maybeSingle();
    if (!sala || sala.user_id !== user.id) {
      toast({ title: "Sala não encontrada", description: "Esta sala não existe ou pertence a outra conta de professor.", variant: "destructive" });
      return;
    }
    const { data: parts } = await supabase.from("simulation_participants").select("id, student_email, participant_role").eq("room_id", roomId);
    const prof = (parts || []).find((p: any) => p.participant_role === "professor");
    let emailProf = (prof?.student_email || "").trim().toLowerCase();
    if (!emailProf) {
      emailProf = (user.email || "").trim().toLowerCase();
      const nome = (user.user_metadata as any)?.full_name || (user.user_metadata as any)?.name || "Professor";
      const { error } = prof
        ? await supabase.from("simulation_participants").update({ student_email: emailProf }).eq("id", prof.id)
        : await supabase.from("simulation_participants").insert({
            room_id: roomId, student_name: nome, student_email: emailProf, participant_role: "professor", pair_index: -1, pair_position: "X",
          });
      if (error) {
        toast({ title: "Não foi possível abrir a sala", description: error.message, variant: "destructive" });
        return;
      }
    }
    await joinRoomWithCredentials(sala.access_code, emailProf);
  };

  // Auto-join if redirected from StudentAuth
  useEffect(() => {
    const salaId = new URLSearchParams(window.location.search).get("sala");
    if (salaId) {
      setTimeout(() => { entrarComoDono(salaId); }, 100);
      return;
    }
    const savedPin = sessionStorage.getItem("sim_pin");
    const savedEmail = sessionStorage.getItem("sim_email");
    if (savedPin && savedEmail) {
      sessionStorage.removeItem("sim_pin");
      sessionStorage.removeItem("sim_email");
      setTimeout(() => {
        joinRoomWithCredentials(savedPin, savedEmail);
      }, 100);
    }
  }, []);

  const joinRoomWithCredentials = async (pinVal: string, emailVal: string) => {
    const normalizedPin = normalizeAccessCode(pinVal);
    const normalizedEmail = normalizeParticipantEmail(emailVal);

    // Aluno: tudo vem da função, que só entrega o que o papel dele pode ver.
    // O professor conduz a sala com a própria conta (dono da sala); o PIN e o e-mail dele sozinhos não bastam.
    // Professor da sala e PIN que não é de simulação (paciente virtual) seguem o fluxo abaixo.
    let r: any;
    try {
      r = await chamarSim({ action: "entrar", access_code: normalizedPin, email: normalizedEmail });
    } catch (e: any) {
      toast({ title: t("student_error"), description: e?.message || t("student_connection_error"), variant: "destructive" });
      return;
    }
    if (r?.ok && !r.professor) {
      setPin(normalizedPin);
      setEmail(normalizedEmail);
      aplicarEstadoAluno(r);
      setJoined(true);
      return;
    }
    let professorId: string | null = null;
    if (r?.ok && r.professor) {
      const { data: sess } = await supabase.auth.getSession();
      professorId = sess.session?.user?.id ?? null;
      if (!professorId) {
        // Guarda o PIN e o e-mail e leva ao login; ao voltar, a entrada na sala é automática
        sessionStorage.setItem("sim_pin", normalizedPin);
        sessionStorage.setItem("sim_email", normalizedEmail);
        toast({ title: "Entre com a sua conta de professor", description: "Para conduzir a simulação é preciso fazer login. Levando você ao login." });
        navigate("/auth?voltar=/simulation/join");
        return;
      }
    }
    if (r && !r.ok && r.motivo === "email") {
      toast({ title: t("student_access_denied"), description: t("sim_not_registered"), variant: "destructive" });
      return;
    }
    if (r && !r.ok && r.motivo === "rascunho") {
      toast({ title: t("student_error"), description: "Esta sala de simulação ainda não foi ativada pelo professor.", variant: "destructive" });
      return;
    }

    const { data: roomData, error: roomErr } = await supabase
      .from("simulation_rooms")
      .select("*")
      .eq("access_code", normalizedPin)
      .maybeSingle();

    if (roomErr || !roomData) {
      // Check if PIN belongs to a virtual patient room and redirect
      // O PIN pode ser de um paciente virtual: a conferência é feita pela função vp-aluno
      const { data: vp } = await supabase.functions.invoke("vp-aluno", {
        body: { action: "verificar", pin: normalizedPin, email: normalizedEmail, modo: "individual", group_emails: [] },
      });

      if (vp?.encontrado) {
        if (vp.erro) {
          toast({ title: vp.erro.title, description: vp.erro.description, variant: "destructive" });
          return;
        }
        sessionStorage.setItem("vp_pin", normalizedPin);
        sessionStorage.setItem("vp_email", vp.email);
        if (vp.destino === "feedback") {
          navigate(`/virtual-patients/feedback/${vp.cvp_id}`);
          return;
        }
        if (vp.aviso) toast({ title: vp.aviso.title, description: vp.aviso.description });
        sessionStorage.setItem("vp_student_name", vp.nome || "");
        if (vp.grupo) {
          sessionStorage.setItem("vp_group_emails", JSON.stringify(vp.grupo.emails));
          sessionStorage.setItem("vp_group_names", JSON.stringify(vp.grupo.nomes));
        } else {
          sessionStorage.removeItem("vp_group_emails");
          sessionStorage.removeItem("vp_group_names");
        }
        navigate(`/virtual-patients/room/${vp.cvp_id}`);
        return;
      }

      toast({ title: t("student_error"), description: t("sim_room_not_found"), variant: "destructive" });
      return;
    }

    if (professorId && roomData.user_id !== professorId) {
      toast({ title: t("student_access_denied"), description: "Esta sala pertence a outra conta de professor.", variant: "destructive" });
      return;
    }

    // Check if room is active (not draft)
    if (roomData.status === "draft") {
      toast({ title: t("student_error"), description: "Esta sala de simulação ainda não foi ativada pelo professor.", variant: "destructive" });
      return;
    }

    const { data: participantsData, error: participantsErr } = await supabase
      .from("simulation_participants")
      .select("*")
      .eq("room_id", roomData.id);

    if (participantsErr) {
      toast({ title: t("student_error"), description: t("student_connection_error"), variant: "destructive" });
      return;
    }

    const matchedParticipant = (participantsData || []).find(
      (currentParticipant: any) => normalizeParticipantEmail(currentParticipant.student_email || "") === normalizedEmail
    );

    if (!matchedParticipant) {
      toast({ title: t("student_access_denied"), description: t("sim_not_registered"), variant: "destructive" });
      return;
    }

    const { data: roundsData } = await supabase
      .from("simulation_rounds")
      .select("id, status, materials_released")
      .eq("room_id", roomData.id);

    const syncedPresence = await syncJoinedPresence(matchedParticipant, participantsData || [], roundsData || []);
    const participantForSession = syncedPresence.participantRecord;
    const participantsForSession = syncedPresence.participantsData;

    const { data: formsData } = await supabase
      .from("simulation_forms")
      .select("*")
      .eq("room_id", roomData.id);

    setPin(normalizedPin);
    setEmail(normalizedEmail);
    setRoom(roomData);
    setParticipant(participantForSession);
    setForms(formsData || []);
    setAllParticipants(participantsForSession || []);
    setMaterialsReady(participantForSession?.status === "ready");
    setJoined(true);
  };

  const joinRoom = async () => {
    await joinRoomWithCredentials(pin, email);
  };

  // Realtime presence: informa ao painel do professor que o aluno está na sala
  useEffect(() => {
    if (!joined || !room?.id || !participant?.id) return;
    const channel = supabase.channel(`sim-presence-${room.id}`, {
      config: { presence: { key: participant.id } },
    });
    channel.subscribe(async (status) => {
      if (status === "SUBSCRIBED") {
        await channel.track({ participant_id: participant.id, at: new Date().toISOString() });
      }
    });
    return () => { supabase.removeChannel(channel); };
  }, [joined, room?.id, participant?.id]);

  const isProfessor = participant?.participant_role === "professor";

  // Aluno: atualiza o estado pela função a cada 5 s (a entrada já trouxe o primeiro estado)
  useEffect(() => {
    if (!joined || isProfessor || !participant?.id) return;
    let vivo = true;
    const atualizar = async () => {
      try {
        const r = await chamarSim({ action: "estado", access_code: pin, email });
        if (vivo && r?.ok) aplicarEstadoAluno(r);
      } catch (e) {
        console.error("estado da sala", e);
      }
    };
    const interval = setInterval(atualizar, 5000);
    return () => { vivo = false; clearInterval(interval); };
  }, [joined, isProfessor, participant?.id, pin, email]);

  // Professor: poll for active round, all rounds, and participants
  useEffect(() => {
    if (!joined || !room || !isProfessor) return;
    const poll = async () => {
      const { data: roundsAll } = await supabase
        .from("simulation_rounds")
        .select("*")
        .eq("room_id", room.id)
        .order("round_number", { ascending: true });
      setAllRounds(roundsAll || []);

      const { data: participantsDataRaw } = await supabase
        .from("simulation_participants")
        .select("*")
        .eq("room_id", room.id);

      const currentParticipant = (participantsDataRaw || []).find((currentParticipant: any) => {
        if (participant?.id) return currentParticipant.id === participant.id;
        return normalizeParticipantEmail(currentParticipant.student_email || "") === normalizeParticipantEmail(email);
      });

      const syncedPresence = await syncJoinedPresence(currentParticipant, participantsDataRaw || [], roundsAll || []);
      const participantsData = syncedPresence.participantsData;
      const refreshedParticipant = syncedPresence.participantRecord;

      setAllParticipants(participantsData || []);

      // Load all assignments for all rounds
      if (roundsAll && roundsAll.length > 0) {
        const roundIds = roundsAll.map((r: any) => r.id);
        const { data: assignsAll } = await supabase
          .from("simulation_round_assignments")
          .select("*")
          .in("round_id", roundIds);
        setAllAssignments(assignsAll || []);
      }

      const activeR = roundsAll?.find((r: any) => r.status === "active") || null;
      setActiveRound(activeR);

      if (activeR && participant) {
        const { data: assigns } = await supabase
          .from("simulation_round_assignments")
          .select("*")
          .eq("round_id", activeR.id)
          .eq("participant_id", participant.id)
          .limit(1);
        const currentAssignment = assigns?.[0] || null;
        setAssignment(currentAssignment);

        const { data: resp } = await supabase
          .from("simulation_responses")
          .select("*")
          .eq("round_id", activeR.id)
          .eq("participant_id", participant.id)
          .not("submitted_at", "is", null);

        // Only block editing when a response already exists for the form of the
        // role the participant currently holds. After a substitution the student
        // may already have submitted another role's form in this same round.
        const roleFormMap: Record<string, string> = {
          professional: "anamnesis",
          patient: "patient_script",
          observer: "observer_eval",
          professor: "professor_eval",
        };
        const currentFormType = currentAssignment ? roleFormMap[currentAssignment.assigned_role] : null;
        const currentForm = currentFormType ? forms.find((f: any) => f.form_type === currentFormType) : null;
        const submittedForms = (resp || []).map((r: any) => r.form_id);
        setSubmitted(currentForm ? submittedForms.includes(currentForm.id) : submittedForms.length > 0);
      } else {
        setAssignment(null);
        setSubmitted(false);
      }


      // Load completed round responses for professor
      if (isProfessor) {
        const completedRounds = (roundsAll || []).filter((r: any) => r.status === "completed");
        if (completedRounds.length > 0) {
          const roundIds = completedRounds.map((r: any) => r.id);
          const { data: responses } = await supabase
            .from("simulation_responses")
            .select("*")
            .in("round_id", roundIds);
          setCompletedResponses(responses || []);
        }
      }
    };
    poll();
    const interval = setInterval(poll, 5000);
    return () => clearInterval(interval);
  }, [joined, room, participant, isProfessor, forms]);

  // Timer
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

  const formatTime = (s: number) => `${Math.floor(s / 60).toString().padStart(2, "0")}:${(s % 60).toString().padStart(2, "0")}`;

  const getFormForRole = (): any | null => {
    if (!assignment) return null;
    const roleFormMap: Record<string, string> = {
      professional: "anamnesis",
      patient: "patient_script",
      observer: "observer_eval",
      professor: "professor_eval",
    };
    const formType = roleFormMap[assignment.assigned_role];
    return forms.find((f: any) => f.form_type === formType) || null;
  };

  // Autosave draft for the currently-active form (anamnese / observer / professor eval)
  const currentDraftFormId = useMemo(() => {
    const isProf = participant?.participant_role === "professor";
    if (isProf) {
      return forms.find((f: any) => f.form_type === "professor_eval")?.id || null;
    }
    return getFormForRole()?.id || null;
  }, [participant, forms, assignment]);

  const simDraftKey =
    activeRound && participant && currentDraftFormId && !submitted
      ? `simulation:${activeRound.id}:${participant.id}:${currentDraftFormId}`
      : null;
  const simDraft = useFormDraft({
    draftKey: simDraftKey,
    module: "simulation",
    accessCode: pin,
    email,
    enabled: !submitted,
  });
  const simDraftRestoredKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (!simDraftKey || !simDraft.loaded || submitted) return;
    if (simDraftRestoredKeyRef.current === simDraftKey) return;
    if (simDraft.draft) {
      const d: any = simDraft.draft;
      const savedAnswers = d.answers && typeof d.answers === "object" ? d.answers : d;
      if (savedAnswers && typeof savedAnswers === "object" && Object.keys(savedAnswers).length > 0) {
        setAnswers(savedAnswers);
        if (typeof d.feedback === "string") setFeedback(d.feedback);
        toast({ title: "Rascunho recuperado", description: "Suas respostas anteriores foram restauradas." });
      }
    }
    simDraftRestoredKeyRef.current = simDraftKey;
  }, [simDraftKey, simDraft.loaded, simDraft.draft, submitted]);

  useEffect(() => {
    if (!simDraftKey || submitted || !simDraft.loaded) return;
    simDraft.saveDraft({ answers, feedback });
  }, [answers, feedback, simDraftKey, simDraft.loaded, submitted]);


  // Feedback geral escrito pela IA a partir dos pontos fortes e das oportunidades de melhoria que o professor anotou
  const escreverFeedbackComIa = async (fields: FormField[]) => {
    const { LABEL_PONTOS_FORTES, LABEL_OPORTUNIDADES } = await import("@/lib/form-templates/pharmacy-avaliacao-anamnese-v2");
    const texto = (rotulo: string) => {
      // Compara sem diferenciar maiúsculas e acentos: modelos antigos usam "Pontos Fortes do Aluno"
      const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();
      const f = fields.find((x) => norm(x.label || "") === norm(rotulo));
      const v = f ? answers[f.id] : "";
      return typeof v === "string" ? v.trim() : "";
    };
    const pontos_fortes = texto(LABEL_PONTOS_FORTES);
    const oportunidades = texto(LABEL_OPORTUNIDADES);
    if (!pontos_fortes && !oportunidades) {
      toast({ title: "Escreva antes os pontos fortes ou as oportunidades de melhoria", variant: "destructive" });
      return;
    }
    if (feedback.trim() && !window.confirm("Já existe um feedback escrito. Substituir pelo texto da IA?")) return;
    // Notas marcadas nos critérios (sem os "Não se aplica" e sem os não respondidos): a IA usa só os destaques
    const criterios = fields
      .filter((f) => f.type === "scale" && (f.max_score || 0) > 0 && typeof answers[f.id] === "number")
      .map((f) => ({ criterio: f.label, nota: answers[f.id] as number, ancoras: f.description || "" }));
    // Roteiro do paciente que o aluno atendeu nesta rodada (sem as dicas de atuação, que são para quem faz o paciente)
    const pacienteDaRodada = allAssignments.find((a: any) => a.round_id === activeRound?.id && a.assigned_role === "patient");
    const casoAtendido = clinicalCases[pacienteDaRodada?.case_index ?? 0];
    const roteiro_texto = casoAtendido
      ? isPatientRoteiro(casoAtendido.roteiro)
        ? roteiroToText({ ...casoAtendido.roteiro, dicas_de_atuacao: [] })
        : casoAtendido.script
      : "";
    setFeedbackAiLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("write-professor-feedback", {
        body: { room_id: room?.id, access_code: room?.access_code, participant_id: participant?.id, round_id: activeRound?.id, pontos_fortes, oportunidades, criterios, roteiro_texto },
      });
      if (error || data?.error) throw new Error(data?.error || error?.message || "Falha ao chamar a IA");
      setFeedback(data.feedback);
      setFeedbackAiNotas({ acrescentado: data.acrescentado || [], divergencias: data.divergencias || [] });
      toast({ title: "Feedback escrito pela IA", description: "Leia, ajuste o que quiser e envie." });
    } catch (e) {
      toast({ title: "Não foi possível escrever o feedback com a IA", description: e instanceof Error ? e.message : String(e), variant: "destructive" });
    } finally {
      setFeedbackAiLoading(false);
    }
  };

  const submitForm = async () => {
    if (!window.confirm("Tem certeza que deseja enviar o formulário? Após o envio não será possível editar.")) return;
    if (!activeRound || !participant || !assignment) return;
    const form = getFormForRole();
    if (!form) return;

    // A nota do observador é calculada pelo servidor
    try {
      const r = await chamarSim({ action: "enviar", access_code: pin, email, answers, feedback });
      setSubmitted(true);
      await simDraft.clearDraft();
      toast(r?.ja_enviado ? { title: "Formulário já enviado" } : { title: t("sim_submitted") });
    } catch (e: any) {
      toast({ title: "Erro", description: e?.message || "Tente novamente.", variant: "destructive" });
    }
  };

  // Determine if current round is first round of its cycle
  const isFirstRoundOfCycle = (round: any) => {
    if (!round) return false;
    const sameRoundsInCycle = allRounds.filter((r: any) => r.cycle === round.cycle);
    sameRoundsInCycle.sort((a: any, b: any) => a.round_number - b.round_number);
    return sameRoundsInCycle.length > 0 && sameRoundsInCycle[0].id === round.id;
  };

  const pendingRounds = getPendingRoundsSorted(allRounds);
  const nextPendingRound = pendingRounds[0] || null;
  const materialCycle = getMaterialCycle(allRounds, activeRound);
  const materialCycleRounds = allRounds.filter((round: any) => round.cycle === materialCycle);
  const materialCycleRoundIds = materialCycleRounds.map((round: any) => round.id);
  const cycleMaterialsReleased = areCycleMaterialsReleased(allRounds, materialCycle);
  const cycleAlreadyStarted = hasCycleStarted(allRounds, materialCycle);
  const canSeeCycleMaterials = canAccessCycleMaterials(
    allRounds,
    allAssignments,
    materialCycle,
    materialCycleRoundIds,
    participant?.id,
    participant?.pair_index,
    activeRound,
  );
  const needsMaterialRelease =
    !activeRound &&
    !!nextPendingRound &&
    materialCycleRounds.length > 0 &&
    !cycleMaterialsReleased &&
    !cycleAlreadyStarted;

  // Professor: release materials for ALL rounds in the cycle
  const releaseMaterials = async () => {
    if (materialCycleRoundIds.length > 0) {
      await Promise.all([
        supabase.from("simulation_rounds").update({
          materials_released: true,
        }).in("id", materialCycleRoundIds),
        supabase
          .from("simulation_participants")
          .update({ status: "waiting" })
          .eq("room_id", room.id)
          .eq("participant_role", "student"),
        supabase
          .from("simulation_rooms")
          .update({ current_cycle: materialCycle, current_round: 0, status: "active" })
          .eq("id", room.id),
      ]);
    }
    setMaterialsReady(false);
    toast({ title: t("sim_materials_released") });
  };

  // Professor: start simulation (release round after materials)
  const releaseRound = async () => {
    if (!nextPendingRound) return;
    await Promise.all([
      supabase.from("simulation_rounds").update({
        status: "active",
        started_at: new Date().toISOString(),
        released_by: participant?.student_name || "professor",
      }).eq("id", nextPendingRound.id),
      supabase
        .from("simulation_rooms")
        .update({ current_cycle: nextPendingRound.cycle, current_round: nextPendingRound.round_number, status: "active" })
        .eq("id", room.id),
    ]);
    setAnswers({});
    setFeedback("");
    toast({ title: t("sim_round_released") });
  };

  // Professor: substituir paciente/observador em uma rodada (aluno faltou)
  const swapAssignmentParticipant = async (assignmentId: string, newParticipantId: string) => {
    const target = allAssignments.find((a: any) => a.id === assignmentId);
    const conflict = allAssignments.find(
      (a: any) => a.round_id === target?.round_id && a.participant_id === newParticipantId && a.id !== assignmentId
    );
    // Substituir sem troca apaga a resposta do aluno que sai nesta rodada: avisa antes, se ele já enviou algo.
    if (target?.round_id && target?.participant_id && !conflict) {
      const { count: jaEnviou } = await supabase.from("simulation_responses").select("id", { count: "exact", head: true })
        .eq("round_id", target.round_id).eq("participant_id", target.participant_id);
      if ((jaEnviou || 0) > 0 && !window.confirm("O aluno que está saindo já enviou uma resposta nesta rodada. Substituir APAGA essa resposta (e o registro pontuado, se houver). Continuar?")) return;
    }
    const { error } = await supabase.rpc("swap_simulation_assignment" as any, {
      _assignment_id: assignmentId,
      _new_participant_id: newParticipantId,
      _access_code: room?.access_code ?? null,
    });
    if (error) {
      toast({ title: "Erro ao substituir", description: error.message, variant: "destructive" });
      return;
    }
    // Remove qualquer resposta já enviada pelo participante anterior nessa rodada
    // (assim o substituto poderá enviar a sua própria avaliação/anamnese)
    if (target?.round_id && target?.participant_id && !conflict) {
      await supabase
        .from("simulation_responses")
        .delete()
        .eq("round_id", target.round_id)
        .eq("participant_id", target.participant_id);
    }
    setAllAssignments((prev) => prev.map((a) => {
      if (a.id === assignmentId) return { ...a, participant_id: newParticipantId };
      if (conflict && a.id === conflict.id) return { ...a, participant_id: target?.participant_id };
      return a;
    }));
    // Se o swap foi na rodada ativa e era a atribuição do usuário atual, atualiza estado local
    if (activeRound && target?.round_id === activeRound.id) {
      if (assignment?.id === assignmentId) {
        setAssignment({ ...assignment, participant_id: newParticipantId });
      } else if (participant?.id === newParticipantId) {
        setAssignment({ ...target, participant_id: newParticipantId });
      }
    }
    toast({ title: conflict ? "Papéis trocados entre os alunos." : "Participante substituído." });
  };


  // Professor: liberar materiais de um ciclo específico (respeitando os papéis das rodadas daquele ciclo)
  const releaseMaterialsForCycle = async (cycle: number) => {
    if (!room) return;
    const cycleRounds = allRounds.filter((r: any) => r.cycle === cycle);
    if (cycleRounds.length === 0) return;
    // Always re-apply: ensures all rounds in cycle are flagged released and resets students to "waiting"
    // so the materials view re-opens for them even if they had already received it.
    await Promise.all([
      supabase.from("simulation_rounds").update({ materials_released: true }).in("id", cycleRounds.map((r: any) => r.id)),
      supabase.from("simulation_participants").update({ status: "waiting" }).eq("room_id", room.id).eq("participant_role", "student"),
      supabase.from("simulation_rooms").update({ current_cycle: cycle, current_round: 0, status: "active" }).eq("id", room.id),
    ]);
    setMaterialsReady(false);
    toast({ title: `Materiais do ciclo ${cycle} liberados para os participantes.` });
  };

  // Professor: iniciar uma rodada pendente específica (pular fora da ordem)
  const startSpecificRound = async (round: any) => {
    if (activeRound) {
      toast({ title: "Encerre a rodada ativa antes de iniciar outra.", variant: "destructive" });
      return;
    }
    if (!room) return;
    const cycleRounds = allRounds.filter((r: any) => r.cycle === round.cycle);
    const needRelease = !cycleRounds.some((r: any) => r.materials_released);
    const ops: Promise<any>[] = [];
    if (needRelease) {
      ops.push(
        supabase.from("simulation_rounds").update({ materials_released: true }).in("id", cycleRounds.map((r: any) => r.id)) as any,
        supabase.from("simulation_participants").update({ status: "waiting" }).eq("room_id", room.id).eq("participant_role", "student") as any,
      );
    }
    ops.push(
      supabase.from("simulation_rounds").update({
        status: "active",
        started_at: new Date().toISOString(),
        released_by: participant?.student_name || "professor",
      }).eq("id", round.id) as any,
      supabase.from("simulation_rooms").update({ current_cycle: round.cycle, current_round: round.round_number, status: "active" }).eq("id", room.id) as any,
    );
    await Promise.all(ops);
    setAnswers({});
    setFeedback("");
    toast({ title: `Rodada ${round.round_number} iniciada (fora da ordem).` });
  };

  // Professor: cancelar a rodada ativa e voltá-la para "pendente" (para escolher outra)
  const cancelActiveRound = async () => {
    if (!activeRound || !room) return;
    await Promise.all([
      supabase.from("simulation_rounds").update({
        status: "pending",
        started_at: null,
        finished_at: null,
      }).eq("id", activeRound.id),
      supabase.from("simulation_rooms").update({
        current_round: 0,
        status: "active",
      }).eq("id", room.id),
    ]);
    setAnswers({});
    setFeedback("");
    toast({ title: "Rodada cancelada. Escolha outra para iniciar." });
  };

  const endRound = async () => {
    if (!activeRound) return;
    // Check if professor submitted evaluation
    if (isProfessor && !submitted) {
      toast({ title: t("sim_must_submit_first"), variant: "destructive" });
      return;
    }
    const remainingPendingRounds = allRounds.filter((round: any) => round.id !== activeRound.id && round.status === "pending");
    await Promise.all([
      supabase.from("simulation_rounds").update({
        status: "completed",
        finished_at: new Date().toISOString(),
      }).eq("id", activeRound.id),
      supabase
        .from("simulation_rooms")
        .update({
          current_cycle: activeRound.cycle,
          current_round: activeRound.round_number,
          status: remainingPendingRounds.length === 0 ? "completed" : "active",
        })
        .eq("id", room.id),
    ]);
    toast({ title: t("sim_round_ended") });
  };

  // Professor: reabrir uma rodada encerrada por engano (volta para "active" para que alunos enviem)
  const reopenRound = async (round: any) => {
    if (!room) return;
    if (activeRound && activeRound.id !== round.id) {
      toast({ title: "Encerre a rodada ativa antes de reabrir outra.", variant: "destructive" });
      return;
    }
    await Promise.all([
      supabase.from("simulation_rounds").update({
        status: "active",
        finished_at: null,
      }).eq("id", round.id),
      supabase.from("simulation_rooms").update({
        current_cycle: round.cycle,
        current_round: round.round_number,
        status: "active",
      }).eq("id", room.id),
    ]);
    toast({ title: `Rodada ${round.round_number} reaberta. O aluno já pode enviar o formulário.` });
  };

  // Student: mark materials as studied — persist to DB so professor can see
  const markMaterialsReady = async () => {
    if (!participant) return;
    setMaterialsReady(true);
    setParticipant((previousParticipant: any) => previousParticipant ? { ...previousParticipant, status: "ready" } : previousParticipant);
    try {
      await chamarSim({ action: "pronto", access_code: pin, email });
    } catch (e) {
      console.error("pronto", e);
    }
  };

  const [generatingRounds, setGeneratingRounds] = useState(false);
  const [selectedForPairing, setSelectedForPairing] = useState<string[]>([]);
  const [distributionGenerated, setDistributionGenerated] = useState(false);
  const [localRounds, setLocalRounds] = useState<any[]>([]);
  const [showPairingMode, setShowPairingMode] = useState(false);

  // Solo mode state
  const [soloMode, setSoloMode] = useState(false);
  const [soloProfessionalId, setSoloProfessionalId] = useState("");
  const [soloPatientId, setSoloPatientId] = useState("");
  const [soloObserverId, setSoloObserverId] = useState("");
  const [soloCaseIndex, setSoloCaseIndex] = useState(0);

  // Check if all existing rounds are still pending (never started)
  const allRoundsPending = allRounds.length > 0 && allRounds.every((r: any) => r.status === "pending");
  const hasStartedRounds = allRounds.some((r: any) => r.status === "active" || r.status === "completed");

  // Reset rounds - delete all pending rounds and assignments
  const resetRounds = async () => {
    if (!room) return;
    const roundIds = allRounds.map((r: any) => r.id);
    if (roundIds.length > 0) {
      await supabase.from("simulation_round_assignments").delete().in("round_id", roundIds);
      await supabase.from("simulation_rounds").delete().in("id", roundIds);
    }
    setAllRounds([]);
    setAllAssignments([]);
    setDistributionGenerated(false);
    setLocalRounds([]);
    setShowPairingMode(true);
    toast({ title: "Rodadas resetadas" });
  };

  // Get unpaired and paired students
  const unpairedStudents = allParticipants.filter((p: any) => p.participant_role === "student" && (p.pair_index === -1 || p.pair_position === "X"));
  const pairedStudents = allParticipants.filter((p: any) => p.participant_role === "student" && p.pair_index >= 0 && p.pair_position !== "X");
  const pairsMap: Record<number, any[]> = {};
  pairedStudents.forEach((s: any) => {
    if (!pairsMap[s.pair_index]) pairsMap[s.pair_index] = [];
    pairsMap[s.pair_index].push(s);
  });
  const formedPairs = Object.entries(pairsMap).filter(([_, ps]) => ps.length === 2 || (ps.length === 1 && ps[0].pair_position === "S"));
  const nextPairIdx = Object.keys(pairsMap).length > 0 ? Math.max(...Object.keys(pairsMap).map(Number)) + 1 : 0;

  // Get clinical cases from patient_script form
  const patientScriptForm = forms.find((f: any) => f.form_type === "patient_script");
  const clinicalCases: { id: string; title: string; script: string; roteiro?: unknown }[] = (() => {
    if (!patientScriptForm) return [];
    const content = patientScriptForm.content_json as any;
    if (Array.isArray(content) && content.length > 0 && content[0]?.cases) {
      return content[0].cases;
    }
    if (Array.isArray(content) && content.length > 0 && content[0]?.label) {
      return [{ id: "legacy", title: "Caso 1", script: content[0].label }];
    }
    return [];
  })();

  const toggleStudentForPairing = (id: string) => {
    setSelectedForPairing((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 2) return prev;
      return [...prev, id];
    });
  };

  const formPair = async () => {
    if (selectedForPairing.length !== 2) return;
    const [a, b] = selectedForPairing;
    await supabase.from("simulation_participants").update({ pair_index: nextPairIdx, pair_position: "A" }).eq("id", a);
    await supabase.from("simulation_participants").update({ pair_index: nextPairIdx, pair_position: "B" }).eq("id", b);
    setSelectedForPairing([]);
    const { data } = await supabase.from("simulation_participants").select("*").eq("room_id", room.id);
    setAllParticipants(data || []);
    toast({ title: t("sim_pair_formed") });
  };

  const clearAllPairs = async () => {
    const studentIds = allParticipants.filter((p: any) => p.participant_role === "student").map((p: any) => p.id);
    if (!studentIds.length) return;
    for (const id of studentIds) {
      await supabase.from("simulation_participants").update({ pair_index: -1, pair_position: "X" }).eq("id", id);
    }
    const { data } = await supabase.from("simulation_participants").select("*").eq("room_id", room.id);
    setAllParticipants(data || []);
    setDistributionGenerated(false);
    setLocalRounds([]);
    toast({ title: t("sim_clear_pairs") });
  };

  // Generate distribution preview (local only, not saved yet)
  const generateDistributionPreview = () => {
    if (soloMode) {
      generateSoloDistributionPreview();
      return;
    }
    if (formedPairs.length === 0) {
      toast({ title: t("sim_need_pairs"), variant: "destructive" });
      return;
    }
    const pairsList = formedPairs.map(([_, ps]) => ps);
    const numCases = clinicalCases.length;
    const rounds = generateRounds(pairsList, numCases > 0 ? numCases : undefined);
    setLocalRounds(rounds);
    setDistributionGenerated(true);
  };

  // Generate solo mode distribution preview
  const generateSoloDistributionPreview = () => {
    if (!soloProfessionalId || !soloPatientId || !soloObserverId) {
      toast({ title: "Selecione os 3 participantes", variant: "destructive" });
      return;
    }
    if (new Set([soloProfessionalId, soloPatientId, soloObserverId]).size !== 3) {
      toast({ title: "Cada participante deve ter um papel diferente", variant: "destructive" });
      return;
    }
    const rounds = [{
      roundNumber: 1,
      cycle: 1,
      assignments: [
        { participantId: soloProfessionalId, role: "professional", pairIndex: 0, caseIndex: soloCaseIndex },
        { participantId: soloPatientId, role: "patient", pairIndex: 0, caseIndex: soloCaseIndex },
        { participantId: soloObserverId, role: "observer", pairIndex: 1, caseIndex: soloCaseIndex },
      ],
    }];
    setLocalRounds(rounds);
    setDistributionGenerated(true);
  };

  // Save rounds to DB
  const generateRoundsForRoom = async () => {
    if (!room || localRounds.length === 0) return;
    // Gerar de novo apaga as rodadas existentes. Se alguma já começou ou terminou, isso leva junto as respostas e o registro pontuado.
    const comAndamento = allRounds.filter((r: any) => r.status !== "pending").length;
    if (comAndamento > 0 && !window.confirm(`${comAndamento} rodada(s) já começaram ou terminaram. Gerar de novo APAGA essas rodadas, as respostas dos alunos e os registros já pontuados. Continuar?`)) return;
    setGeneratingRounds(true);
    try {
      // Clear any existing rounds first
      const existingRoundIds = allRounds.map((r: any) => r.id);
      let falhas = 0;
      if (existingRoundIds.length > 0) {
        await supabase.from("simulation_round_assignments").delete().in("round_id", existingRoundIds);
        await supabase.from("simulation_rounds").delete().in("id", existingRoundIds);
      }
      for (const round of localRounds) {
        const { data: roundData, error: roundError } = await supabase
          .from("simulation_rounds")
          .insert({
            room_id: room.id,
            round_number: round.roundNumber,
            cycle: round.cycle,
            status: "pending",
          })
          .select()
          .single();
        if (roundError || !roundData) { falhas++; continue; }

        const assignments = round.assignments.map((a: any) => ({
          round_id: roundData.id,
          participant_id: a.participantId,
          assigned_role: a.role,
          pair_index: a.pairIndex,
          case_index: a.caseIndex ?? null,
        }));
        const { error: assignError } = await supabase.from("simulation_round_assignments").insert(assignments);
        if (assignError) falhas++;
      }

      if (falhas > 0) {
        // Não anuncia sucesso: faltam rodadas ou papéis. Mantém a tela de distribuição para tentar de novo.
        toast({ title: "Nem todas as rodadas foram geradas", description: `${falhas} falha(s) ao gravar. Recarregue a página, confira as rodadas e gere de novo.`, variant: "destructive" });
        return;
      }

      if (room.status === "draft") {
        await supabase.from("simulation_rooms").update({ status: "active" }).eq("id", room.id);
      }

      setShowPairingMode(false);
      setDistributionGenerated(false);
      setLocalRounds([]);
      toast({ title: t("sim_started") || "Rodadas geradas com sucesso!" });
    } catch (err) {
      toast({ title: "Erro", description: "Falha ao gerar rodadas.", variant: "destructive" });
    } finally {
      setGeneratingRounds(false);
    }
  };

  const roleIcons: Record<string, any> = {
    professional: Stethoscope,
    patient: Users,
    observer: Eye,
    professor: GraduationCap,
  };

  const roleLabels: Record<string, string> = {
    professional: t("sim_role_professional"),
    patient: t("sim_role_patient"),
    observer: t("sim_role_observer"),
    professor: t("sim_professor"),
  };

  const roleBadgeColors: Record<string, string> = {
    professional: "bg-info/10 text-info",
    patient: "bg-success/10 text-success",
    observer: "bg-warning/10 text-warning-ink",
  };

  const getParticipantName = (id: string) => allParticipants.find((p: any) => p.id === id)?.student_name || id;

  // Get assignments for a specific round
  const getAssignmentsForRound = (roundId: string) => {
    return allAssignments.filter((a: any) => a.round_id === roundId);
  };

  const renderResponseReadOnly = (response: any) => {
    const anamnesisForm = forms.find((f: any) => f.form_type === "anamnesis");
    if (!anamnesisForm) return <p className="text-sm text-muted-foreground">{t("sim_no_script")}</p>;

    const fields = anamnesisForm.content_json as FormField[];
    const answersData = response.answers_json as Record<string, any>;

    return (
      <div className="space-y-3">
        <FormAnswersView fields={fields} answers={answersData} />
        {answersData._feedback && (
          <div className="space-y-1 border-t pt-2">
            <p className="text-sm font-medium text-foreground">{t("sim_feedback_label")}</p>
            <p className="text-sm text-muted-foreground bg-muted p-2 rounded">{answersData._feedback}</p>
          </div>
        )}
      </div>
    );
  };

  // Render participant list for a round (with ready status for professor)
  const renderRoundParticipants = (roundId: string) => {
    const roundAssignments = getAssignmentsForRound(roundId);
    if (roundAssignments.length === 0) return null;
    const round = allRounds.find((r: any) => r.id === roundId);
    const isCompleted = round?.status === "completed";
    const isActiveR = round?.status === "active";
    const usedIds = new Set(roundAssignments.map((a: any) => a.participant_id));
    const swapCandidates = allParticipants.filter(
      (p: any) => p.participant_role === "student" && !usedIds.has(p.id)
    );

    return (
      <div className="space-y-2">
        <p className="text-sm font-medium text-foreground">{t("sim_participants_in_round")}</p>
        <div className="space-y-1">
          {roundAssignments.map((a: any) => {
            const Icon = roleIcons[a.assigned_role] || Users;
            const participantData = allParticipants.find((p: any) => p.id === a.participant_id);
            const isReady = participantData?.status === "ready";
            const canSwap = isProfessor && !isCompleted && (a.assigned_role === "patient" || a.assigned_role === "observer");
            return (
              <div key={a.id} className="flex items-center gap-2 text-sm flex-nowrap">
                <Icon className="h-4 w-4 text-muted-foreground shrink-0" />
                <span className="font-medium min-w-0 flex-1 truncate" title={getParticipantName(a.participant_id)}>{getParticipantName(a.participant_id)}</span>
                <Badge variant="outline" className={`text-xs shrink-0 whitespace-nowrap ${roleBadgeColors[a.assigned_role] || ""}`}>
                  {roleLabels[a.assigned_role] || a.assigned_role}
                </Badge>
                {isProfessor && cycleMaterialsReleased && !isActive && (
                  isReady ? (
                    <CheckCircle className="h-4 w-4 text-success shrink-0" />
                  ) : (
                    <Clock className="h-4 w-4 text-muted-foreground/50 shrink-0" />
                  )
                )}
                {canSwap && swapCandidates.length > 0 && (
                  <Select onValueChange={(val) => swapAssignmentParticipant(a.id, val)}>
                    <SelectTrigger className="h-7 w-auto shrink-0 text-xs gap-1 border-dashed">
                      <UserCog className="h-3 w-3" />
                      <SelectValue placeholder="Substituir" />
                    </SelectTrigger>
                    <SelectContent>
                      {swapCandidates.map((c: any) => (
                        <SelectItem key={c.id} value={c.id} className="text-xs">
                          {c.student_name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const RoleIcon = assignment ? roleIcons[assignment.assigned_role] || Users : Users;
  const form = getFormForRole();
  const isActive = !!activeRound;
  // A reused role is still an active assignment. This happens when a student is
  // substituted into a later/makeup round and must not make the new form read-only.
  const canFill = isActive && !submitted && assignment?.assigned_role !== "patient";
  const completedRoundsList = allRounds.filter((r: any) => r.status === "completed");
  const allRoundsCompleted = allRounds.length > 0 && allRounds.every((round: any) => round.status === "completed");
  const isPaused = room?.status === "paused";
  const hasCompletedRound = allRounds.some((r: any) => r.status === "completed");
  const hasPendingRound = allRounds.some((r: any) => r.status !== "completed");
  const canPause = isProfessor && !isPaused && hasCompletedRound && hasPendingRound;

  // Check if student participates in active round
  const participatesInActiveRound = isActive && !!assignment;

  // Professor should see pairing UI when no rounds exist or explicitly in pairing mode (after reset)
  const shouldShowPairingUI = isProfessor && !isActive && (allRounds.length === 0 || showPairingMode);

  useEffect(() => {
    if (!joined || isProfessor || isActive || !allRoundsCompleted) {
      setRedirectSeconds(null);
      return;
    }

    setRedirectSeconds(15);
    const redirectTimeout = window.setTimeout(() => {
      navigate("/");
    }, 15000);
    const countdownInterval = window.setInterval(() => {
      setRedirectSeconds((previousSeconds) => {
        if (previousSeconds == null) return 14;
        return previousSeconds > 0 ? previousSeconds - 1 : 0;
      });
    }, 1000);

    return () => {
      window.clearTimeout(redirectTimeout);
      window.clearInterval(countdownInterval);
    };
  }, [allRoundsCompleted, isActive, isProfessor, joined, navigate]);

  // Login screen
  if (!joined) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-background">
        <Card className="w-full max-w-md">
          <CardHeader className="text-center">
            <Stethoscope className="h-10 w-10 mx-auto text-primary mb-2" />
            <CardTitle>{t("sim_join_title")}</CardTitle>
            <CardDescription>{t("sim_join_desc")}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <Label>{t("student_email_label")}</Label>
              <Input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="email@exemplo.com" />
            </div>
            <div>
              <Label>PIN</Label>
              <Input value={pin} onChange={(e) => setPin(e.target.value)} placeholder="abc123" className="font-mono text-center text-lg" />
            </div>
            <Button onClick={joinRoom} className="w-full" disabled={!pin || !email}>
              {t("student_access_btn")}
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  // Paused room state — show informative screen for students (professor still has access to control)
  if (room?.status === "paused" && !isProfessor) {
    return (
      <SimulationPausedView
        roomTitle={room?.title || ""}
        studentName={participant?.student_name || ""}
        participantId={participant?.id || ""}
        rounds={allRounds as any}
        assignments={allAssignments as any}
      />
    );
  }

  const isMaterialStage = isActive && activeRound && !activeRound.started_at && activeRound.materials_released;
  // Actually, we need a different approach: materials_released=true but round status is still "pending" means material stage
  // When professor clicks "start simulation" it becomes "active"
  // Let me rethink: the round has status "pending" → professor releases materials → materials_released=true, status still "pending"
  // → professor starts simulation → status becomes "active", started_at set
  // But we already use "active" status... Let me handle it differently:
  // The material release phase is when the next pending round needs materials AND materials are released but round not started yet

  if (isActive && !isProfessor && !participatesInActiveRound) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4">
        <div className="flex flex-col items-center justify-center text-center gap-4">
          <Clock className="h-12 w-12 text-muted-foreground/50 animate-pulse" />
          <p className="text-lg text-muted-foreground">{t("sim_waiting_professor")}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background p-4 max-w-2xl mx-auto space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-heading text-xl font-medium text-foreground">{room?.title}</h1>
          <p className="text-sm text-muted-foreground">{participant?.student_name}</p>
        </div>
        <div className="flex items-center gap-3">
          {isProfessor && (
            <Badge variant="secondary" className="text-sm py-1 px-3 bg-warning/10 text-warning-ink">
              <GraduationCap className="h-4 w-4 mr-1" />
              {t("sim_professor")}
            </Badge>
          )}
          {assignment && !isProfessor && (
            <Badge className="text-sm py-1 px-3">
              <RoleIcon className="h-4 w-4 mr-1" />
              {roleLabels[assignment.assigned_role]}
            </Badge>
          )}
          {timeLeft !== null && (
            <span className={`font-mono text-xl font-bold ${timeLeft <= 60 ? "text-destructive" : "text-foreground"}`}>
              {formatTime(timeLeft)}
            </span>
          )}
        </div>
      </div>

      {/* Professor Controls - only when rounds are confirmed and not in pairing mode */}
      {isProfessor && !shouldShowPairingUI && allRounds.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="font-heading text-lg font-medium">{t("sim_round")} — {t("sim_professor")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <span>{t("sim_round")}: {activeRound?.round_number || nextPendingRound?.round_number || "—"}</span>
              <span>•</span>
              <span>{t("sim_cycle")}: {activeRound?.cycle || nextPendingRound?.cycle || "—"}</span>
            </div>

            {/* Show participants for current/next round */}
            {(activeRound || nextPendingRound) && renderRoundParticipants((activeRound || nextPendingRound).id)}

            {/* Ready count when materials are released but round not started */}
            {!isActive && cycleMaterialsReleased && (() => {
              // All students (not professors) should have materials
              const students = allParticipants.filter((p: any) => p.participant_role === "student");
              const readyCount = students.filter((p: any) => p.status === "ready").length;
              return (
                <div className="flex items-center gap-2 text-sm">
                  <CheckCircle className={`h-4 w-4 ${readyCount === students.length ? "text-success" : "text-muted-foreground"}`} />
                  <span className="text-muted-foreground">
                    {readyCount}/{students.length} alunos prontos
                  </span>
                </div>
              );
            })()}

            <div className="flex flex-wrap gap-2">
              {/* Material release stage - first round of cycle only */}
              {!isActive && nextPendingRound && needsMaterialRelease && (
                <Button onClick={releaseMaterials} className="flex-1" variant="outline">
                  <BookOpen className="h-4 w-4 mr-1" />{t("sim_release_materials")}
                </Button>
              )}
              {/* Start simulation - after materials released OR not first round of cycle */}
              {!isActive && nextPendingRound && !needsMaterialRelease && (
                <Button onClick={releaseRound} className="flex-1">
                  <Play className="h-4 w-4 mr-1" />{t("sim_start_simulation")} — {t("sim_round")} {nextPendingRound.round_number}
                </Button>
              )}
              {/* Manual re-release for the current cycle (always available to professor when not active) */}
              {!isActive && nextPendingRound && !needsMaterialRelease && (
                <Button
                  onClick={() => releaseMaterialsForCycle(nextPendingRound.cycle)}
                  variant="outline"
                  className="gap-1"
                  title="Reenviar/forçar liberação dos materiais do ciclo atual"
                >
                  <BookOpen className="h-4 w-4" />
                  Liberar materiais novamente
                </Button>
              )}
              {isActive && (
                <Button onClick={endRound} variant="destructive" className="flex-1">
                  <Square className="h-4 w-4 mr-1" />{t("sim_end_round")}
                </Button>
              )}
              {isActive && isProfessor && (
                <Button onClick={cancelActiveRound} variant="outline" className="gap-1">
                  <RefreshCw className="h-4 w-4" />
                  Cancelar e escolher outra
                </Button>
              )}
              {isActive && isProfessor && activeRound && (
                <Button
                  onClick={() => releaseMaterialsForCycle(activeRound.cycle)}
                  variant="outline"
                  className="gap-1"
                  title="Reenviar materiais do ciclo da rodada ativa"
                >
                  <BookOpen className="h-4 w-4" />
                  Liberar materiais
                </Button>
              )}
            </div>

            {/* Outras rodadas pendentes — pular para iniciar fora de ordem */}
            {!isActive && (() => {
              const otherPending = allRounds.filter(
                (r: any) => r.status === "pending" && r.id !== nextPendingRound?.id
              );
              if (otherPending.length === 0) return null;
              return (
                <div className="border-t pt-3 space-y-2">
                  <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                    Pular para outra rodada (aluno chegou atrasado, etc.)
                  </p>
                  <div className="space-y-2">
                    {otherPending.map((r: any) => {
                      const cycleReleased = allRounds.some((x: any) => x.cycle === r.cycle && x.materials_released);
                      return (
                        <div key={r.id} className="flex items-center justify-between gap-2 p-2 rounded-lg border bg-muted/30">
                          <div className="text-sm">
                            <span className="font-medium">Rodada {r.round_number}</span>
                            <span className="text-muted-foreground"> — Ciclo {r.cycle}</span>
                            {cycleReleased && <span className="ml-2 text-xs text-success">(materiais liberados)</span>}
                          </div>
                          <div className="flex gap-1">
                            {!cycleReleased && (
                              <Button size="sm" variant="outline" onClick={() => releaseMaterialsForCycle(r.cycle)} className="gap-1">
                                <BookOpen className="h-3.5 w-3.5" />
                                Liberar materiais
                              </Button>
                            )}
                            <Button size="sm" variant="outline" onClick={() => startSpecificRound(r)} className="gap-1">
                              <SkipForward className="h-3.5 w-3.5" />
                              Iniciar esta
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            {/* Reset button when all rounds are still pending */}
            {allRoundsPending && !isActive && (
              <Button variant="outline" size="sm" onClick={resetRounds} className="w-full">
                <RefreshCw className="h-3.5 w-3.5 mr-1" />Redistribuir
              </Button>
            )}

            {/* Pause / Resume — multi-day execution */}
            {(canPause || isPaused) && (
              <div className="pt-2 border-t">
                {isPaused ? (
                  <Button onClick={resumeSimulation} className="w-full gap-2 bg-success hover:bg-success/90">
                    <PlayCircle className="h-4 w-4" />
                    Retomar simulação
                  </Button>
                ) : (
                  <Button
                    variant="outline"
                    onClick={() => setPauseDialogOpen(true)}
                    className="w-full gap-2 border-warning/40 text-warning-ink hover:bg-warning/10"
                  >
                    <PauseCircle className="h-4 w-4" />
                    Pausar e continuar em outro dia
                  </Button>
                )}
                <p className="text-xs text-muted-foreground mt-2 text-center">
                  As respostas das rodadas concluídas ficam salvas e seguem para SOAP e agregador de notas.
                </p>
              </div>
            )}

            {/* Reposição de anamnese — mesma sala */}
            {isProfessor && hasCompletedRound && (
              <div className="pt-2 border-t">
                <Button
                  variant="outline"
                  onClick={() => setMakeupDialogOpen(true)}
                  className="w-full gap-2 border-info/40 text-info hover:bg-info/10"
                >
                  <UserCog className="h-4 w-4" />
                  Iniciar reposição de anamnese
                </Button>
                <p className="text-xs text-muted-foreground mt-2 text-center">
                  Cria novas rodadas nesta mesma sala para os alunos que faltaram.
                  O SOAP continua puxando os dados desta única sala.
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {isProfessor && room && (
        <MakeupSetupDialog
          open={makeupDialogOpen}
          onOpenChange={setMakeupDialogOpen}
          roomId={room.id}
          allParticipants={allParticipants}
          allRounds={allRounds}
          allResponses={completedResponses}
          numCases={clinicalCases.length}
          onSaved={async () => {
            const [{ data: rounds }, { data: participants }, { data: assignments }] = await Promise.all([
              supabase.from("simulation_rounds").select("*").eq("room_id", room.id).order("round_number"),
              supabase.from("simulation_participants").select("*").eq("room_id", room.id),
              supabase.from("simulation_round_assignments").select("*, simulation_rounds!inner(room_id)").eq("simulation_rounds.room_id", room.id),
            ]);
            setAllRounds(rounds || []);
            setAllParticipants(participants || []);
            setAllAssignments(assignments || []);
          }}
        />
      )}

      {/* Waiting state for students */}
      {!isProfessor && !canSeeCycleMaterials && !participatesInActiveRound && !allRoundsCompleted && (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12">
            <Clock className="h-12 w-12 text-muted-foreground/50 mb-4 animate-pulse" />
            <h3 className="text-lg font-medium">{t("sim_waiting_professor")}</h3>
            <p className="text-sm text-muted-foreground">{t("sim_waiting_desc")}</p>
          </CardContent>
        </Card>
      )}

      {/* Material study phase for students - role based on pair_position + cycle, NOT round assignments */}
      {!isProfessor && canSeeCycleMaterials && !participatesInActiveRound && (
        (() => {
          const cycleAssigns = allAssignments.filter((assignment: any) => materialCycleRoundIds.includes(assignment.round_id));
          const caseIdx = getCycleCaseIndex(
            cycleAssigns,
            materialCycleRoundIds,
            participant?.id,
            participant?.pair_index,
          );
          // Pair position defines study material; observer is only a runtime role.
          // Direct assignment remains a fallback for manual distributions without A/B/S positions.
          const myDirectAssignment = cycleAssigns.find((assignment: any) => assignment.participant_id === participant?.id);
          const myRole = getMaterialStudyRole(
            participant?.pair_position,
            materialCycle,
            myDirectAssignment?.assigned_role,
          );

          // Professionals see anamnesis form
          if (myRole === "professional") {
            const anamnesisForm = forms.find((f: any) => f.form_type === "anamnesis");
            return (
              <Card>
                <CardHeader>
                  <CardTitle className="font-heading text-lg font-medium flex items-center gap-2">
                    <BookOpen className="h-5 w-5" />
                    {t("sim_release_materials")} — {roleLabels.professional}
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  {/* Só os domínios da avaliação do professor, sem notas nem critérios: o aluno sabe o que será observado. */}
                  <div className="rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm" role="note">
                    <p className="font-medium">O que será observado na entrevista</p>
                    <p className="text-muted-foreground">{PROFESSOR_V2.map((d) => d.dominio).join(" · ")}. Também contam o registro escrito depois da entrevista e a ficha de um colega observador. Errar faz parte do treino.</p>
                  </div>
                  {anamnesisForm ? (
                    <div className="border rounded-lg p-4 space-y-2">
                      <p className="text-sm font-semibold">{anamnesisForm.title || t("sim_form_anamnesis")}</p>
                      <FormRenderer
                        fields={(anamnesisForm.content_json as FormField[])}
                        answers={{}}
                        onChange={() => {}}
                        readOnly
                      />
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">{t("sim_no_script")}</p>
                  )}
                  {!materialsReady ? (
                    <Button onClick={markMaterialsReady} className="w-full">
                      <CheckCircle className="h-4 w-4 mr-1" />{t("sim_materials_ready")}
                    </Button>
                  ) : (
                    <div className="flex flex-col items-center py-4">
                      <CheckCircle className="h-8 w-8 text-primary mb-2" />
                      <p className="text-sm text-muted-foreground">{t("sim_waiting_professor")}</p>
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          }

          // Patients see their assigned clinical case
          if (myRole === "patient") {
            const assignedCase = clinicalCases[caseIdx] || clinicalCases[0];
            return (
              <Card>
                <CardHeader>
                  <CardTitle className="font-heading text-lg font-medium flex items-center gap-2">
                    <BookOpen className="h-5 w-5" />
                    {t("sim_release_materials")} — {roleLabels.patient}
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  {assignedCase ? (
                    <div className="border rounded-lg p-4 space-y-2">
                      <p className="text-sm font-semibold">{assignedCase.title}</p>
                      <CaseScriptContent caseItem={assignedCase} showGuide />
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">{t("sim_no_cases")}</p>
                  )}
                  {!materialsReady ? (
                    <Button onClick={markMaterialsReady} className="w-full">
                      <CheckCircle className="h-4 w-4 mr-1" />{t("sim_materials_ready")}
                    </Button>
                  ) : (
                    <div className="flex flex-col items-center py-4">
                      <CheckCircle className="h-8 w-8 text-primary mb-2" />
                      <p className="text-sm text-muted-foreground">{t("sim_waiting_professor")}</p>
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          }

          // Observers see observer eval form during material study
          if (myRole === "observer") {
            const observerForm = forms.find((f: any) => f.form_type === "observer_eval");
            return (
              <Card>
                <CardHeader>
                  <CardTitle className="font-heading text-lg font-medium flex items-center gap-2">
                    <BookOpen className="h-5 w-5" />
                    {t("sim_release_materials")} — {roleLabels.observer}
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  {observerForm ? (
                    <div className="border rounded-lg p-4 space-y-2">
                      {clinicalCases[caseIdx] && <ObserverScriptSummary caseItem={clinicalCases[caseIdx]} />}
                      <p className="text-sm font-semibold">{observerForm.title || "Formulário do Observador"}</p>
                      <FormRenderer
                        fields={(observerForm.content_json as FormField[])}
                        answers={{}}
                        onChange={() => {}}
                        readOnly
                      />
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">Nenhum formulário do observador configurado.</p>
                  )}
                  {!materialsReady ? (
                    <Button onClick={markMaterialsReady} className="w-full">
                      <CheckCircle className="h-4 w-4 mr-1" />{t("sim_materials_ready")}
                    </Button>
                  ) : (
                    <div className="flex flex-col items-center py-4">
                      <CheckCircle className="h-8 w-8 text-primary mb-2" />
                      <p className="text-sm text-muted-foreground">{t("sim_waiting_professor")}</p>
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          }

          return null;
        })()
      )}

      {/* Waiting state (professor, need to form pairs and generate) */}
      {shouldShowPairingUI && !nextPendingRound && (
        <Card>
          <CardHeader>
            <CardTitle className="font-heading text-lg font-medium">{distributionGenerated ? t("sim_distribution_title") : t("sim_form_pairs")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {!distributionGenerated ? (
              <>
                {/* Solo mode toggle */}
                <div className="flex items-center justify-between p-3 border rounded-lg bg-muted/50">
                  <div className="flex items-center gap-2">
                    <UserRound className="h-4 w-4 text-muted-foreground" />
                    <Label htmlFor="solo-mode" className="text-sm font-medium cursor-pointer">Modo Solo (Reposição)</Label>
                  </div>
                  <Switch
                    id="solo-mode"
                    checked={soloMode}
                    onCheckedChange={(checked) => {
                      setSoloMode(checked);
                      setSelectedForPairing([]);
                      setSoloProfessionalId("");
                      setSoloPatientId("");
                      setSoloObserverId("");
                      setSoloCaseIndex(0);
                    }}
                  />
                </div>

                {soloMode ? (
                  /* Solo mode: manual role assignment */
                  <div className="space-y-4">
                    <p className="text-sm text-muted-foreground">
                      Selecione manualmente quem assumirá cada papel na simulação individual.
                    </p>

                    {/* Professional select */}
                    <div className="space-y-1.5">
                      <Label className="flex items-center gap-1.5 text-sm">
                        <Stethoscope className="h-4 w-4" />Profissional (avaliado)
                      </Label>
                      <Select value={soloProfessionalId} onValueChange={setSoloProfessionalId}>
                        <SelectTrigger>
                          <SelectValue placeholder="Selecione o profissional" />
                        </SelectTrigger>
                        <SelectContent>
                          {allParticipants.filter((p: any) => p.participant_role === "student").map((s: any) => (
                            <SelectItem key={s.id} value={s.id} disabled={s.id === soloPatientId || s.id === soloObserverId}>
                              {s.student_name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    {/* Patient select */}
                    <div className="space-y-1.5">
                      <Label className="flex items-center gap-1.5 text-sm">
                        <Users className="h-4 w-4" />Paciente Simulado (receberá roteiro)
                      </Label>
                      <Select value={soloPatientId} onValueChange={setSoloPatientId}>
                        <SelectTrigger>
                          <SelectValue placeholder="Selecione o paciente simulado" />
                        </SelectTrigger>
                        <SelectContent>
                          {allParticipants.filter((p: any) => p.participant_role === "student").map((s: any) => (
                            <SelectItem key={s.id} value={s.id} disabled={s.id === soloProfessionalId || s.id === soloObserverId}>
                              {s.student_name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    {/* Observer select */}
                    <div className="space-y-1.5">
                      <Label className="flex items-center gap-1.5 text-sm">
                        <Eye className="h-4 w-4" />Observador (receberá formulário)
                      </Label>
                      <Select value={soloObserverId} onValueChange={setSoloObserverId}>
                        <SelectTrigger>
                          <SelectValue placeholder="Selecione o observador" />
                        </SelectTrigger>
                        <SelectContent>
                          {allParticipants.filter((p: any) => p.participant_role === "student").map((s: any) => (
                            <SelectItem key={s.id} value={s.id} disabled={s.id === soloProfessionalId || s.id === soloPatientId}>
                              {s.student_name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    {/* Clinical case select (if more than 1) */}
                    {clinicalCases.length > 1 && (
                      <div className="space-y-1.5">
                        <Label className="flex items-center gap-1.5 text-sm">
                          <BookOpen className="h-4 w-4" />Caso Clínico
                        </Label>
                        <Select value={String(soloCaseIndex)} onValueChange={(v) => setSoloCaseIndex(Number(v))}>
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {clinicalCases.map((c, i) => (
                              <SelectItem key={c.id} value={String(i)}>{c.title}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    )}

                    {/* Distribute button */}
                    <div className="border-t pt-4">
                      <Button
                        onClick={generateDistributionPreview}
                        disabled={!soloProfessionalId || !soloPatientId || !soloObserverId}
                        className="w-full"
                      >
                        <Play className="h-4 w-4 mr-1" />
                        Visualizar Distribuição
                      </Button>
                    </div>
                  </div>
                ) : (
                  <>
                    {/* Formed pairs */}
                    {formedPairs.length > 0 && (
                      <div className="space-y-2">
                        {formedPairs.map(([idx, ps]) => (
                          <div key={idx} className="p-3 bg-muted rounded-lg">
                            <p className="text-xs font-medium text-muted-foreground mb-1">{t("sim_pair")} {Number(idx) + 1}</p>
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-medium">{ps[0]?.student_name}</span>
                              <span className="text-xs text-muted-foreground">&</span>
                              <span className="text-sm font-medium">{ps[1]?.student_name}</span>
                            </div>
                          </div>
                        ))}
                        <Button variant="outline" size="sm" onClick={clearAllPairs}>
                          <Trash2 className="h-3.5 w-3.5 mr-1" />{t("sim_clear_pairs")}
                        </Button>
                      </div>
                    )}

                    {/* Unpaired students */}
                    {unpairedStudents.length > 0 && (
                      <div className="space-y-2">
                        <p className="text-sm text-muted-foreground">
                          {t("sim_unpaired_students")} ({unpairedStudents.length}) — {t("sim_select_pair")}
                        </p>
                        <div className="grid grid-cols-2 gap-2">
                          {unpairedStudents.map((s: any) => {
                            const isSelected = selectedForPairing.includes(s.id);
                            return (
                              <button
                                key={s.id}
                                onClick={() => toggleStudentForPairing(s.id)}
                                className={`p-2 rounded-lg border text-left text-sm transition-colors ${
                                  isSelected
                                    ? "border-primary bg-primary/10 ring-2 ring-primary"
                                    : "border-border hover:border-primary/50"
                                }`}
                              >
                                <span className="font-medium">{s.student_name}</span>
                                {s.student_email && <p className="text-xs text-muted-foreground">{s.student_email}</p>}
                              </button>
                            );
                          })}
                        </div>
                        {selectedForPairing.length === 2 && (
                          <Button onClick={formPair} className="w-full" size="sm">
                            <Users className="h-4 w-4 mr-1" />{t("sim_form_pairs")}
                          </Button>
                        )}
                      </div>
                    )}

                    {unpairedStudents.length === 0 && formedPairs.length === 0 && (
                      <p className="text-sm text-muted-foreground">{t("sim_need_students")}</p>
                    )}

                    {/* Distribute button */}
                    <div className="border-t pt-4">
                      <Button onClick={generateDistributionPreview} disabled={formedPairs.length === 0} className="w-full">
                        <Play className="h-4 w-4 mr-1" />
                        {t("sim_distribute")}
                      </Button>
                    </div>
                  </>
                )}
              </>
            ) : (
              <>
                {/* Distribution preview */}
                {soloMode && (
                  <Badge variant="secondary" className="mb-2">
                    <UserRound className="h-3 w-3 mr-1" />Modo Solo
                  </Badge>
                )}
                <p className="text-xs text-muted-foreground">{t("sim_material_rule_hint")}</p>
                <div className="space-y-3">
                  {localRounds.map((round) => (
                    <div key={round.roundNumber} className="p-4 border rounded-lg space-y-2">
                      <p className="text-sm font-semibold">
                        {t("sim_round")} {round.roundNumber} — {t("sim_cycle")} {round.cycle}
                      </p>
                      <div className="flex flex-wrap gap-3">
                        {round.assignments.map((a: any) => {
                          const pName = allParticipants.find((p: any) => p.id === a.participantId)?.student_name || "—";
                          return (
                            <div key={a.participantId} className="flex items-center gap-2">
                              <Badge className={roleBadgeColors[a.role] || ""}>
                                {roleLabels[a.role] || a.role}
                              </Badge>
                              <span className="text-sm font-medium">{pName}</span>
                              {a.role === "patient" && clinicalCases.length > 0 && a.caseIndex != null && (
                                <span className="text-xs text-muted-foreground">
                                  ({clinicalCases[a.caseIndex]?.title || `Caso ${a.caseIndex + 1}`})
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex gap-2 border-t pt-4">
                  <Button variant="outline" onClick={() => { setDistributionGenerated(false); setLocalRounds([]); }} className="flex-1">
                    {t("pricing_back")}
                  </Button>
                  <Button onClick={generateRoundsForRoom} disabled={generatingRounds} className="flex-1">
                    {generatingRounds ? <RefreshCw className="h-4 w-4 mr-1 animate-spin" /> : <CheckCircle className="h-4 w-4 mr-1" />}
                    {t("confirm")}
                  </Button>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      )}

      {/* All rounds completed */}
      {!isActive && isProfessor && !nextPendingRound && allRounds.length > 0 && (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-8">
            <p className="text-muted-foreground">{t("sim_all_rounds_completed")}</p>
          </CardContent>
        </Card>
      )}

      {!isActive && !isProfessor && allRoundsCompleted && (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12 text-center gap-3">
            <CheckCircle className="h-10 w-10 text-primary" />
            <p className="text-lg font-medium">{t("sim_all_rounds_completed")}</p>
            <p className="text-sm text-muted-foreground">
              Você será encaminhado para a página inicial em {redirectSeconds ?? 15}s.
            </p>
          </CardContent>
        </Card>
      )}

      {/* Submitted state */}
      {submitted && !allRoundsCompleted && (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-8">
            <Send className="h-10 w-10 text-primary mb-3" />
            <h3 className="text-lg font-medium">{t("sim_submitted")}</h3>
            <p className="text-sm text-muted-foreground">{t("sim_waiting_next_round")}</p>
          </CardContent>
        </Card>
      )}

      {/* Professor evaluation form during active round */}
      {isActive && !submitted && isProfessor && (
        (() => {
          const profForm = forms.find((f: any) => f.form_type === "professor_eval");
          if (!profForm) return null;
          const fields = profForm.content_json as FormField[];
          return (
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <CardTitle className="font-heading text-lg font-medium flex items-center gap-2">
                    <FileText className="h-5 w-5" />
                    {profForm.title || t("sim_form_professor_eval")}
                  </CardTitle>
                  <DraftStatusBadge status={simDraft.status} lastSavedAt={simDraft.lastSavedAt} />
                </div>
              </CardHeader>

              <CardContent className="space-y-4">
                <FormRenderer
                  fields={fields}
                  answers={answers}
                  onChange={setAnswers}
                  showScores={true}
                  idPrefix="prof-"
                />

                {/* Feedback field */}
                <div className="space-y-2 border-t pt-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Label className="font-medium">{t("sim_feedback_label")}</Label>
                    <Button type="button" size="sm" variant="outline" className="gap-1.5" disabled={feedbackAiLoading} onClick={() => escreverFeedbackComIa(fields)}>
                      <Sparkles className="h-3.5 w-3.5" />{feedbackAiLoading ? "Escrevendo..." : "Escrever feedback com IA"}
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground">A IA escreve a partir dos pontos fortes e das oportunidades de melhoria acima, complementa com os destaques das notas que você marcou e dá exemplos do paciente que o aluno atendeu. Você revisa antes de enviar.</p>
                  <Textarea
                    value={feedback}
                    onChange={(e) => setFeedback(e.target.value)}
                    placeholder={t("sim_feedback_placeholder")}
                    rows={6}
                  />
                  {feedbackAiNotas && feedbackAiNotas.acrescentado.length > 0 && (
                    <div className="rounded-md bg-sunken p-3 text-xs space-y-1">
                      <p className="font-medium">A IA acrescentou a partir das notas (não estava nos seus textos):</p>
                      <ul className="list-disc pl-5">{feedbackAiNotas.acrescentado.map((a, i) => <li key={i}>{a}</li>)}</ul>
                    </div>
                  )}
                  {feedbackAiNotas && feedbackAiNotas.divergencias.length > 0 && (
                    <div className="rounded-md bg-warning/10 p-3 text-xs space-y-1 text-warning-ink">
                      <p className="font-medium">Atenção: notas e anotações não batem</p>
                      <ul className="list-disc pl-5">{feedbackAiNotas.divergencias.map((a, i) => <li key={i}>{a}</li>)}</ul>
                    </div>
                  )}
                </div>

                <Button onClick={async () => {
                  const { computeFormScore } = await import("@/components/forms/types");
                  const score = computeFormScore(fields, answers);
                  const { error } = await supabase.from("simulation_responses").insert({
                    round_id: activeRound.id,
                    participant_id: participant.id,
                    form_id: profForm.id,
                    answers_json: { ...answers, _feedback: feedback },
                    score,
                    submitted_at: new Date().toISOString(),
                  });
                  if (error) {
                    toast({ title: "Erro", description: error.message, variant: "destructive" });
                  } else {
                    setSubmitted(true);
                    await simDraft.clearDraft();
                    toast({ title: t("sim_submitted") });
                  }

                }} className="w-full mt-4">
                  <Send className="h-4 w-4 mr-2" />{t("sim_submit")}
                </Button>
              </CardContent>
            </Card>
          );
        })()
      )}

      {/* Non-professor form display */}
      {isActive && !submitted && !isProfessor && participatesInActiveRound && form && (
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <CardTitle className="font-heading text-lg font-medium flex items-center gap-2">
                <FileText className="h-5 w-5" />
                {form.title || roleLabels[assignment?.assigned_role]}
              </CardTitle>
              {assignment?.assigned_role !== "patient" && (
                <DraftStatusBadge status={simDraft.status} lastSavedAt={simDraft.lastSavedAt} />
              )}
            </div>
          </CardHeader>

          <CardContent className="space-y-4">
            {assignment?.assigned_role === "patient" ? (
              <div className="prose prose-sm max-w-none dark:prose-invert whitespace-pre-wrap">
                {(() => {
                  const caseIdx = assignment?.case_index ?? 0;
                  const assignedCase = clinicalCases[caseIdx];
                  if (assignedCase) {
                    return (
                      <div>
                        <p className="font-semibold mb-2">{assignedCase.title}</p>
                        <div className="whitespace-normal"><CaseScriptContent caseItem={assignedCase} showGuide /></div>
                      </div>
                    );
                  }
                  // Fallback to old format
                  return (form.content_json as any)?.[0]?.label || t("sim_no_script");
                })()}
              </div>
            ) : (
              <>
                {assignment?.assigned_role === "observer" && (() => {
                  // O observador acompanha o paciente da mesma rodada: o caso vem do paciente quando a atribuição dele não traz o caso.
                  const casoDaRodada = allAssignments.find((a: any) => a.round_id === assignment?.round_id && a.assigned_role === "patient" && a.case_index != null)?.case_index ?? assignment?.case_index ?? 0;
                  const observedCase = clinicalCases[casoDaRodada];
                  return observedCase ? <ObserverScriptSummary caseItem={observedCase} /> : null;
                })()}
                <FormRenderer
                  fields={(form.content_json as FormField[])}
                  answers={answers}
                  onChange={setAnswers}
                  readOnly={!canFill}
                  showScores={true}
                />
                <Button type="button" onClick={submitForm} disabled={!canFill} className="w-full mt-4 sticky bottom-2 z-10 shadow-lg" size="lg">
                  <Send className="h-4 w-4 mr-2" />{t("sim_submit")}
                </Button>
              </>
            )}
          </CardContent>
        </Card>
      )}

      {/* Professor: View anamnesis responses after completed rounds */}
      {isProfessor && completedRoundsList.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="font-heading text-lg font-medium flex items-center gap-2">
              <FileText className="h-5 w-5" />
              {t("sim_view_anamnesis")}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <Accordion type="single" collapsible className="w-full">
              {completedRoundsList.map((round) => {
                const anamnesisForm = forms.find((f: any) => f.form_type === "anamnesis");
                const roundResponses = completedResponses.filter(
                  (r: any) => r.round_id === round.id && r.form_id === anamnesisForm?.id
                );
                return (
                  <AccordionItem key={round.id} value={round.id}>
                    <AccordionTrigger className="text-sm">
                      {t("sim_round")} {round.round_number} — {t("sim_cycle")} {round.cycle}
                    </AccordionTrigger>
                    <AccordionContent>
                      <div className="mb-3 flex justify-end">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => reopenRound(round)}
                          className="gap-1"
                          title="Reabrir esta rodada para que quem ainda não enviou possa enviar o formulário (quem já enviou não edita)"
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          Reabrir rodada
                        </Button>
                      </div>
                      {/* Show participants */}
                      <div className="mb-3">
                        {renderRoundParticipants(round.id)}
                      </div>
                      {roundResponses.length === 0 ? (
                        <p className="text-sm text-muted-foreground">Nenhuma resposta de anamnese nesta rodada.</p>
                      ) : (
                        <div className="space-y-4">
                          {roundResponses.map((resp: any) => (
                            <div key={resp.id} className="border rounded-lg p-3 space-y-2">
                              <p className="text-sm font-medium text-primary">
                                <Stethoscope className="h-4 w-4 inline mr-1" />
                                {getParticipantName(resp.participant_id)}
                              </p>
                              {renderResponseReadOnly(resp)}
                            </div>
                          ))}
                        </div>
                      )}
                    </AccordionContent>
                  </AccordionItem>
                );
              })}
            </Accordion>
          </CardContent>
        </Card>
      )}
      <AlertDialog open={pauseDialogOpen} onOpenChange={setPauseDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Pausar e continuar em outro dia?</AlertDialogTitle>
            <AlertDialogDescription>
              {isActive
                ? `Há uma rodada ativa (Rodada ${activeRound?.round_number}). Recomendamos encerrá-la antes de pausar para preservar as notas. Você pode pausar agora e a rodada ativa continuará disponível para retomar.`
                : "Os alunos verão uma tela informando que a sessão continuará em outro dia. As respostas das rodadas concluídas ficam salvas e seguem normalmente para o SOAP e o agregador de notas."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={pauseSimulation}>Pausar simulação</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
