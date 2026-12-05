import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger, TabsListLine, TabsTriggerLine } from "@/components/ui/tabs";
import { BarChart3, CheckCircle2, Clock, RefreshCw, Sparkles, Gavel, GraduationCap, Users, FileText, Scale, Scroll, UserSquare2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { MockTrialEvaluationForm } from "@/components/mock-trial/MockTrialEvaluationForm";
import { consolidateScores } from "@/lib/mock-trial-evaluations";
import { RubricsPanel } from "@/components/mock-trial/RubricsPanel";
import { JURY_TEACHER_EVALUATION_TEMPLATE } from "@/lib/mock-trial-evaluation-templates";
import { AI_ADVOCACY_CRITERIA, AI_JURY_CRITERIA, MT_EVALUATOR_LABELS, MT_EVALUATOR_WEIGHTS } from "@/lib/mock-trial-rubrics";
import { formatGroupLabel } from "@/lib/mock-trial-utils";

interface Props {
  cases: any[];
  groups: any[];
  students?: any[];
  assignments: any[];
  forms: any[];
  responses: any[];
  evaluations: any[];
  sessions: any[];
  evaluationForms: any[];
  onRefresh: () => void;
}

const ROLE_LABEL: Record<string, string> = {
  prosecution: "Acusação",
  defense: "Defesa",
  jury: "Júri Técnico",
};
const ROLE_COLOR: Record<string, string> = {
  prosecution: "bg-destructive/10 text-destructive border-destructive/30",
  defense: "bg-info/10 text-info border-info/30",
  jury: "bg-warning/10 text-warning-ink border-warning/30",
};

export function ResultsPanel(props: Props) {
  const { cases, groups, students = [], assignments, forms, responses, evaluations, sessions, evaluationForms, onRefresh } = props;
  const [selectedCaseId, setSelectedCaseId] = useState<string>(cases[0]?.id || "");
  const [aiRunning, setAiRunning] = useState(false);
  const [juryAiRunning, setJuryAiRunning] = useState(false);

  if (cases.length === 0) {
    return (
      <Card>
        <CardContent className="py-12 text-center">
          <BarChart3 className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
          <h3 className="font-heading text-lg font-medium">Crie processos para acompanhar resultados</h3>
        </CardContent>
      </Card>
    );
  }

  const selectedCase = cases.find(c => c.id === selectedCaseId) || cases[0];
  const session = sessions.find(s => s.case_id === selectedCase.id);
  const caseAssigns = assignments.filter(a => a.case_id === selectedCase.id);
  const caseEvaluations = evaluations.filter(e => e.case_id === selectedCase.id);
  const teacherForm = evaluationForms.find(f => f.evaluator_type === "teacher");

  const consolidatedAll = consolidateScores(caseEvaluations, caseAssigns);
  const consolidated = consolidatedAll.filter(c => c.role !== "jury");
  const juryScore = consolidatedAll.find(c => c.role === "jury");

  const runAi = async () => {
    if (!session?.id) {
      toast.error("Inicie a sessão deste processo no painel do juiz primeiro.");
      return;
    }
    setAiRunning(true);
    try {
      const { data, error } = await supabase.functions.invoke("grade-mock-trial-jury", {
        body: { session_id: session.id },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      toast.success("Avaliação da IA dos jurados concluída!");
      onRefresh();
    } catch (e: any) {
      toast.error(e?.message || "Falha ao gerar avaliação da IA");
    } finally {
      setAiRunning(false);
    }
  };

  // Libera o reenvio de um grupo: apaga o envio dele neste processo (o texto antigo ainda aparece na confirmação)
  const releaseSubmission = async (r: any, groupLabel: string) => {
    const quando = r.created_at ? new Date(r.created_at).toLocaleString() : "";
    if (!window.confirm(`Liberar novo envio para ${groupLabel}?

O envio de ${r.student_name || "aluno"} (${quando}) será APAGADO e o grupo poderá enviar de novo. Se a IA já avaliou, reavalie depois.`)) return;
    const { error } = await supabase.from("mock_trial_responses").delete().eq("id", r.id);
    if (error) { toast.error("Não foi possível liberar: " + error.message); return; }
    toast.success("Envio apagado: o grupo pode enviar de novo.");
    onRefresh();
  };

  const sendPeerInvites = async (onlyMissing = false) => {
    try {
      const { data, error } = await supabase.functions.invoke("send-mt-peer-eval-invites", { body: { case_id: selectedCase.id, only_missing: onlyMissing } });
      if (error) throw error;
      if (data?.reason === "already_sent") toast.info("Os convites deste processo já foram enviados e ainda estão válidos.");
      else if (data?.reason === "no_assignments") toast.error("Distribua os grupos neste processo antes.");
      else toast.success(`Convites enviados: ${data?.sent ?? 0}${data?.errors?.length ? ` (${data.errors.length} falhas)` : ""}.`);
    } catch (e: any) {
      toast.error(e?.message || "Falha ao enviar os convites");
    }
  };

  const runJuryAi = async () => {
    if (!session?.id) {
      toast.error("Inicie a sessão deste processo no painel do juiz primeiro.");
      return;
    }
    setJuryAiRunning(true);
    try {
      const { data, error } = await supabase.functions.invoke("grade-mock-trial-jury-panel", {
        body: { session_id: session.id },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      toast.success("Júri Técnico avaliado pela IA!");
      onRefresh();
    } catch (e: any) {
      toast.error(e?.message || "Falha ao avaliar júri técnico");
    } finally {
      setJuryAiRunning(false);
    }
  };

  const juryAssign = caseAssigns.find(a => a.role === "jury");
  const juryGroup = juryAssign ? groups.find(g => g.id === juryAssign.group_id) : null;
  const juryMembers = juryGroup ? students.filter(s => s.group_id === juryGroup.id) : [];
  const juryEval = caseEvaluations.find(e => e.evaluator_type === "ai_jury_panel" && e.evaluated_role === "jury");

  const roleStyles: Record<string, { wrap: string; chip: string; icon: any; label: string }> = {
    prosecution: { wrap: "border-l-[6px] border-l-destructive", chip: "bg-destructive text-white", icon: Scale, label: "Acusação" },
    defense:     { wrap: "border-l-[6px] border-l-primary", chip: "bg-primary text-primary-foreground", icon: Scale, label: "Defesa" },
    jury:        { wrap: "border-l-[6px] border-l-warning", chip: "bg-warning text-warning-foreground", icon: Gavel, label: "Júri Técnico" },
  };

  return (
    <div className="space-y-4">
      {/* Seletor de processo — visual de "autos do processo" */}
      {cases.length > 0 && (
        <Card className="border-foreground/10 bg-gradient-to-b from-muted/40 to-background">
          <CardContent className="py-4">
            <div className="flex items-center gap-2 mb-3 text-xs uppercase tracking-[0.18em] text-muted-foreground">
              <Scroll className="h-3.5 w-3.5" />
              <span>Autos do Processo</span>
              <span className="h-px flex-1 bg-foreground/10" />
              <span className="font-mono text-foreground/70">{cases.length} processo(s)</span>
            </div>
            <div className="flex gap-2 overflow-x-auto pb-1 pt-3 -mx-1 px-1">
              {cases.map((c, idx) => {
                const active = selectedCaseId === c.id;
                const num = c.case_number || String(idx + 1).padStart(3, "0");
                return (
                  <button
                    key={c.id}
                    onClick={() => setSelectedCaseId(c.id)}
                    className={[
                      "group relative shrink-0 min-w-[240px] max-w-[320px] text-left rounded-md border transition-all",
                      "px-3 py-2.5 flex items-start gap-3",
                      active
                        ? "border-primary bg-primary text-primary-foreground shadow-md shadow-primary/20"
                        : "border-foreground/15 bg-card hover:border-primary/50 hover:bg-muted/40"
                    ].join(" ")}
                  >
                    {active && (
                      <span className="absolute -top-2 right-2 z-10 inline-flex items-center gap-1 rounded-full bg-warning text-warning-foreground text-[9px] px-2 py-0.5 font-bold uppercase tracking-wider shadow ring-2 ring-background whitespace-nowrap">
                        Em pauta
                      </span>
                    )}
                    <div className={[
                      "flex flex-col items-center justify-center rounded-sm px-2 py-1 font-mono text-[10px] leading-tight border",
                      active ? "border-primary-foreground/40 bg-primary-foreground/10" : "border-foreground/15 bg-muted/50"
                    ].join(" ")}>
                      <span className="opacity-70">Nº</span>
                      <span className="font-bold text-xs tracking-tight">{num}</span>
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className={[
                        "text-[9px] uppercase tracking-[0.15em] font-semibold mb-0.5",
                        active ? "text-primary-foreground/80" : "text-muted-foreground"
                      ].join(" ")}>
                        Processo
                      </div>
                      <div className={[
                        "text-sm font-semibold leading-snug line-clamp-2",
                        active ? "text-primary-foreground" : "text-foreground"
                      ].join(" ")}>
                        {c.title}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}

      <Tabs defaultValue="summary" className="space-y-4">
        <TabsListLine className="flex-wrap">
          <TabsTriggerLine value="summary">Notas Consolidadas</TabsTriggerLine>
          <TabsTriggerLine value="submissions">Envios dos Grupos</TabsTriggerLine>
          <TabsTriggerLine value="ai">Avaliação dos Jurados (IA)</TabsTriggerLine>
          <TabsTriggerLine value="jury-panel">Avaliar Júri Técnico</TabsTriggerLine>
          <TabsTriggerLine value="teacher">Avaliação do Professor</TabsTriggerLine>
          <TabsTriggerLine value="rubrics">Rubricas</TabsTriggerLine>
        </TabsListLine>


        {/* === Notas consolidadas === */}
        <TabsContent value="summary" className="space-y-3">
          {consolidated.length === 0 && !juryGroup ? (
            <Card><CardContent className="py-8 text-center text-sm text-muted-foreground">Sem grupos distribuídos.</CardContent></Card>
          ) : (
            <>
              {consolidated.map(c => {
                const group = groups.find(g => g.id === c.groupId);
                const members = group ? students.filter(s => s.group_id === group.id) : [];
                const style = roleStyles[c.role];
                return (
                  <Card key={c.groupId} className={style?.wrap}>
                    <CardHeader className="pb-3">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider ${style?.chip}`}>
                          <Scale className="h-3 w-3" />
                          {style?.label || ROLE_LABEL[c.role]}
                        </span>
                        <CardTitle className="font-heading text-lg font-medium">{formatGroupLabel(group)}</CardTitle>
                      </div>
                      {members.length > 0 ? (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {members.map(m => (
                            <span key={m.id} className="inline-flex items-center gap-1 rounded-md border border-foreground/15 bg-muted/40 px-2 py-0.5 text-xs">
                              <UserSquare2 className="h-3 w-3 text-muted-foreground" />
                              {m.student_name}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <p className="mt-1 text-xs text-muted-foreground italic">Sem integrantes cadastrados neste grupo.</p>
                      )}
                    </CardHeader>
                    <CardContent>
                      <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-sm">
                        <ScoreBox icon={<Gavel className="h-4 w-4" />} label="Juiz" value={c.judge} />
                        <ScoreBox icon={<GraduationCap className="h-4 w-4" />} label="Professor" value={c.teacher} />
                        <ScoreBox icon={<Sparkles className="h-4 w-4" />} label="IA" value={c.ai} hint="Lê processo e envios" />
                        <div className="rounded-lg border-2 border-primary p-3 bg-primary/5">
                          <div className="text-xs text-muted-foreground">Nota Final do Grupo</div>
                          <div className="text-3xl font-bold text-primary">
                            {c.finalGroup != null ? c.finalGroup.toFixed(1) : "—"}
                          </div>
                          <div className="text-[10px] text-muted-foreground">
                            Juiz {MT_EVALUATOR_WEIGHTS.advocacy.judge}% · Professor {MT_EVALUATOR_WEIGHTS.advocacy.teacher}% · IA {MT_EVALUATOR_WEIGHTS.advocacy.ai}%
                          </div>
                          <div className={`text-[10px] mt-0.5 ${c.used < c.total ? "text-destructive font-medium" : "text-muted-foreground"}`}>
                            {c.used} de {c.total} avaliações{c.missing.length ? ` (falta: ${c.missing.map(m => MT_EVALUATOR_LABELS[m]).join(", ")})` : ""}
                          </div>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}

              {juryGroup && (
                <Card className={roleStyles.jury.wrap}>
                  <CardHeader className="pb-3">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider ${roleStyles.jury.chip}`}>
                        <Gavel className="h-3 w-3" />
                        Júri Técnico
                      </span>
                      <CardTitle className="font-heading text-lg font-medium">{formatGroupLabel(juryGroup)}</CardTitle>
                    </div>
                    {juryMembers.length > 0 ? (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {juryMembers.map(m => (
                          <span key={m.id} className="inline-flex items-center gap-1 rounded-md border border-foreground/15 bg-muted/40 px-2 py-0.5 text-xs">
                            <UserSquare2 className="h-3 w-3 text-muted-foreground" />
                            {m.student_name}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className="mt-1 text-xs text-muted-foreground italic">Sem integrantes cadastrados neste grupo.</p>
                    )}
                  </CardHeader>
                  <CardContent>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-sm">
                      <ScoreBox icon={<GraduationCap className="h-4 w-4" />} label="Professor" value={juryScore?.teacher} />
                      <ScoreBox icon={<Sparkles className="h-4 w-4" />} label="IA" value={juryScore?.ai} hint="Lê processo e envios" />
                      <div className="rounded-lg border-2 border-warning p-3 bg-warning/5">
                        <div className="text-xs text-muted-foreground">Nota Final do Júri Técnico</div>
                        <div className="text-3xl font-bold text-warning-ink">
                          {juryScore?.finalGroup != null ? juryScore.finalGroup.toFixed(1) : "—"}
                        </div>
                        <div className="text-[10px] text-muted-foreground">
                          Professor {MT_EVALUATOR_WEIGHTS.jury.teacher}% · IA {MT_EVALUATOR_WEIGHTS.jury.ai}%
                        </div>
                        <div className={`text-[10px] mt-0.5 ${juryScore && juryScore.used < juryScore.total ? "text-destructive font-medium" : "text-muted-foreground"}`}>
                          {juryScore?.used ?? 0} de {juryScore?.total ?? 2} avaliações{juryScore?.missing.length ? ` (falta: ${juryScore.missing.map(m => MT_EVALUATOR_LABELS[m]).join(", ")})` : ""}
                        </div>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              )}
            </>
          )}
        </TabsContent>


        {/* === Envios dos grupos (formato premium) === */}
        <TabsContent value="submissions" className="space-y-3">
          <div className="flex justify-end">
            <Button size="sm" variant="outline" onClick={() => sendPeerInvites(false)}>Enviar convites de avaliação entre colegas</Button>
            <Button size="sm" variant="outline" className="ml-2" onClick={() => sendPeerInvites(true)}>Reenviar para quem falta</Button>
          </div>
          {caseAssigns.length === 0 ? (
            <Card><CardContent className="py-8 text-center text-sm text-muted-foreground">Nenhum grupo distribuído neste processo.</CardContent></Card>
          ) : (
            caseAssigns.map(a => {
              const group = groups.find(g => g.id === a.group_id);
              if (!group) return null;
              const formForRole = forms.find((f: any) => f.target_role === a.role);
              const formFields: any[] = (formForRole?.fields_json || []) as any[];
              const groupResponses = responses.filter((r: any) =>
                r.session_id === session?.id &&
                r.group_id === group.id &&
                (formForRole ? r.form_id === formForRole.id : true)
              );
              const judgeEval = caseEvaluations.find(
                (e: any) => e.group_id === group.id && e.evaluator_type === "judge"
              );
              return (
                <Card key={a.id} className={`border ${ROLE_COLOR[a.role] || ""}`}>
                  <CardHeader className="pb-2">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <Badge variant="outline">{ROLE_LABEL[a.role]}</Badge>
                        <CardTitle className="font-heading text-lg font-medium">
                          {formatGroupLabel(group)}
                        </CardTitle>
                        <span className="text-xs text-muted-foreground inline-flex items-center gap-1">
                          <FileText className="h-3 w-3" />
                          {selectedCase.title}
                          {selectedCase.case_number ? ` · nº ${selectedCase.case_number}` : ""}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        {judgeEval && (
                          <Badge className="bg-warning text-white border-warning">
                            <Gavel className="h-3 w-3 mr-1" />
                            Juiz: {Number(judgeEval.score).toFixed(1)}/10
                          </Badge>
                        )}
                        {groupResponses.length > 0 ? (
                          <Badge className="bg-success text-white border-success">
                            <CheckCircle2 className="h-3 w-3 mr-1" />
                            {groupResponses.length} envio(s)
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="border-dashed">
                            <Clock className="h-3 w-3 mr-1" />Aguardando
                          </Badge>
                        )}
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent>
                    {judgeEval?.feedback && (
                      <div className="mb-3 rounded-md border border-warning bg-warning/10 p-3">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-warning-ink uppercase tracking-wider mb-1">
                          <Gavel className="h-3 w-3" /> Observação do Juiz
                        </div>
                        <p className="text-sm text-foreground/90 whitespace-pre-wrap">{judgeEval.feedback}</p>
                      </div>
                    )}
                    {groupResponses.length === 0 ? (
                      <p className="text-xs text-muted-foreground italic">Nenhum envio até o momento.</p>
                    ) : (
                      <div className="space-y-3">
                        {groupResponses.map((r: any) => (
                          <details key={r.id} open className="rounded-lg border bg-background overflow-hidden">
                            <summary className="cursor-pointer text-sm font-medium flex items-center justify-between bg-muted/40 px-3 py-2 hover:bg-muted/60 transition">
                              <span className="flex items-center gap-2">
                                <Users className="h-3.5 w-3.5 text-primary" />
                                <span>{r.student_name || "Anônimo"}</span>
                                {r.student_email && (
                                  <span className="text-xs text-muted-foreground font-normal">({r.student_email})</span>
                                )}
                              </span>
                              <span className="flex items-center gap-2">
                                <span className="text-xs text-muted-foreground">{new Date(r.created_at).toLocaleString()}</span>
                                <Button
                                  type="button" size="sm" variant="outline" className="h-7 text-xs"
                                  onClick={(e) => { e.preventDefault(); e.stopPropagation(); releaseSubmission(r, formatGroupLabel(group)); }}
                                >
                                  Liberar novo envio
                                </Button>
                              </span>
                            </summary>
                            <PremiumAnswers fields={formFields} answers={r.response_json || {}} />
                          </details>
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>
              );
            })
          )}
        </TabsContent>

        {/* === IA dos jurados === */}
        <TabsContent value="ai" className="space-y-3">
          <Card>
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div>
                  <CardTitle className="font-heading text-lg font-medium flex items-center gap-2">
                    <Sparkles className="h-4 w-4" />
                    Avaliação dos Jurados pela IA
                  </CardTitle>
                  <p className="text-xs text-muted-foreground mt-1">
                    A IA lê o processo inteiro, o gabarito do professor, as anotações do juiz e os envios dos grupos, e dá nota por critério (veja a aba "Rubricas").
                  </p>
                </div>
                <Button onClick={runAi} disabled={aiRunning} size="sm">
                  <RefreshCw className={`h-4 w-4 mr-1 ${aiRunning ? "animate-spin" : ""}`} />
                  {aiRunning ? "Processando..." : "Gerar / Recalcular"}
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {caseEvaluations.filter(e => e.evaluator_type === "ai_jury").length === 0 ? (
                <p className="text-sm text-muted-foreground italic">
                  Ainda não foi gerada avaliação da IA. Aguarde os jurados enviarem o formulário e clique em "Gerar".
                </p>
              ) : (
                caseEvaluations.filter(e => e.evaluator_type === "ai_jury").map(e => {
                  const group = groups.find(g => g.id === e.group_id);
                  return (
                    <div key={e.id} className="border rounded-lg p-3 space-y-2">
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <div className="flex items-center gap-2">
                          <Badge variant={e.evaluated_role === "prosecution" ? "destructive" : "default"}>
                            {ROLE_LABEL[e.evaluated_role]}
                          </Badge>
                          <span className="font-medium text-sm">
                            {formatGroupLabel(group)}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          {e.edited_by_teacher && <Badge variant="outline" className="text-xs">Revisada</Badge>}
                          <Badge className="text-base px-3 py-1">{Number(e.score).toFixed(1)}/10</Badge>
                        </div>
                      </div>
                      <AiCriteriaBreakdown evaluation={e} />
                      <EditableAiEvaluation
                        evaluationId={e.id}
                        currentScore={Number(e.score)}
                        currentFeedback={e.feedback || ""}
                        onSaved={onRefresh}
                      />
                    </div>
                  );
                })
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* === Avaliar Júri Técnico (IA) === */}
        <TabsContent value="jury-panel" className="space-y-3">
          <Card>
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div>
                  <CardTitle className="font-heading text-lg font-medium flex items-center gap-2">
                    <Gavel className="h-4 w-4 text-warning-ink" />
                    Avaliação do Júri Técnico pela IA
                  </CardTitle>
                  <p className="text-xs text-muted-foreground mt-1">
                    A IA lê o processo inteiro, o gabarito, as anotações do juiz e os envios, e avalia o júri técnico em três critérios: <strong>qualidade das perguntas</strong>, <strong>ponderação equilibrada</strong> de provas e argumentos e <strong>fundamentação do veredito</strong>. A nota final do júri combina esta com a do professor (aba "Avaliação do Professor"). Detalhes na aba "Rubricas".
                  </p>
                </div>
                <Button onClick={runJuryAi} disabled={juryAiRunning || !juryAssign} size="sm">
                  <RefreshCw className={`h-4 w-4 mr-1 ${juryAiRunning ? "animate-spin" : ""}`} />
                  {juryAiRunning ? "Avaliando..." : "Avaliar Júri Técnico"}
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {!juryAssign ? (
                <p className="text-sm text-muted-foreground italic">Este processo não tem grupo de júri técnico distribuído.</p>
              ) : !juryEval ? (
                <p className="text-sm text-muted-foreground italic">Ainda não há avaliação. Aguarde os jurados, a acusação e a defesa enviarem os formulários, depois clique em "Avaliar Júri Técnico".</p>
              ) : (
                <div className="border rounded-lg p-3 space-y-3">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div className="flex items-center gap-2">
                      <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider ${roleStyles.jury.chip}`}>
                        <Gavel className="h-3 w-3" /> Júri Técnico
                      </span>
                      <span className="font-medium text-sm">{formatGroupLabel(juryGroup)}</span>
                    </div>
                    <Badge className="text-base px-3 py-1 bg-warning text-warning-foreground border-warning">
                      {Number(juryEval.score).toFixed(1)}/10
                    </Badge>
                  </div>
                  {juryMembers.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {juryMembers.map(m => (
                        <span key={m.id} className="inline-flex items-center gap-1 rounded-md border border-foreground/15 bg-muted/40 px-2 py-0.5 text-xs">
                          <UserSquare2 className="h-3 w-3 text-muted-foreground" />
                          {m.student_name}
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-sm">
                    {AI_JURY_CRITERIA.map(c => (
                      <ScoreBox key={c.id} icon={<Scale className="h-4 w-4" />} label={c.label} value={juryEval.criteria_json?.[c.id]} hint={`peso ${c.weight}%`} />
                    ))}
                  </div>
                  {juryEval.feedback && (
                    <div className="rounded-md border bg-muted/30 p-3">
                      <div className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1 flex items-center gap-1">
                        <Sparkles className="h-3 w-3" /> Feedback da IA
                      </div>
                      <p className="text-sm whitespace-pre-wrap text-foreground/90">{juryEval.feedback}</p>
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>


        <TabsContent value="teacher" className="space-y-3">
          {!session ? (
            <Card><CardContent className="py-8 text-center text-sm text-muted-foreground">Inicie a sessão no painel do juiz para liberar a avaliação.</CardContent></Card>
          ) : !teacherForm ? (
            <Card><CardContent className="py-8 text-center text-sm text-muted-foreground">Carregando formulário...</CardContent></Card>
          ) : (
            caseAssigns
              .filter(a => a.role === "prosecution" || a.role === "defense" || a.role === "jury")
              .map(a => {
                const group = groups.find(g => g.id === a.group_id);
                if (!group) return null;
                const existing = caseEvaluations.find(
                  e => e.group_id === a.group_id && e.evaluator_type === "teacher"
                );
                return (
                  <MockTrialEvaluationForm
                    key={a.id}
                    sessionId={session.id}
                    caseId={selectedCase.id}
                    groupId={a.group_id}
                    groupLabel={formatGroupLabel(group)}
                    evaluatedRole={a.role}
                    evaluatorType="teacher"
                    fields={a.role === "jury" ? JURY_TEACHER_EVALUATION_TEMPLATE.fields : teacherForm.fields_json}
                    existing={existing}
                    onSaved={onRefresh}
                  />
                );
              })
          )}
        </TabsContent>

        <TabsContent value="rubrics" className="space-y-3">
          <RubricsPanel />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function ScoreBox({ icon, label, value, hint }: { icon: React.ReactNode; label: string; value?: number; hint?: string }) {
  return (
    <div className="rounded-lg border p-3">
      <div className="text-xs text-muted-foreground flex items-center gap-1">{icon}{label}</div>
      <div className="text-2xl font-bold">{value != null ? value.toFixed(1) : "—"}</div>
      {hint && <div className="text-[10px] text-muted-foreground">{hint}</div>}
    </div>
  );
}

/** Notas por critério da IA (Acusação/Defesa), com o provedor e o modelo que responderam. */
function AiCriteriaBreakdown({ evaluation }: { evaluation: any }) {
  const crit = evaluation.criteria_json || {};
  const known = AI_ADVOCACY_CRITERIA.filter(c => crit[c.id] != null);
  const prev = evaluation.previous_json;
  return (
    <div className="space-y-2">
      {known.length > 0 ? (
        <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
          {known.map(c => (
            <ScoreBox key={c.id} icon={<Sparkles className="h-3 w-3" />} label={c.label} value={Number(crit[c.id])} hint={`peso ${c.weight}%`} />
          ))}
        </div>
      ) : (
        <p className="text-[11px] text-muted-foreground italic">Avaliação feita com a rubrica antiga (versão 1). Recalcule para ver os critérios novos.</p>
      )}
      <div className="text-[10px] text-muted-foreground">
        {evaluation.ai_provider
          ? `Respondeu: ${evaluation.ai_provider === "anthropic" ? "Claude" : "Gemini"}${evaluation.ai_model ? ` (${evaluation.ai_model})` : ""}`
          : "Provedor não registrado"}
        {prev?.score != null && ` · avaliação anterior: ${Number(prev.score).toFixed(1)}`}
      </div>
    </div>
  );
}

function EditableAiEvaluation({
  evaluationId,
  currentScore,
  currentFeedback,
  onSaved,
}: {
  evaluationId: string;
  currentScore: number;
  currentFeedback: string;
  onSaved: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [score, setScore] = useState(currentScore);
  const [feedback, setFeedback] = useState(currentFeedback);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    const { error } = await supabase
      .from("mock_trial_evaluations")
      .update({ score, feedback, edited_by_teacher: true })
      .eq("id", evaluationId);
    setSaving(false);
    if (error) { toast.error("Erro ao salvar"); return; }
    toast.success("Avaliação da IA atualizada");
    setEditing(false);
    onSaved();
  };

  if (!editing) {
    return (
      <div className="space-y-2">
        {currentFeedback && (
          <div className="rounded-md border bg-muted/30 p-3">
            <div className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1 flex items-center gap-1">
              <Sparkles className="h-3 w-3" /> Feedback da IA
            </div>
            <p className="text-sm whitespace-pre-wrap text-foreground/90">{currentFeedback}</p>
          </div>
        )}
        <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
          Revisar nota e feedback
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-2 rounded-md border border-primary/40 bg-primary/5 p-3">
      <div className="flex items-center gap-2 flex-wrap">
        <label className="text-xs font-medium text-muted-foreground">Nota (0–10):</label>
        <input
          type="number"
          min={0}
          max={10}
          step={0.1}
          value={score}
          onChange={e => setScore(Number(e.target.value))}
          className="w-24 rounded border px-2 py-1 text-sm bg-background"
        />
      </div>
      <div>
        <label className="text-xs font-medium text-muted-foreground block mb-1">Feedback:</label>
        <textarea
          value={feedback}
          onChange={e => setFeedback(e.target.value)}
          rows={5}
          className="w-full rounded border px-2 py-1.5 text-sm bg-background resize-y"
          placeholder="Edite o feedback da IA para refletir sua revisão..."
        />
      </div>
      <div className="flex gap-2">
        <Button size="sm" onClick={save} disabled={saving}>
          {saving ? "Salvando..." : "Salvar revisão"}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => { setEditing(false); setScore(currentScore); setFeedback(currentFeedback); }}
        >
          Cancelar
        </Button>
      </div>
    </div>
  );
}

/**
 * Renders student form answers in a premium, readable format
 * (instead of raw JSON), pairing each answer with its field label.
 */
function PremiumAnswers({ fields, answers }: { fields: any[]; answers: Record<string, any> }) {
  if (!fields || fields.length === 0) {
    const entries = Object.entries(answers || {});
    if (entries.length === 0) {
      return <div className="px-4 py-3 text-xs text-muted-foreground italic">Sem respostas registradas.</div>;
    }
    return (
      <div className="divide-y">
        {entries.map(([k, v]) => (
          <div key={k} className="px-4 py-3">
            <div className="text-[11px] uppercase tracking-wider text-muted-foreground mb-1">Resposta</div>
            <div className="text-sm whitespace-pre-wrap text-foreground/90 bg-muted/30 rounded-md px-3 py-2 border-l-2 border-primary/40">
              {formatAnswerValue(v)}
            </div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="divide-y">
      {fields.map((field, idx) => {
        if (field.type === "section_header") {
          return (
            <div key={field.id || idx} className="px-4 py-2 bg-primary/5 border-l-4 border-primary">
              <div className="text-sm font-semibold text-primary">{field.label}</div>
              {field.description && (
                <div className="text-xs text-muted-foreground mt-0.5">{field.description}</div>
              )}
            </div>
          );
        }
        if (field.type === "image_block" || field.type === "video_block") return null;

        const raw = answers?.[field.id];
        const hasAnswer = raw !== undefined && raw !== null && raw !== "" && !(Array.isArray(raw) && raw.length === 0);

        return (
          <div key={field.id || idx} className="px-4 py-3">
            <div className="flex items-start justify-between gap-3 mb-1.5">
              <div className="text-sm font-medium text-foreground/90">
                {field.label}
                {field.required && <span className="text-destructive ml-0.5">*</span>}
              </div>
              {(field.type === "scale" || field.type === "rating") && hasAnswer && (
                <Badge variant="secondary" className="font-mono text-xs shrink-0">
                  {raw}{field.scale_max ? `/${field.scale_max}` : field.rating_max ? `/${field.rating_max}` : ""}
                </Badge>
              )}
            </div>
            {hasAnswer ? (
              <div className="text-sm text-foreground/90 whitespace-pre-wrap leading-relaxed bg-muted/30 rounded-md px-3 py-2 border-l-2 border-primary/40">
                {formatAnswerValue(raw, field)}
              </div>
            ) : (
              <div className="text-xs italic text-muted-foreground">— sem resposta —</div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function formatAnswerValue(value: any, field?: any): string {
  if (value == null || value === "") return "—";
  if (Array.isArray(value)) {
    if (value.length === 0) return "—";
    return value.map((v) => `• ${String(v)}`).join("\n");
  }
  if (typeof value === "object") {
    try { return JSON.stringify(value, null, 2); } catch { return String(value); }
  }
  return String(value);
}
