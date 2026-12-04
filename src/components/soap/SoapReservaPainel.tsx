import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Sparkles } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import FormRenderer from "@/components/forms/FormRenderer";
import type { FormField } from "@/components/forms/types";

const db = supabase as any;

type Ficha = { respostas: Record<string, any>; revisada: boolean; titulo?: string; gerada_em?: string };

/**
 * Paciente reserva do SOAP v2: quem faltou à anamnese faz o SOAP com um paciente do sistema.
 * O professor marca o aluno, escolhe um caso da sala de anamnese vinculada e revisa a ficha de atendimento
 * (o formulário de anamnese preenchido a partir do roteiro, gerado pela IA), que ocupa o lugar do registro.
 */
export default function SoapReservaPainel({ roomId, anamnesisRoomId, fichas, participantes }: {
  roomId: string;
  anamnesisRoomId: string | null;
  fichas: Record<string, Ficha> | null | undefined;
  participantes: any[];
}) {
  const qc = useQueryClient();
  const [gerando, setGerando] = useState<number | null>(null);
  const [editando, setEditando] = useState<{ idx: number; respostas: Record<string, any> } | null>(null);
  const [salvando, setSalvando] = useState(false);

  const { data } = useQuery({
    queryKey: ["soap-reserva-casos", anamnesisRoomId],
    enabled: !!anamnesisRoomId,
    queryFn: async () => {
      const { data: forms } = await db.from("simulation_forms").select("form_type, content_json").eq("room_id", anamnesisRoomId).in("form_type", ["patient_script", "anamnesis", "standard"]);
      const casos = ((forms || []).find((f: any) => f.form_type === "patient_script")?.content_json as any)?.[0]?.cases;
      const anamnese = (forms || []).find((f: any) => f.form_type === "anamnesis" || f.form_type === "standard")?.content_json;
      return {
        casos: (Array.isArray(casos) ? casos : []).map((c: any, i: number) => ({ idx: i, titulo: String(c?.title || `Caso ${i + 1}`) })),
        campos: (Array.isArray(anamnese) ? anamnese : []) as FormField[],
      };
    },
  });

  const alunos = participantes.filter((p) => p.participant_role !== "teacher");
  const atualizar = () => qc.invalidateQueries({ queryKey: ["soap-participants", roomId] });
  const falhou = (error: any) => toast({ title: "Não foi possível salvar", description: error?.message, variant: "destructive" });

  const marcar = async (id: string, valor: boolean) => {
    const { error } = await db.from("soap_participants").update(valor ? { paciente_reserva: true } : { paciente_reserva: false, reserva_case_index: null }).eq("id", id);
    if (error) return falhou(error);
    atualizar();
  };
  const escolher = async (id: string, idx: string) => {
    const { error } = await db.from("soap_participants").update({ reserva_case_index: idx === "" ? null : Number(idx) }).eq("id", id);
    if (error) return falhou(error);
    atualizar();
  };
  const gravarFicha = async (idx: number, ficha: Ficha) => {
    // Lê as fichas atuais do banco antes de mesclar: a prop pode estar velha e apagar a ficha de outro caso.
    const { data: atual } = await db.from("soap_rooms").select("fichas_reserva").eq("id", roomId).maybeSingle();
    const novas = { ...((atual?.fichas_reserva as Record<string, Ficha>) || fichas || {}), [String(idx)]: ficha };
    const { error } = await db.from("soap_rooms").update({ fichas_reserva: novas }).eq("id", roomId);
    if (error) { falhou(error); return false; }
    qc.invalidateQueries({ queryKey: ["soap-room", roomId] });
    qc.invalidateQueries({ queryKey: ["soap-rooms"] });
    return true;
  };
  const gerar = async (idx: number) => {
    setGerando(idx);
    try {
      const { data: r, error } = await supabase.functions.invoke("soap-v2-ficha", { body: { soap_room_id: roomId, case_index: idx } });
      if (error || !r?.ok) {
        let msg = r?.error || error?.message || "Falha ao gerar a ficha";
        try { const j = await (error as any)?.context?.json?.(); if (j?.error) msg = j.error; } catch { /* mantém */ }
        toast({ title: "Não foi possível gerar a ficha", description: msg, variant: "destructive" });
        return;
      }
      // Não grava: a ficha já revisada continua valendo até o professor salvar a nova revisão.
      toast({ title: "Ficha gerada", description: "Revise e salve: o aluno só recebe a nova ficha depois que você salvar como revisada." });
      setEditando({ idx, respostas: r.respostas });
    } finally { setGerando(null); }
  };
  const salvarRevisao = async () => {
    if (!editando) return;
    setSalvando(true);
    const ok = await gravarFicha(editando.idx, { respostas: editando.respostas, revisada: true, titulo: data?.casos[editando.idx]?.titulo, gerada_em: fichas?.[String(editando.idx)]?.gerada_em });
    setSalvando(false);
    if (ok) { setEditando(null); toast({ title: "Ficha revisada e salva" }); }
  };

  if (!anamnesisRoomId) return null;
  const casos = data?.casos || [];
  const usados = [...new Set(alunos.filter((p) => p.paciente_reserva && p.reserva_case_index !== null && p.reserva_case_index !== undefined).map((p) => Number(p.reserva_case_index)))];

  return (
    <Card>
      <details>
        <summary className="cursor-pointer list-none px-6 py-4">
          <span className="font-heading text-base font-medium">Paciente reserva</span>
          <span className="ml-2 text-xs text-muted-foreground">para quem faltou à anamnese{alunos.some((p) => p.paciente_reserva) ? ` (${alunos.filter((p) => p.paciente_reserva).length} aluno(s))` : ""}</span>
        </summary>
        <CardContent className="space-y-4">
          <p className="text-xs text-muted-foreground">Marque quem faltou, escolha o paciente do sistema e revise a ficha de atendimento: ela ocupa o lugar do registro da anamnese. A rubrica e a nota são as mesmas; só a fidelidade ao registro é avaliada contra a ficha.</p>
          {casos.length === 0 ? <p className="text-sm text-muted-foreground">A sala de anamnese vinculada não tem casos com roteiro.</p> : (
            <ul className="divide-y text-sm">
              {alunos.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center gap-3 py-2">
                  <label className="flex min-w-[12rem] items-center gap-2">
                    <input type="checkbox" checked={!!p.paciente_reserva} onChange={(e) => marcar(p.id, e.target.checked)} />
                    {p.student_name}
                  </label>
                  {p.paciente_reserva && (
                    <select aria-label={`Paciente reserva de ${p.student_name}`} value={p.reserva_case_index ?? ""} onChange={(e) => escolher(p.id, e.target.value)} className="h-9 rounded-md border border-input bg-background px-2 text-sm">
                      <option value="">Escolha o paciente…</option>
                      {casos.map((c) => <option key={c.idx} value={c.idx}>{c.titulo}</option>)}
                    </select>
                  )}
                  {p.paciente_reserva && p.reserva_case_index !== null && p.reserva_case_index !== undefined && !fichas?.[String(p.reserva_case_index)]?.revisada && (
                    <Badge variant="outline" className="border-warning/50 text-warning-ink">Ficha ainda não revisada</Badge>
                  )}
                </li>
              ))}
            </ul>
          )}
          {usados.length > 0 && (
            <div className="space-y-2">
              <p className="text-sm font-medium">Fichas de atendimento</p>
              {usados.map((idx) => {
                const f = fichas?.[String(idx)];
                return (
                  <div key={idx} className="flex flex-wrap items-center gap-2 rounded-md border p-2 text-sm">
                    <span className="min-w-[10rem] font-medium">{casos.find((c) => c.idx === idx)?.titulo || `Caso ${idx + 1}`}</span>
                    {f ? <Badge variant={f.revisada ? "default" : "outline"}>{f.revisada ? "Revisada" : "Gerada, falta revisar"}</Badge> : <Badge variant="outline">Sem ficha</Badge>}
                    <Button size="sm" variant="outline" onClick={() => gerar(idx)} disabled={gerando !== null}>
                      {gerando === idx ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Sparkles className="mr-1 h-3.5 w-3.5" />}{f ? "Gerar de novo com IA" : "Gerar com IA"}
                    </Button>
                    {f && <Button size="sm" variant="outline" onClick={() => setEditando({ idx, respostas: { ...f.respostas } })}>Revisar e editar</Button>}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </details>

      <Dialog open={!!editando} onOpenChange={(o) => { if (!o) setEditando(null); }}>
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Ficha de atendimento: {editando ? casos.find((c) => c.idx === editando.idx)?.titulo : ""}</DialogTitle>
            <DialogDescription>Gerada pela IA a partir do roteiro. Confira cada campo com o roteiro, corrija o que precisar e apague o que o roteiro não traz. O aluno recebe esta ficha como se fosse o registro dele.</DialogDescription>
          </DialogHeader>
          {editando && <FormRenderer fields={data?.campos || []} answers={editando.respostas} onChange={(respostas) => setEditando({ ...editando, respostas })} idPrefix="ficha-" />}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditando(null)}>Fechar sem revisar</Button>
            <Button onClick={salvarRevisao} disabled={salvando}>{salvando ? "Salvando…" : "Salvar como revisada"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
