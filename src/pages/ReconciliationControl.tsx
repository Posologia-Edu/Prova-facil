import { useState, useMemo } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsListLine, TabsTriggerLine } from "@/components/ui/tabs";
import PresencaCadeia from "@/components/simulation/PresencaCadeia";
import { RubricaMetodologia } from "@/components/simulation/RubricaMetodologia";
import { RUBRICA_RECON } from "@/lib/rubrica-metodologia/recon";
import { PageHeader } from "@/components/ui/page-header";
import { StatusBadge } from "@/components/ui/status-badge";
import { Badge } from "@/components/ui/badge";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { toast } from "@/hooks/use-toast";
import { ArrowLeft, Users, FileText, BarChart3, Bot, CheckCircle, Loader2, ChevronDown, ChevronRight, Lock } from "lucide-react";
import { SimulationReportGenerator, type PairReport } from "@/components/SimulationReportGenerator";
import { ModuleControlHeader } from "@/components/simulation/ModuleControlHeader";
import { Pill } from "lucide-react";
import { computeFormScore } from "@/components/forms/types";
import { notaFinalReconV2 } from "@/lib/recon-v2-nota";
import ReconV2Painel from "@/components/reconciliation/ReconV2Painel";
import ReconV2Grading from "@/components/reconciliation/ReconV2Grading";
import ReconV2Lote from "@/components/reconciliation/ReconV2Lote";
import ReconV2Panorama from "@/components/reconciliation/ReconV2Panorama";
import EscreverFeedback from "@/components/feedback/EscreverFeedback";

type FormField = {
  id: string;
  label: string;
  type: string;
  options?: string[];
  max_score?: number;
};

export default function ReconciliationControl() {
  const { roomId } = useParams<{ roomId: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [selectedPairIndex, setSelectedPairIndex] = useState<number | null>(null);
  const [adminScore, setAdminScore] = useState("");
  const [adminFeedback, setAdminFeedback] = useState("");
  const [gradingAI, setGradingAI] = useState(false);

  const { data: room } = useQuery({
    queryKey: ["reconciliation-room", roomId],
    queryFn: async () => {
      const { data, error } = await supabase.from("reconciliation_rooms").select("*").eq("id", roomId!).single();
      if (error) throw error;
      return data;
    },
    enabled: !!roomId,
  });

  const { data: participants = [] } = useQuery({
    queryKey: ["reconciliation-participants", roomId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("reconciliation_participants")
        .select("*")
        .eq("room_id", roomId!)
        .order("pair_index", { ascending: true });
      if (error) throw error;
      return data;
    },
    enabled: !!roomId,
    refetchInterval: 5000,
  });

  const { data: allResponses = [] } = useQuery({
    queryKey: ["reconciliation-responses", roomId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("reconciliation_responses")
        .select("*")
        .eq("room_id", roomId!);
      if (error) throw error;
      return data as any[];
    },
    enabled: !!roomId,
    refetchInterval: 5000,
  });

  // Reconciliação v2: a resposta nasce no envio da BPMH. Só aparece como resposta quando a dupla envia a final.
  const isV2 = (room as any)?.schema_version === 2;
  const responses = isV2 ? allResponses.filter((r: any) => r.submitted_at) : allResponses;

  const { data: forms = [] } = useQuery({
    queryKey: ["reconciliation-forms", roomId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("reconciliation_forms")
        .select("*")
        .eq("room_id", roomId!);
      if (error) throw error;
      return data as any[];
    },
    enabled: !!roomId,
  });

  // Revisões cruzadas enviadas (v2): entram na nota final de cada dupla (20%).
  const { data: revisoesV2 = [] } = useQuery({
    queryKey: ["reconciliation-v2-revisoes-nota", roomId],
    queryFn: async () => {
      const { data } = await (supabase as any).from("reconciliation_v2_revisoes").select("reviewed_pair, answers_json").eq("room_id", roomId!).not("submitted_at", "is", null).order("submitted_at", { ascending: true });
      return (data || []) as any[];
    },
    enabled: !!roomId && isV2,
  });

  const { data: clinicalCases = [] } = useQuery({
    queryKey: ["reconciliation-clinical-cases", roomId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("reconciliation_clinical_cases")
        .select("*")
        .eq("room_id", roomId!)
        .order("position", { ascending: true });
      if (error) throw error;
      return data;
    },
    enabled: !!roomId,
  });

  const students = participants.filter(p => p.participant_role === "student");
  const pairs = useMemo(() => {
    const map: Record<number, any[]> = {};
    students.forEach(s => {
      if (s.pair_index >= 0) {
        map[s.pair_index] = map[s.pair_index] || [];
        map[s.pair_index].push(s);
      }
    });
    return map;
  }, [students]);

  const reconciliationForm = forms.find((f: any) => f.form_type === "reconciliation");
  const answerKeyForm = forms.find((f: any) => f.form_type === "answer_key");

  const selectedResponse = responses.find(r => r.pair_index === selectedPairIndex);

  const formFields: FormField[] = reconciliationForm
    ? (Array.isArray(reconciliationForm.content_json) ? reconciliationForm.content_json : [])
    : [];

  // Get answer key for a specific clinical case
  const getAnswerKeyFieldsForCase = (caseId: string | null): FormField[] => {
    if (!answerKeyForm) return [];
    const content = answerKeyForm.content_json;
    // New per-case structure
    if (content && typeof content === "object" && !Array.isArray(content) && (content as any).case_answers) {
      const caseAnswers = (content as any).case_answers;
      if (caseId && caseAnswers[caseId]) return caseAnswers[caseId];
      // Backwards-compat: if only one case exists, use it. Otherwise return empty
      // to avoid silently grading against the wrong mirror when IDs are out of sync.
      const keys = Object.keys(caseAnswers);
      if (keys.length === 1) return caseAnswers[keys[0]];
      return [];
    }
    // Legacy: flat array
    if (Array.isArray(content)) return content as FormField[];
    return [];
  };

  const answerKeyFields: FormField[] = answerKeyForm
    ? getAnswerKeyFieldsForCase(selectedResponse?.clinical_case_id)
    : [];

  // Sync admin fields when selection changes
  const currentAdminScore = selectedResponse?.admin_score;
  const currentAdminFeedback = selectedResponse?.admin_feedback;

  useState(() => {
    if (selectedResponse) {
      setAdminScore(currentAdminScore != null ? String(currentAdminScore) : "");
      setAdminFeedback(currentAdminFeedback || "");
    }
  });

  const handleSelectPair = (pairIdx: number) => {
    setSelectedPairIndex(pairIdx);
    const resp = responses.find(r => r.pair_index === pairIdx);
    setAdminScore(resp?.admin_score != null ? String(resp.admin_score) : "");
    setAdminFeedback(resp?.admin_feedback || "");
  };

  const saveAdminEvaluation = async () => {
    if (!selectedResponse) return;
    const { error } = await supabase.from("reconciliation_responses").update({
      admin_score: adminScore ? Number(adminScore) : null,
      admin_feedback: adminFeedback || null,
    }).eq("id", selectedResponse.id);
    if (error) {
      toast({ title: "Erro", variant: "destructive" });
      return;
    }
    toast({ title: "Avaliação salva!" });
    queryClient.invalidateQueries({ queryKey: ["reconciliation-responses", roomId] });
  };

  const gradeWithAI = async () => {
    if (isV2) return;
    if (!selectedResponse || !answerKeyForm) {
      toast({ title: "Espelho necessário", description: "Cadastre um espelho de respostas primeiro.", variant: "destructive" });
      return;
    }
    setGradingAI(true);
    try {
      // Get the answer key specific to the clinical case this pair was assigned
      const caseSpecificAnswerKey = getAnswerKeyFieldsForCase(selectedResponse.clinical_case_id);
      if (!caseSpecificAnswerKey.length) {
        toast({ title: "Espelho não encontrado", description: "Não há espelho de respostas cadastrado para o caso clínico desta dupla.", variant: "destructive" });
        setGradingAI(false);
        return;
      }
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      if (!accessToken) {
        throw new Error("Sua sessão expirou. Entre novamente para corrigir com IA.");
      }
      const res = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/grade-reconciliation`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify({
            response_id: selectedResponse.id,
            room_id: roomId,
            answers_json: selectedResponse.answers_json,
            answer_key_json: caseSpecificAnswerKey,
            form_fields: reconciliationForm?.content_json || [],
          }),
        }
      );
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || `Erro ${res.status}`);
      }
      const data = await res.json();
      toast({ title: "Correção concluída!", description: "A IA corrigiu a ficha de reconciliação." });
      queryClient.invalidateQueries({ queryKey: ["reconciliation-responses", roomId] });

      // Refresh admin fields with AI result
      if (data?.ai_score != null) setAdminScore(String(data.ai_score));
      // O texto final agora é escrito pelo botão "Escrever feedback" (antes o resumo estruturado da IA era colado aqui)
    } catch (err: any) {
      toast({ title: "Erro na correção", description: err.message, variant: "destructive" });
    } finally {
      setGradingAI(false);
    }
  };

  const renderAnswerValue = (value: any) => {
    if (Array.isArray(value)) return value.join(", ");
    if (typeof value === "object") return JSON.stringify(value);
    return String(value || "—");
  };

  // Paciente reserva (v2): quem faltou ao SOAP faz a Reconciliação com um paciente do sistema escolhido pelo professor.
  const marcarReserva = async (participantId: string, valor: boolean) => {
    const { error } = await (supabase as any).from("reconciliation_participants").update({ paciente_reserva: valor }).eq("id", participantId);
    if (error) { toast({ title: "Não foi possível salvar", description: error.message, variant: "destructive" }); return; }
    queryClient.invalidateQueries({ queryKey: ["reconciliation-participants", roomId] });
  };
  const escolherCasoReserva = async (pairIdx: number, casoId: string) => {
    const { error } = await (supabase as any).from("reconciliation_participants").update({ caso_reserva_id: casoId || null }).eq("room_id", roomId!).eq("pair_index", pairIdx).eq("participant_role", "student");
    if (error) { toast({ title: "Não foi possível salvar", description: error.message, variant: "destructive" }); return; }
    queryClient.invalidateQueries({ queryKey: ["reconciliation-participants", roomId] });
  };

  const pairNames = (pairIdx: number) => {
    const pair = pairs[pairIdx];
    if (!pair) return `Dupla ${pairIdx + 1}`;
    return pair.map(p => p.student_name).join(" & ");
  };

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <ModuleControlHeader
        accent="reconciliacao"
        moduleLabel="Reconciliação"
        moduleIcon={Pill}
        title={`${room?.title || ""}`}
        pin={room?.access_code}
        backTo={`/simulations/reconciliation/editor/${roomId}`}
      />

      {/* Report Generator */}
      {responses.length > 0 && (
        <SimulationReportGenerator
          stageName="Reconciliação"
          stageType="reconciliacao"
          roomTitle={room?.title || ""}
          roomId={roomId}
          roomKind="reconciliation"
          pairs={(() => {
            const seen = new Set<number>();
            return responses.filter(r => {
              if (seen.has(r.pair_index)) return false;
              seen.add(r.pair_index);
              return true;
            }).map(resp => {
              const pair = pairs[resp.pair_index] || [];
              const answerItems = formFields
                .filter(f => f.type !== "header" && f.type !== "section_header")
                .map(f => ({
                  label: f.label,
                  value: String((resp.answers_json as any)?.[f.id] || "—"),
                  score: (f.max_score || 0) > 0 ? `${f.max_score} pts` : undefined,
                }));

              const sections = [
                { title: "Respostas da Reconciliação", items: answerItems },
                ...(resp.admin_score == null ? [{ title: "Nota", items: [{ label: "Situação", value: "Pendente de confirmação pelo professor" }] }] : []),
              ];

              let aiFeedbackText: string | null = null;
              if (resp.ai_feedback_json) {
                if (typeof resp.ai_feedback_json === "string") {
                  aiFeedbackText = resp.ai_feedback_json;
                } else if (typeof resp.ai_feedback_json === "object") {
                  aiFeedbackText = Object.entries(resp.ai_feedback_json as Record<string, any>)
                    .map(([k, v]) => {
                      const field = formFields.find(f => f.id === k);
                      const label = field?.label || k;
                      if (typeof v === "object") return `${label}: Nota ${(v as any).score || 0} — ${(v as any).feedback || ""}`;
                      return `${label}: ${v}`;
                    }).join("\n");
                }
              }

              return {
                pairIndex: resp.pair_index,
                students: pair.map((p: any) => ({ name: p.student_name, email: p.student_email || undefined })),
                // Só a nota que o professor lançou/confirmou (a sugestão da IA não vale como nota oficial). Na v2, 80% rubrica + 20% revisão recebida.
                score: (() => {
                  if (resp.admin_score == null) return 0;
                  if (!isV2) return Number(resp.admin_score);
                  const peerForm = forms.find((f: any) => f.form_type === "peer_evaluation");
                  const campos: any[] = Array.isArray(peerForm?.content_json) ? peerForm.content_json : [];
                  const max = campos.reduce((s, c) => s + (c.type === "section_header" ? 0 : c.max_score || 0), 0);
                  const rev = revisoesV2.find((r: any) => r.reviewed_pair === resp.pair_index);
                  const revNota = rev?.answers_json && max > 0 ? (computeFormScore(campos, rev.answers_json) / max) * 10 : null;
                  return notaFinalReconV2(Number(resp.admin_score), revNota) ?? 0;
                })(),
                maxScore: 10,
                details: [],
                sections,
                aiScore: resp.ai_score != null ? Number(resp.ai_score) : null,
                adminScore: resp.admin_score != null ? Number(resp.admin_score) : null,
                aiFeedback: aiFeedbackText,
                adminFeedback: resp.admin_feedback || null,
              } as PairReport;
            });
          })()}
        />
      )}

      <Tabs defaultValue="participants">
        <TabsListLine>
          <TabsTriggerLine value="participants"><Users className="h-4 w-4" />Participantes</TabsTriggerLine>
          <TabsTriggerLine value="responses"><FileText className="h-4 w-4" />Respostas</TabsTriggerLine>
          <TabsTriggerLine value="grading"><BarChart3 className="h-4 w-4" />Avaliação</TabsTriggerLine>
          {isV2 && <TabsTriggerLine value="panorama"><BarChart3 className="h-4 w-4" />Panorama da turma</TabsTriggerLine>}
          {isV2 && <TabsTriggerLine value="rubrica">Rubrica e metodologia</TabsTriggerLine>}
        </TabsListLine>

        {/* Participants */}
        <TabsContent value="participants" className="mt-6 space-y-4">
          {room?.status === "active" && Object.keys(pairs).length > 0 && responses.length > 0 && (
            <div className="flex justify-end">
              <Button
                variant="default"
                onClick={async () => {
                  const { error } = await supabase
                    .from("reconciliation_rooms")
                    .update({ status: "completed" })
                    .eq("id", roomId!);
                  if (error) {
                    toast({ title: "Erro ao concluir sala", variant: "destructive" });
                    return;
                  }
                  toast({ title: "Sala concluída com sucesso!" });
                  queryClient.invalidateQueries({ queryKey: ["reconciliation-room", roomId] });
                }}
              >
                <Lock className="h-4 w-4 mr-1" />
                Concluir Sala
              </Button>
            </div>
          )}
          {room?.status === "completed" && (
            <Badge variant="secondary" className="text-sm">Sala concluída</Badge>
          )}
          {isV2 && <PresencaCadeia reconRoomId={roomId!} />}
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {Object.entries(pairs).map(([idx, pair]) => {
              const pairIdx = Number(idx);
              const hasResponse = responses.some(r => r.pair_index === pairIdx);
              return (
                <Card key={idx}>
                  <CardHeader className="pb-2">
                    <div className="flex items-center justify-between">
                      <CardTitle className="text-sm">{pair.some((p: any) => p.pair_position === "S") ? "Individual" : `Dupla ${pairIdx + 1}`}</CardTitle>
                      <Badge variant={hasResponse ? "default" : "outline"}>
                        {hasResponse ? "Enviou" : pair.every(p => p.status === "ready") ? "Pronto" : "Aguardando"}
                      </Badge>
                    </div>
                  </CardHeader>
                  <CardContent>
                    {pair.map((p: any) => (
                      <p key={p.id} className="text-sm">{p.student_name}{p.paciente_reserva && <Badge variant="outline" className="ml-2" title="Faltou ao SOAP. A rubrica e a nota são as mesmas.">Reserva</Badge>}</p>
                    ))}
                    {isV2 && !hasResponse && room?.status !== "completed" && (
                      <details className="mt-3 text-xs">
                        <summary className="cursor-pointer text-muted-foreground">Paciente reserva</summary>
                        <div className="mt-2 space-y-2">
                          <p className="text-muted-foreground">Marque quem faltou ao SOAP e escolha o paciente do sistema que a dupla vai atender.</p>
                          {pair.map((p: any) => (
                            <label key={p.id} className="flex items-center gap-2">
                              <input type="checkbox" checked={!!p.paciente_reserva} onChange={(e) => marcarReserva(p.id, e.target.checked)} />
                              {p.student_name} faltou ao SOAP
                            </label>
                          ))}
                          <select
                            aria-label={`Paciente reserva da dupla ${pairIdx + 1}`}
                            value={pair.find((p: any) => p.caso_reserva_id)?.caso_reserva_id || ""}
                            onChange={(e) => escolherCasoReserva(pairIdx, e.target.value)}
                            className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
                          >
                            <option value="">Sem escolha (regra de sempre)</option>
                            {clinicalCases.filter((c: any) => c.caso_json).map((c: any) => <option key={c.id} value={c.id}>{c.title}</option>)}
                          </select>
                        </div>
                      </details>
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </TabsContent>

        {/* Responses - side by side */}
        <TabsContent value="responses" className="mt-6 space-y-4">
          {!responses.length ? (
            <p className="text-sm text-muted-foreground">Nenhuma resposta recebida ainda.</p>
          ) : (
            (() => {
              // Deduplicate: keep only the latest response per pair_index
              const seen = new Map<number, any>();
              for (const resp of responses) {
                const existing = seen.get(resp.pair_index);
                if (!existing || new Date(resp.created_at) > new Date(existing.created_at)) {
                  seen.set(resp.pair_index, resp);
                }
              }
              return Array.from(seen.values());
            })().map(resp => {
              const caseData = clinicalCases.find(c => c.id === resp.clinical_case_id);
              const respAnswerKeyFields = getAnswerKeyFieldsForCase(resp.clinical_case_id);
              return (
                <Card key={resp.id}>
                  <CardHeader>
                    <CardTitle className="font-heading text-lg font-medium">{pairNames(resp.pair_index)}</CardTitle>
                    {caseData && <p className="text-sm text-muted-foreground">Caso: {caseData.title}</p>}
                  </CardHeader>
                  <CardContent>
                    {isV2 ? (
                      <ReconV2Painel response={resp} caso={(caseData as any)?.caso_json || null} fields={formFields as any} />
                    ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                      {/* Student answers */}
                      <div>
                        <h4 className="font-medium text-sm mb-3 flex items-center gap-1"><FileText className="h-4 w-4" />Respostas da Dupla</h4>
                        <div className="space-y-3">
                          {formFields.map(field => (
                            <div key={field.id} className="space-y-1">
                              <p className="text-xs font-medium text-muted-foreground">{field.label} ({field.max_score || 0} pts)</p>
                              <p className="text-sm bg-muted p-2 rounded">{renderAnswerValue(resp.answers_json?.[field.id])}</p>
                            </div>
                          ))}
                        </div>
                      </div>
                      {/* Answer key */}
                      <div>
                        <h4 className="font-medium text-sm mb-3 flex items-center gap-1"><CheckCircle className="h-4 w-4" />Espelho de Respostas{caseData ? ` — ${caseData.title}` : ""}</h4>
                        {respAnswerKeyFields.length > 0 ? (
                          <div className="space-y-2">
                            {respAnswerKeyFields.map(field => (
                              <Collapsible key={field.id}>
                                <CollapsibleTrigger className="w-full text-left">
                                  <div className="flex items-center justify-between p-2 rounded border border-success/30 bg-success/10 hover:bg-success/20 transition-colors">
                                    <p className="text-xs font-medium text-muted-foreground">{field.label} ({field.max_score || 0} pts)</p>
                                    <ChevronDown className="h-4 w-4 text-muted-foreground transition-transform [[data-state=open]>&]:rotate-180" />
                                  </div>
                                </CollapsibleTrigger>
                                <CollapsibleContent>
                                  <div className="p-3 bg-success/5 border border-t-0 border-success/30 rounded-b text-sm whitespace-pre-wrap">
                                    {(field as any).correct_answer || field.options?.join(", ") || "—"}
                                  </div>
                                </CollapsibleContent>
                              </Collapsible>
                            ))}
                          </div>
                        ) : (
                          <p className="text-sm text-muted-foreground">Nenhum espelho cadastrado.</p>
                        )}
                      </div>
                    </div>
                    )}

                    {/* AI Feedback if available */}
                    {resp.ai_feedback_json && (
                      <div className="mt-4 p-3 bg-brand-soft rounded border border-primary/20">
                        <h4 className="text-sm font-medium mb-2 flex items-center gap-1"><Bot className="h-4 w-4" />Feedback da IA</h4>
                        {typeof resp.ai_feedback_json === "object" && !Array.isArray(resp.ai_feedback_json) ? (
                          Object.entries(resp.ai_feedback_json as Record<string, any>).map(([key, val]) => (
                            <div key={key} className="text-sm mb-1">
                              <span className="font-medium">{formFields.find(f => f.id === key)?.label || key}:</span>{" "}
                              {typeof val === "object" ? JSON.stringify(val) : String(val)}
                            </div>
                          ))
                        ) : (
                          <p className="text-sm">{String(resp.ai_feedback_json)}</p>
                        )}
                        {resp.ai_score != null && <p className="text-sm font-medium mt-2">Nota IA: {resp.ai_score}</p>}
                      </div>
                    )}
                  </CardContent>
                </Card>
              );
            })
          )}
        </TabsContent>

        {/* Grading */}
        <TabsContent value="grading" className="mt-6 space-y-4">
          {isV2 && (
            <ReconV2Lote
              roomId={roomId!}
              respostas={Array.from(new Map(responses.map((r: any) => [r.pair_index, r])).values()).map((r: any) => ({ id: r.id, pair_index: r.pair_index }))}
              nomeDe={pairNames}
              onFeito={() => queryClient.invalidateQueries({ queryKey: ["reconciliation-responses", roomId] })}
            />
          )}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            {/* Pair selector */}
            <div className="space-y-2">
              <h3 className="font-medium text-sm">Selecionar Dupla</h3>
              {(() => {
                const seen = new Set<number>();
                return responses.filter(resp => {
                  if (seen.has(resp.pair_index)) return false;
                  seen.add(resp.pair_index);
                  return true;
                }).map(resp => (
                  <button
                    key={resp.id}
                    onClick={() => handleSelectPair(resp.pair_index)}
                    className={`w-full text-left p-3 rounded border transition-colors ${
                      selectedPairIndex === resp.pair_index
                        ? "border-primary bg-primary/10"
                        : "border-border hover:bg-muted"
                    }`}
                  >
                    <p className="text-sm font-medium">{pairNames(resp.pair_index)}</p>
                    <div className="flex gap-2 mt-1">
                      {resp.ai_score != null && <Badge variant="outline" className="text-xs">IA: {resp.ai_score}</Badge>}
                      {resp.admin_score != null && <Badge className="text-xs">Admin: {resp.admin_score}</Badge>}
                    </div>
                  </button>
                ));
              })()}
              {!responses.length && <p className="text-sm text-muted-foreground">Sem respostas</p>}
            </div>

            {/* Evaluation panel */}
            <div className="md:col-span-3">
              {selectedResponse ? (
                <Card>
                  <CardHeader>
                    <div className="flex items-center justify-between">
                      <CardTitle className="font-heading text-lg font-medium">{pairNames(selectedPairIndex!)}</CardTitle>
                      {!isV2 && <Button onClick={gradeWithAI} disabled={gradingAI} variant="outline">
                        {gradingAI ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Bot className="h-4 w-4 mr-1" />}
                        Corrigir com IA
                      </Button>}
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    {isV2 ? (
                      <>
                        <ReconV2Painel response={selectedResponse} caso={(clinicalCases.find((c: any) => c.id === selectedResponse.clinical_case_id) as any)?.caso_json || null} fields={formFields as any} mostrarRespostas={false} />
                        <ReconV2Grading roomId={roomId!} response={selectedResponse} onSaved={() => queryClient.invalidateQueries({ queryKey: ["reconciliation-responses", roomId] })} />
                      </>
                    ) : (
                    <>
                    {/* Show AI feedback per item if available */}
                    {selectedResponse.ai_feedback_json && (
                      <div className="p-3 bg-brand-soft rounded border border-primary/20 space-y-2">
                        <h4 className="text-sm font-medium flex items-center gap-1"><Bot className="h-4 w-4" />Correção da IA</h4>
                        {typeof selectedResponse.ai_feedback_json === "object" && !Array.isArray(selectedResponse.ai_feedback_json) ? (
                          Object.entries(selectedResponse.ai_feedback_json as Record<string, any>).map(([key, val]) => {
                            const field = formFields.find(f => f.id === key);
                            return (
                              <div key={key} className="text-sm border-b border-primary/10 pb-1">
                                <span className="font-medium">{field?.label || key}:</span>{" "}
                                {typeof val === "object" ? `Nota: ${(val as any).score || 0} — ${(val as any).feedback || ""}` : String(val)}
                              </div>
                            );
                          })
                        ) : (
                          <p className="text-sm">{String(selectedResponse.ai_feedback_json)}</p>
                        )}
                        {selectedResponse.ai_score != null && <p className="font-medium">Nota IA: {selectedResponse.ai_score}</p>}
                      </div>
                    )}

                    <div>
                      <Label>Nota Final (Admin)</Label>
                      <Input type="number" value={adminScore} onChange={e => setAdminScore(e.target.value)} placeholder="Nota" />
                    </div>
                    <div>
                      <Label>Feedback do Admin</Label>
                      <EscreverFeedback
                        area="reconciliation"
                        roomId={roomId!}
                        contexto="Reconciliação medicamentosa em dupla"
                        nota={(() => { const n = Number(String(adminScore || selectedResponse.ai_score || "").replace(",", ".")); return adminScore !== "" || selectedResponse.ai_score != null ? (Number.isFinite(n) ? n : null) : null; })()}
                        correcaoTexto={(() => {
                          const j = selectedResponse.ai_feedback_json as any;
                          if (!j) return "";
                          if (typeof j === "string") return j;
                          return Object.entries(j as Record<string, any>).map(([k, v]) => {
                            const field = formFields.find(f => f.id === k);
                            const rotulo = field?.label && !/^item[_ ]?\d+$/i.test(field.label) ? field.label : `Pergunta ${field?.label || k}`;
                            return typeof v === "object" ? `${rotulo}: ${(v as any).feedback || ""} (nota ${(v as any).score ?? 0}${field?.max_score ? ` de ${field.max_score}` : ""})` : `${rotulo}: ${v}`;
                          }).join(String.fromCharCode(10));
                        })()}
                        valorAtual={adminFeedback}
                        onGerado={setAdminFeedback}
                      />
                      <Textarea className="mt-2" value={adminFeedback} onChange={e => setAdminFeedback(e.target.value)} rows={8} placeholder="Feedback para a dupla..." />
                    </div>
                    <Button onClick={saveAdminEvaluation}>Salvar Avaliação</Button>
                    </>
                    )}
                  </CardContent>
                </Card>
              ) : (
                <Card>
                  <CardContent className="py-12 text-center text-muted-foreground">
                    Selecione uma dupla para avaliar
                  </CardContent>
                </Card>
              )}
            </div>
          </div>
        </TabsContent>
        {isV2 && (
          <TabsContent value="panorama" className="mt-6 space-y-4">
            <ReconV2Panorama roomId={roomId!} />
          </TabsContent>
        )}
        {isV2 && (
          <TabsContent value="rubrica" className="mt-6">
            <RubricaMetodologia conteudo={RUBRICA_RECON} />
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
}
