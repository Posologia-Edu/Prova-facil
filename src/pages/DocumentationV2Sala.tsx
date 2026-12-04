import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, CheckCircle2, Clock, Plus, Save, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { toast } from "@/hooks/use-toast";
import type { ItemReferencia } from "@/lib/doc-v2";
import DocV2Correcao from "@/components/documentation/DocV2Correcao";
import DocV2PersonaEditor from "@/components/documentation/DocV2PersonaEditor";
import { validarPersona } from "@/lib/doc-v2-paciente";
import { notaFinalDocV2, notaRevisao } from "@/lib/doc-v2-nota";
import DocV2Panorama from "@/components/documentation/DocV2Panorama";
import DocV2Lote from "@/components/documentation/DocV2Lote";
import { sincronizarDaReconV2 } from "@/lib/doc-v2-importar";
import DocV2OcorrenciaEditor from "@/components/documentation/DocV2OcorrenciaEditor";
import PresencaCadeia from "@/components/simulation/PresencaCadeia";
import { RubricaMetodologia } from "@/components/simulation/RubricaMetodologia";
import { RUBRICA_DOC } from "@/lib/rubrica-metodologia/doc";
import { ESQUEMAS_EXTRA, EXTRAS_DISPONIVEIS, extrasValidos, type ExtraId } from "@/lib/doc-v2-extras";

type Conduta = ItemReferencia["conduta"];
const CONDUTAS: { v: Conduta; r: string }[] = [{ v: "mantido", r: "Mantido" }, { v: "alterado", r: "Alterado" }, { v: "novo", r: "Novo" }, { v: "suspenso", r: "Suspenso" }];

/** Sala de Documentação v2, lado do professor (E1): configuração, conciliação de referência de cada caso e entregas das duplas. */
export default function DocumentationV2Sala() {
  const { roomId } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();

  const { data: sala } = useQuery({
    queryKey: ["doc-v2-sala", roomId],
    queryFn: async () => (await supabase.from("documentation_rooms").select("*").eq("id", roomId!).maybeSingle()).data as any,
    enabled: !!roomId,
  });
  const { data: casos } = useQuery({
    queryKey: ["doc-v2-casos", roomId],
    queryFn: async () => (await supabase.from("documentation_clinical_cases").select("id, title, caso_json, position, reconciliation_case_id" as any).eq("room_id", roomId!).order("position")).data as any[] || [],
    enabled: !!roomId,
  });
  // Caso que cada dupla trabalhou na Reconciliação de origem (para mostrar o mesmo paciente na Documentação).
  const { data: reconRespostas } = useQuery({
    queryKey: ["doc-v2-recon-respostas", sala?.reconciliation_room_id],
    queryFn: async () => (await supabase.from("reconciliation_responses").select("pair_index, clinical_case_id").eq("room_id", sala!.reconciliation_room_id)).data as any[] || [],
    enabled: !!sala?.reconciliation_room_id,
  });
  const { data: privados } = useQuery({
    queryKey: ["doc-v2-privados", roomId],
    queryFn: async () => (await supabase.from("documentation_v2_privado" as any).select("case_id, referencia, gabarito").eq("room_id", roomId!)).data as any[] || [],
    enabled: !!roomId,
  });
  const { data: partes } = useQuery({
    queryKey: ["doc-v2-partes", roomId],
    queryFn: async () => (await supabase.from("documentation_participants").select("id, student_name, student_email, pair_index, pair_position, reconciliation_participant_id, paciente_reserva, caso_reserva_id" as any).eq("room_id", roomId!).eq("participant_role", "student").order("pair_index")).data as any[] || [],
    enabled: !!roomId,
  });
  // Salas de Reconciliação v2 do professor, para importar (ou atualizar) casos e duplas depois de a sala existir.
  const { data: reconSalas } = useQuery({
    queryKey: ["doc-v2-recon-salas"],
    queryFn: async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return [];
      return ((await supabase.from("reconciliation_rooms").select("id, title, access_code, schema_version").eq("user_id", session.user.id).is("deleted_at", null).order("created_at", { ascending: false })).data as any[] || []).filter((r) => r.schema_version === 2);
    },
  });
  // Quem está na sala de Reconciliação de origem e não entrou aqui (faltou, ou a dupla ficou incompleta).
  const { data: reconAlunos } = useQuery({
    queryKey: ["doc-v2-recon-alunos", sala?.reconciliation_room_id],
    queryFn: async () => (await supabase.from("reconciliation_participants").select("id, student_name, student_email, pair_index").eq("room_id", sala!.reconciliation_room_id).eq("participant_role", "student").order("student_name")).data as any[] || [],
    enabled: !!sala?.reconciliation_room_id,
  });
  const { data: respostas } = useQuery({
    queryKey: ["doc-v2-respostas", roomId],
    queryFn: async () => (await supabase.from("documentation_v2_respostas" as any).select("id, pair_index, clinical_case_id, respostas, submitted_at, aconselhamento_concluido_at").eq("room_id", roomId!)).data as any[] || [],
    enabled: !!roomId,
    refetchInterval: 15000,
  });
  const { data: avaliacoes } = useQuery({
    queryKey: ["doc-v2-avaliacoes", roomId],
    queryFn: async () => (await supabase.from("documentation_v2_avaliacoes" as any).select("response_id, nota, confirmada, liberada, dados").eq("room_id", roomId!)).data as any[] || [],
    enabled: !!roomId,
  });
  const { data: revisoes } = useQuery({
    queryKey: ["doc-v2-revisoes", roomId],
    queryFn: async () => (await supabase.from("documentation_v2_revisoes" as any).select("reviewed_pair, answers_json, submitted_at").eq("room_id", roomId!).not("submitted_at", "is", null).order("submitted_at", { ascending: true })).data as any[] || [],
    enabled: !!roomId,
    refetchInterval: 15000,
  });
  const [aberta, setAberta] = useState<number | null>(null);

  const [tempo, setTempo] = useState("");
  const [base, setBase] = useState("validada");
  const [usa, setUsa] = useState(false);
  const [extrasSel, setExtrasSel] = useState<ExtraId[]>([]);
  useEffect(() => { if (sala) { setTempo(sala.tempo_sugerido_min ? String(sala.tempo_sugerido_min) : ""); setBase(sala.base_conciliacao || "validada"); setUsa(!!sala.usa_paciente); setExtrasSel(extrasValidos(sala.documentos_extra)); } }, [sala]);

  const [refs, setRefs] = useState<Record<string, ItemReferencia[]>>({});
  useEffect(() => {
    if (!privados || !casos) return;
    const m: Record<string, ItemReferencia[]> = {};
    for (const c of casos) m[c.id] = (privados.find((p: any) => p.case_id === c.id)?.referencia as ItemReferencia[]) || [];
    setRefs(m);
  }, [privados, casos]);

  const salvarConfig = async () => {
    const t = tempo.trim() ? Number(tempo) : null;
    if (t !== null && (!Number.isFinite(t) || t <= 0)) { toast({ title: "Tempo inválido", variant: "destructive" }); return; }
    const { error } = await supabase.from("documentation_rooms").update({ tempo_sugerido_min: t, base_conciliacao: base, usa_paciente: usa, documentos_extra: extrasSel } as any).eq("id", roomId!);
    if (error) toast({ title: "Erro ao salvar", description: error.message, variant: "destructive" });
    else { toast({ title: "Configuração salva" }); qc.invalidateQueries({ queryKey: ["doc-v2-sala", roomId] }); }
  };

  const salvarReferencia = async (caseId: string) => {
    const limpa = (refs[caseId] || []).filter((m) => m.medicamento.trim()).map((m) => ({ ...m, medicamento: m.medicamento.trim(), frequencia: (m.frequencia || "").trim() }));
    const existe = (privados || []).some((p: any) => p.case_id === caseId);
    const { error } = existe
      ? await supabase.from("documentation_v2_privado" as any).update({ referencia: limpa, updated_at: new Date().toISOString() } as any).eq("case_id", caseId)
      : await supabase.from("documentation_v2_privado" as any).insert({ case_id: caseId, room_id: roomId, referencia: limpa } as any);
    if (error) toast({ title: "Erro ao salvar", description: error.message, variant: "destructive" });
    else { toast({ title: "Conciliação do caso salva" }); qc.invalidateQueries({ queryKey: ["doc-v2-privados", roomId] }); }
  };

  // Paciente reserva: o aluno que faltou à Reconciliação entra como individual e faz a Documentação com um caso da sala.
  const [origemId, setOrigemId] = useState("");
  const [importando, setImportando] = useState(false);
  useEffect(() => { if (sala?.reconciliation_room_id && !origemId) setOrigemId(sala.reconciliation_room_id); }, [sala]); // eslint-disable-line react-hooks/exhaustive-deps
  const importarDaRecon = async () => {
    if (!origemId) return;
    // Trocar a Reconciliação de origem com alunos ou casos já importados mistura as duas turmas: pede confirmação.
    if (sala?.reconciliation_room_id && sala.reconciliation_room_id !== origemId && ((partes || []).length > 0 || (casos || []).length > 0)
      && !window.confirm("Esta sala já recebeu alunos e casos de outra Reconciliação. Importar desta outra soma os casos dela aos que já estão aqui e pode ligar os alunos ao paciente errado. Continuar?")) return;
    setImportando(true);
    try {
      const r = await sincronizarDaReconV2(roomId!, origemId);
      if (sala?.reconciliation_room_id !== origemId) await supabase.from("documentation_rooms").update({ reconciliation_room_id: origemId } as any).eq("id", roomId!);
      for (const k of ["doc-v2-sala", "doc-v2-casos", "doc-v2-privados", "doc-v2-partes", "doc-v2-recon-alunos", "doc-v2-recon-respostas"]) qc.invalidateQueries({ queryKey: [k] });
      const partes = [r.casos ? r.casos + " caso(s) novo(s)" : "", r.atualizados ? r.atualizados + " caso(s) atualizado(s) para o dossiê v2" : "", r.alunos ? r.alunos + " aluno(s)" : ""].filter(Boolean);
      toast({ title: partes.length ? "Importado: " + partes.join(", ") : "Nada novo para importar", description: r.conflitos ? r.conflitos + " aluno(s) não entraram porque a dupla já está ocupada na sala." : (!partes.length ? "A Reconciliação precisa ter casos v2 e duplas completas." : undefined) });
    } catch (e: any) {
      toast({ title: "Erro ao importar", description: e?.message, variant: "destructive" });
    } finally { setImportando(false); }
  };
  const [reservaAluno, setReservaAluno] = useState("");
  const [reservaNome, setReservaNome] = useState("");
  const [reservaEmail, setReservaEmail] = useState("");
  const [reservaCaso, setReservaCaso] = useState("");
  const candidatos = (reconAlunos || []).filter((r: any) => !(partes || []).some((p: any) => p.reconciliation_participant_id === r.id));
  const incluirReserva = async () => {
    const origem = candidatos.find((r: any) => r.id === reservaAluno);
    const nome = (origem?.student_name || reservaNome).trim();
    const email = (origem?.student_email || reservaEmail).trim().toLowerCase();
    if (!nome || !/^\S+@\S+\.\S+$/.test(email)) { toast({ title: "Informe o nome e um e-mail válido", variant: "destructive" }); return; }
    if ((partes || []).some((p: any) => (p.student_email || "").trim().toLowerCase() === email)) { toast({ title: "Esse e-mail já está na sala", variant: "destructive" }); return; }
    const proximo = Math.max(-1, ...(partes || []).map((p: any) => p.pair_index)) + 1;
    const { error } = await supabase.from("documentation_participants").insert({
      room_id: roomId, student_name: nome, student_email: email, pair_index: proximo, pair_position: "S", participant_role: "student",
      reconciliation_participant_id: origem?.id ?? null, paciente_reserva: true, caso_reserva_id: reservaCaso || null,
    } as any);
    if (error) { toast({ title: "Erro ao incluir", description: error.message, variant: "destructive" }); return; }
    setReservaAluno(""); setReservaNome(""); setReservaEmail(""); setReservaCaso("");
    toast({ title: "Aluno incluído com paciente reserva" });
    qc.invalidateQueries({ queryKey: ["doc-v2-partes", roomId] });
  };
  // Remove um aluno da sala. Só enquanto a dupla dele não enviou nada (a entrega e a correção ficam presas ao índice da dupla).
  const removerAluno = async (p: any) => {
    if ((respostas || []).some((r: any) => r.pair_index === p.pair_index && r.submitted_at)) { toast({ title: "Esta dupla já enviou a documentação", description: "Não dá para remover o aluno depois da entrega.", variant: "destructive" }); return; }
    if (!window.confirm("Remover " + p.student_name + " da sala? Se você importar de novo da Reconciliação, ele volta.")) return;
    const { error } = await (supabase.from("documentation_participants") as any).delete().eq("id", p.id);
    if (error) toast({ title: "Erro ao remover", description: error.message, variant: "destructive" });
    else { toast({ title: "Aluno removido" }); qc.invalidateQueries({ queryKey: ["doc-v2-partes", roomId] }); qc.invalidateQueries({ queryKey: ["doc-v2-recon-alunos"] }); }
  };

  // Troca o paciente de uma dupla que ainda não entregou (o caso fica fixado no primeiro acesso do aluno).
  const trocarPaciente = async (pairIndex: number, caseId: string) => {
    if (!caseId) return;
    if ((respostas || []).some((r: any) => r.pair_index === pairIndex && r.submitted_at)) { toast({ title: "Esta dupla já entregou", variant: "destructive" }); return; }
    const { error } = await (supabase.from("documentation_v2_respostas") as any).upsert({ room_id: roomId, pair_index: pairIndex, clinical_case_id: caseId }, { onConflict: "room_id,pair_index" });
    if (error) toast({ title: "Erro ao trocar o paciente", description: error.message, variant: "destructive" });
    else { toast({ title: "Paciente trocado" }); qc.invalidateQueries({ queryKey: ["doc-v2-respostas", roomId] }); }
  };

  const mudarStatus = async (status: string) => {
    await supabase.from("documentation_rooms").update({ status }).eq("id", roomId!);
    qc.invalidateQueries({ queryKey: ["doc-v2-sala", roomId] });
    toast({ title: status === "active" ? "Sala ativada" : "Sala encerrada" });
  };

  if (!sala) return <div className="p-6 text-sm text-muted-foreground">Carregando...</div>;
  if (sala.schema_version !== 2) return <div className="p-6 text-sm">Esta sala não é da Documentação v2.</div>;

  const duplas = new Map<number, any[]>();
  for (const p of partes || []) duplas.set(p.pair_index, [...(duplas.get(p.pair_index) || []), p]);
  // Revisão cruzada que a dupla RECEBEU (0 a 10) e a nota final 80/20 (só existe depois da rubrica confirmada).
  // Documentos extras ATIVOS (os já salvos na sala): valem para ativação, correção e nota.
  const extras = extrasValidos(sala.documentos_extra);
  const revisaoRecebida = (i: number) => notaRevisao((revisoes || []).find((r: any) => r.reviewed_pair === i)?.answers_json, extras);
  const referenciaDe = (caseId: string | null) => (refs[caseId || ""] || []) as ItemReferencia[];
  const nomeDupla = (i: number) => `${i < 0 ? "Sem dupla" : "Dupla " + (i + 1)}: ${(duplas.get(i) || []).map((p) => p.student_name).join(" e ")}`;
  const enviou = (i: number) => !!(respostas || []).find((r: any) => r.pair_index === i)?.submitted_at;
  const semReferencia = (casos || []).filter((c) => !(refs[c.id] || []).length).length;
  // Com o paciente virtual, todo caso precisa de persona válida antes de ativar (o salvo, não o que está na tela).
  // Cada documento extra ativo precisa de ocorrência e de gabarito em todos os casos.
  const semOcorrencia = extras.length ? (casos || []).filter((c) => extras.some((e) => !c.caso_json?.ocorrencias?.[e] || !(privados || []).find((p: any) => p.case_id === c.id)?.gabarito?.extras?.[e])).length : 0;
  const semPersona = sala.usa_paciente ? (casos || []).filter((c) => validarPersona((privados || []).find((p: any) => p.case_id === c.id)?.gabarito?.paciente_virtual).some((a) => a.nivel === "erro")).length : 0;

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" onClick={() => navigate("/simulations/documentation")}><ArrowLeft className="mr-1 h-4 w-4" />Salas</Button>
          <div>
            <h1 className="font-heading text-2xl font-medium">{sala.title} <Badge variant="secondary">v2</Badge></h1>
            <p className="text-sm text-muted-foreground">PIN <b className="font-mono text-foreground">{sala.access_code}</b> · status: {sala.status === "active" ? "ativa" : sala.status === "finished" ? "encerrada" : "rascunho"}</p>
          </div>
        </div>
        <div className="flex gap-2">
          {sala.status !== "active" && <Button onClick={() => mudarStatus("active")} disabled={semReferencia > 0 || semPersona > 0 || semOcorrencia > 0 || !(casos || []).length} title={semReferencia > 0 ? "Cadastre a conciliação de todos os casos antes de ativar" : semPersona > 0 ? "Complete a persona do paciente em todos os casos antes de ativar" : semOcorrencia > 0 ? "Cadastre a ocorrência e o gabarito dos documentos extras em todos os casos antes de ativar" : undefined}>Ativar sala</Button>}
          {sala.status === "active" && <Button variant="outline" onClick={() => mudarStatus("finished")}>Encerrar</Button>}
        </div>
      </div>

      {semOcorrencia > 0 && <p className="rounded border border-warning/40 bg-warning/10 p-3 text-sm">{semOcorrencia} caso(s) sem a ocorrência ou o gabarito dos documentos extras. Complete abaixo antes de ativar.</p>}
      {semPersona > 0 && <p className="rounded border border-warning/40 bg-warning/10 p-3 text-sm">{semPersona} caso(s) sem persona completa do paciente virtual. Complete abaixo (barreiras e mensagens-chave) antes de ativar.</p>}
      {semReferencia > 0 && <p className="rounded border border-warning/40 bg-warning/10 p-3 text-sm">{semReferencia} caso(s) sem conciliação de referência. O aluno precisa dela como base; preencha abaixo antes de ativar.</p>}

      {(casos || []).some((c) => !c.caso_json) && (
        <p className="rounded border border-warning/40 bg-warning/10 p-3 text-sm">Há caso(s) sem o dossiê v2 (vieram pelo botão da v1). Escolha a Reconciliação v2 de origem no quadro abaixo e clique em “Importar / atualizar”.</p>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="font-heading text-base font-medium">Importar da Reconciliação v2</CardTitle>
          <p className="text-xs text-muted-foreground">Traz os casos com dossiê v2, a conciliação de referência de cada um e as duplas completas. Pode repetir sem duplicar: casos que vieram sem dossiê (pelo botão da v1) são atualizados.</p>
        </CardHeader>
        <CardContent className="flex flex-wrap items-end gap-3">
          <div className="min-w-[16rem] flex-1">
            <Label htmlFor="origem-recon">Sala de Reconciliação</Label>
            <select id="origem-recon" value={origemId} onChange={(e) => setOrigemId(e.target.value)} className="h-10 w-full rounded-md border border-input bg-background px-2 text-sm">
              <option value="">Escolha a sala</option>
              {(reconSalas || []).map((r: any) => <option key={r.id} value={r.id}>{r.title} (PIN {r.access_code})</option>)}
            </select>
          </div>
          <Button onClick={importarDaRecon} disabled={!origemId || importando}>{importando ? "Importando..." : "Importar / atualizar"}</Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="font-heading text-base font-medium">Configuração</CardTitle></CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-4">
          <div className="flex items-end">
            <label className="flex items-center gap-2 pb-2 text-sm"><input type="checkbox" checked={usa} onChange={(e) => setUsa(e.target.checked)} />Usar paciente virtual de aconselhamento</label>
          </div>
          <div>
            <Label htmlFor="base">Base dos documentos</Label>
            <select id="base" value={base} onChange={(e) => setBase(e.target.value)} className="h-10 w-full rounded-md border border-input bg-background px-2 text-sm">
              <option value="validada">Conciliação validada do caso</option>
              <option value="propria" disabled>A da própria dupla (em breve)</option>
            </select>
          </div>
          <div><Label htmlFor="tempo">Tempo sugerido (min)</Label><Input id="tempo" inputMode="numeric" value={tempo} onChange={(e) => setTempo(e.target.value)} placeholder="Sem tempo sugerido" /></div>
          <div className="flex items-end"><Button onClick={salvarConfig}><Save className="mr-1 h-4 w-4" />Salvar</Button></div>
          <div className="space-y-1 sm:col-span-4">
            <p className="text-sm font-medium">Documentos extras (fase 2)</p>
            {EXTRAS_DISPONIVEIS.map((id) => (
              <label key={id} className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={extrasSel.includes(id)} onChange={(e) => setExtrasSel((l) => (e.target.checked ? [...l, id] : l.filter((x) => x !== id)))} /><span>{ESQUEMAS_EXTRA[id].titulo}<span className="block text-xs text-muted-foreground">{ESQUEMAS_EXTRA[id].descricao}</span></span></label>
            ))}
            <p className="text-xs text-muted-foreground">Depois de marcar e salvar, cada caso pede a ocorrência e o gabarito do documento (abaixo). Prescrição e parecer ainda não estão disponíveis.</p>
          </div>
        </CardContent>
      </Card>

      <div className="space-y-4">
        <h2 className="font-heading text-lg font-medium">Casos e conciliação de referência</h2>
        <p className="text-sm text-muted-foreground">É o que o paciente deve usar depois da transição, e o que o aluno recebe como base. Veio como rascunho da Reconciliação (prescrição + ação esperada de cada discrepância): revise cada linha.</p>
        {(casos || []).length === 0 && <p className="text-sm text-muted-foreground">Nenhum caso v2 foi importado. A sala de Reconciliação de origem precisa ter casos v2.</p>}
        {(casos || []).map((c) => (
          <Card key={c.id}>
            <CardHeader><CardTitle className="font-heading text-base font-medium">{c.title}</CardTitle><p className="text-xs text-muted-foreground">{c.caso_json?.paciente?.nome}, {c.caso_json?.paciente?.idade} anos</p></CardHeader>
            <CardContent className="space-y-2">
              {(refs[c.id] || []).map((m, i) => {
                const mudar = (patch: Partial<ItemReferencia>) => setRefs((a) => ({ ...a, [c.id]: a[c.id].map((x, j) => (j === i ? { ...x, ...patch } : x)) }));
                return (
                  <div key={i} className="grid gap-2 sm:grid-cols-[2fr_1fr_1fr_auto]">
                    <Input aria-label={`Medicamento ${i + 1}`} value={m.medicamento} onChange={(e) => mudar({ medicamento: e.target.value })} placeholder="Medicamento e dose" />
                    <select aria-label={`Conduta ${i + 1}`} value={m.conduta} onChange={(e) => mudar({ conduta: e.target.value as Conduta })} className="h-10 rounded-md border border-input bg-background px-2 text-sm">{CONDUTAS.map((o) => <option key={o.v} value={o.v}>{o.r}</option>)}</select>
                    <Input aria-label={`Frequência ${i + 1}`} value={m.frequencia || ""} onChange={(e) => mudar({ frequencia: e.target.value })} placeholder="Frequência" />
                    <Button type="button" variant="ghost" size="sm" aria-label={`Remover ${i + 1}`} onClick={() => setRefs((a) => ({ ...a, [c.id]: a[c.id].filter((_, j) => j !== i) }))}><Trash2 className="h-3.5 w-3.5" /></Button>
                  </div>
                );
              })}
              <div className="flex gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setRefs((a) => ({ ...a, [c.id]: [...(a[c.id] || []), { medicamento: "", conduta: "mantido", frequencia: "" }] }))}><Plus className="mr-1 h-3.5 w-3.5" />Adicionar</Button>
                <Button type="button" size="sm" onClick={() => salvarReferencia(c.id)}><Save className="mr-1 h-3.5 w-3.5" />Salvar este caso</Button>
              </div>
              {usa && (privados || []).some((p: any) => p.case_id === c.id) && (
                <DocV2PersonaEditor caseId={c.id} gabarito={(privados || []).find((p: any) => p.case_id === c.id)?.gabarito} onSaved={() => qc.invalidateQueries({ queryKey: ["doc-v2-privados", roomId] })} />
              )}
              {extras.length > 0 && (privados || []).some((p: any) => p.case_id === c.id) && extras.map((e) => (
                <DocV2OcorrenciaEditor key={e} caseId={c.id} extra={e} casoJson={c.caso_json} gabarito={(privados || []).find((p: any) => p.case_id === c.id)?.gabarito}
                  onSaved={() => { qc.invalidateQueries({ queryKey: ["doc-v2-privados", roomId] }); qc.invalidateQueries({ queryKey: ["doc-v2-casos", roomId] }); }} />
              ))}
              {usa && !(privados || []).some((p: any) => p.case_id === c.id) && <p className="text-xs text-muted-foreground">Salve a conciliação deste caso para criar a persona do paciente.</p>}
            </CardContent>
          </Card>
        ))}
      </div>

      <DocV2Panorama totalDuplas={[...duplas.keys()].filter((k) => k >= 0).length} respostas={(respostas || []).filter((r: any) => r.submitted_at)} avaliacoes={avaliacoes || []} revisoesEnviadas={(revisoes || []).length} usaPaciente={!!sala.usa_paciente} extras={extras} />
      <DocV2Lote respostas={(respostas || []).filter((r: any) => r.submitted_at)} corrigidas={new Set((avaliacoes || []).map((a: any) => a.response_id as string))}
        usaPaciente={!!sala.usa_paciente} extras={extras} referenciaDe={referenciaDe} nomeDe={nomeDupla}
        onFeito={() => qc.invalidateQueries({ queryKey: ["doc-v2-avaliacoes", roomId] })} />

      <Card>
        <CardHeader>
          <CardTitle className="font-heading text-base font-medium">Aluno que faltou à Reconciliação</CardTitle>
          <p className="text-xs text-muted-foreground">Ele faz a Documentação sozinho, com um paciente reserva: um dos casos desta sala. A nota usa a mesma rubrica, sem desconto. Se você não escolher o caso, vale o rodízio.</p>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor="reserva-aluno">Aluno da sala de Reconciliação</Label>
            <select id="reserva-aluno" value={reservaAluno} onChange={(e) => setReservaAluno(e.target.value)} className="h-10 w-full rounded-md border border-input bg-background px-2 text-sm">
              <option value="">{sala.reconciliation_room_id ? (candidatos.length ? "Outro aluno (digite abaixo)" : "Ninguém fora da sala (digite abaixo)") : "Digite abaixo"}</option>
              {candidatos.map((r: any) => <option key={r.id} value={r.id}>{r.student_name}</option>)}
            </select>
          </div>
          <div>
            <Label htmlFor="reserva-caso">Paciente reserva</Label>
            <select id="reserva-caso" value={reservaCaso} onChange={(e) => setReservaCaso(e.target.value)} className="h-10 w-full rounded-md border border-input bg-background px-2 text-sm">
              <option value="">Rodízio automático</option>
              {(casos || []).filter((c) => c.caso_json).map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
            </select>
          </div>
          {!reservaAluno && (
            <>
              <div><Label htmlFor="reserva-nome">Nome</Label><Input id="reserva-nome" value={reservaNome} onChange={(e) => setReservaNome(e.target.value)} placeholder="Nome do aluno" /></div>
              <div><Label htmlFor="reserva-email">E-mail</Label><Input id="reserva-email" type="email" value={reservaEmail} onChange={(e) => setReservaEmail(e.target.value)} placeholder="e-mail que o aluno vai usar" /></div>
            </>
          )}
          <div className="sm:col-span-2"><Button onClick={incluirReserva} disabled={!(casos || []).some((c) => c.caso_json)}><Plus className="mr-1 h-4 w-4" />Incluir com paciente reserva</Button></div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="font-heading text-base font-medium">Duplas e entregas</CardTitle><p className="text-xs text-muted-foreground">Entraram as duplas completas da Reconciliação; quem faltou entra pelo quadro acima, com a marca “paciente reserva”. A IA sugere a nota; você confirma e libera a devolutiva.</p></CardHeader>
        <CardContent>
          {duplas.size === 0 ? <p className="text-sm text-muted-foreground">Nenhuma dupla.</p> : (
            <ul className="divide-y text-sm">
              {[...duplas.entries()].map(([i, g]) => {
                const resp = (respostas || []).find((r: any) => r.pair_index === i && r.submitted_at);
                const av = resp ? (avaliacoes || []).find((a: any) => a.response_id === resp.id) : null;
                // Linha da dupla (mesmo sem envio): o caso fica fixado no primeiro acesso do aluno.
                const linhaDaDupla = (respostas || []).find((r: any) => r.pair_index === i);
                const casoDaDupla = linhaDaDupla?.clinical_case_id ? (casos || []).find((c) => c.id === linhaDaDupla.clinical_case_id) : null;
                // Paciente da dupla: o gravado na entrega; senão o reserva; senão o mesmo da Reconciliação; senão o rodízio.
                const reserva = g.find((p: any) => p.caso_reserva_id)?.caso_reserva_id;
                const reconPar = g.find((p: any) => p.reconciliation_participant_id && !p.paciente_reserva);
                const reconPairIdx = reconPar ? (reconAlunos || []).find((r: any) => r.id === reconPar.reconciliation_participant_id)?.pair_index : undefined;
                const reconCaseId = reconPairIdx !== undefined ? (reconRespostas || []).find((r: any) => r.pair_index === reconPairIdx)?.clinical_case_id : undefined;
                const doRecon = reconCaseId ? (casos || []).find((c: any) => c.reconciliation_case_id === reconCaseId) : null;
                const pacienteDaDupla = casoDaDupla || (reserva ? (casos || []).find((c) => c.id === reserva) : null) || doRecon || (casos || []).filter((c) => c.caso_json)[i % Math.max(1, (casos || []).filter((c) => c.caso_json).length)];
                const origemPaciente = casoDaDupla ? (resp ? "entregue" : "fixado no primeiro acesso") : reserva ? "reserva" : doRecon ? "mesmo da Reconciliação" : "rodízio";
                return (
                  <li key={i} className="space-y-2 py-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span><b>{i < 0 ? "Sem dupla" : `Dupla ${i + 1}`}</b>: {g.map((p, k) => (
                          <span key={p.id}>{k > 0 && " e "}{p.student_name}{!resp && <button type="button" className="ml-1 align-middle text-muted-foreground hover:text-destructive" aria-label={`Remover ${p.student_name}`} title="Remover da sala" onClick={() => removerAluno(p)}><Trash2 className="inline h-3.5 w-3.5" /></button>}</span>
                        ))}{i < 0 && <span className="block text-xs text-muted-foreground">Esses alunos ainda não estão em dupla e não conseguem entrar na atividade. Remova-os ou importe de novo pelo quadro da Reconciliação.</span>}{i >= 0 && pacienteDaDupla && <span className="block text-xs text-muted-foreground">Paciente: {pacienteDaDupla.caso_json?.paciente?.nome || pacienteDaDupla.title} ({origemPaciente}){!resp && (
                            <select aria-label={`Trocar o paciente da dupla ${i + 1}`} value="" onChange={(e) => trocarPaciente(i, e.target.value)} className="ml-2 h-6 rounded border border-input bg-background px-1 text-xs">
                              <option value="">trocar…</option>
                              {(casos || []).filter((c) => c.caso_json).map((c) => <option key={c.id} value={c.id}>{c.caso_json?.paciente?.nome || c.title}</option>)}
                            </select>
                          )}</span>}</span>
                      <span className="flex items-center gap-2">
                        {g.some((p: any) => p.paciente_reserva) && (
                          <Badge variant="outline" title="Faltou à Reconciliação. Faz a Documentação com um paciente do sistema; a rubrica é a mesma.">
                            Paciente reserva{(() => { const id = g.find((p: any) => p.caso_reserva_id)?.caso_reserva_id; const t = (casos || []).find((c) => c.id === id)?.title; return t ? `: ${t}` : ""; })()}
                          </Badge>
                        )}
                        {av?.confirmada && <Badge variant="secondary" title={`Rubrica ${Number(av.nota).toFixed(2)} · revisão recebida ${revisaoRecebida(i) == null ? "—" : revisaoRecebida(i)!.toFixed(2)}`}>Final {(notaFinalDocV2(Number(av.nota), revisaoRecebida(i)) ?? 0).toFixed(2).replace(".", ",")}/10{av.liberada ? " · liberada" : ""}</Badge>}
                        {resp && sala.usa_paciente && !resp.aconselhamento_concluido_at && <Badge variant="outline" className="gap-1"><Clock className="h-3 w-3" />Aconselhamento pendente</Badge>}
                        {resp ? <Badge className="gap-1"><CheckCircle2 className="h-3 w-3" />Enviada</Badge> : <Badge variant="outline" className="gap-1"><Clock className="h-3 w-3" />Pendente</Badge>}
                        {resp && <Button size="sm" variant="outline" onClick={() => setAberta(aberta === i ? null : i)}>{aberta === i ? "Fechar" : "Corrigir"}</Button>}
                      </span>
                    </div>
                    {resp && aberta === i && (
                      <DocV2Correcao roomId={roomId!} usaPaciente={!!sala.usa_paciente} extras={extras} response={{ id: resp.id, respostas: resp.respostas }}
                        referencia={(refs[casoDaDupla?.id || ""] || []) as ItemReferencia[]}
                        totalBarreiras={((privados || []).find((p: any) => p.case_id === casoDaDupla?.id)?.gabarito?.paciente_virtual?.barreiras || []).length}
                        onSaved={() => qc.invalidateQueries({ queryKey: ["doc-v2-avaliacoes", roomId] })} />
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      <PresencaCadeia docRoomId={roomId!} />

      <Card>
        <details>
          <summary className="cursor-pointer list-none px-6 py-4 font-heading text-base font-medium">Rubrica e metodologia <span className="text-xs font-normal text-muted-foreground">(método de cada etapa, nota e critérios)</span></summary>
          <CardContent><RubricaMetodologia conteudo={RUBRICA_DOC} /></CardContent>
        </details>
      </Card>
    </div>
  );
}
