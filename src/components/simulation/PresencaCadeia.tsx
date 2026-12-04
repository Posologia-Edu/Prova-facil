import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ETAPAS_CADEIA, montarPresenca, type EstadoPresenca, type EtapaCadeia, type ParticipanteCadeia } from "@/lib/presenca-cadeia";

const db = supabase as any;
const alunos = (rows: any[] | null) => ((rows || []) as any[]).filter((p) => p.participant_role === "student") as ParticipanteCadeia[];

async function carregar(reconRoomId: string | null, docRoomId: string | null): Promise<(EtapaCadeia | null)[]> {
  let reconId = reconRoomId;
  if (docRoomId) reconId = (await db.from("documentation_rooms").select("reconciliation_room_id").eq("id", docRoomId).maybeSingle()).data?.reconciliation_room_id ?? reconId;
  const soapId: string | null = reconId ? (await db.from("reconciliation_rooms").select("soap_room_id").eq("id", reconId).maybeSingle()).data?.soap_room_id ?? null : null;
  const anamId: string | null = soapId ? (await db.from("soap_rooms").select("anamnesis_room_id").eq("id", soapId).maybeSingle()).data?.anamnesis_room_id ?? null : null;

  const anam: EtapaCadeia | null = anamId ? await (async () => {
    const parts = alunos((await db.from("simulation_participants").select("id, student_name, student_email, participant_role").eq("room_id", anamId)).data);
    const forms = ((await db.from("simulation_forms").select("id").eq("room_id", anamId).in("form_type", ["anamnesis", "standard"])).data || []).map((f: any) => f.id);
    const resp = forms.length ? (await db.from("simulation_responses").select("participant_id").in("form_id", forms).not("submitted_at", "is", null)).data || [] : [];
    return { participantes: parts, entregues: new Set(resp.map((r: any) => r.participant_id)) };
  })() : null;

  const soap: EtapaCadeia | null = soapId ? await (async () => {
    const parts = alunos((await db.from("soap_participants").select("id, student_name, student_email, participant_role").eq("room_id", soapId)).data);
    const marcados = new Set(((await db.from("soap_v2_reserva_alunos").select("participant_id").eq("room_id", soapId)).data || []).map((r: any) => r.participant_id));
    for (const p of parts) p.paciente_reserva = marcados.has(p.id);
    const resp = (await db.from("soap_responses").select("participant_id").eq("room_id", soapId).is("target_participant_id", null)).data || [];
    return { participantes: parts, entregues: new Set(resp.map((r: any) => r.participant_id)) };
  })() : null;

  const recon: EtapaCadeia | null = reconId ? await (async () => {
    const parts = alunos((await db.from("reconciliation_participants").select("id, student_name, student_email, participant_role, pair_index, paciente_reserva").eq("room_id", reconId)).data);
    const resp = (await db.from("reconciliation_responses").select("pair_index").eq("room_id", reconId).not("submitted_at", "is", null)).data || [];
    return { participantes: parts, duplasEntregues: new Set(resp.map((r: any) => r.pair_index)) };
  })() : null;

  const doc: EtapaCadeia | null = docRoomId ? await (async () => {
    const parts = alunos((await db.from("documentation_participants").select("id, student_name, student_email, participant_role, pair_index, paciente_reserva").eq("room_id", docRoomId)).data);
    const resp = (await db.from("documentation_v2_respostas").select("pair_index").eq("room_id", docRoomId).not("submitted_at", "is", null)).data || [];
    return { participantes: parts, duplasEntregues: new Set(resp.map((r: any) => r.pair_index)) };
  })() : null;

  return [anam, soap, recon, doc];
}

const ROTULO: Record<EstadoPresenca, { texto: string; variante: "default" | "secondary" | "outline" | "destructive" }> = {
  feita: { texto: "Feita", variante: "default" },
  reserva: { texto: "Reserva", variante: "secondary" },
  pendente: { texto: "Pendente", variante: "outline" },
  faltou: { texto: "Faltou", variante: "destructive" },
};

/** Quadro "Presença na cadeia": um aluno por linha, uma coluna por etapa. Parte da Reconciliação ou da Documentação e sobe pelos vínculos das salas. */
export default function PresencaCadeia({ reconRoomId = null, docRoomId = null }: { reconRoomId?: string | null; docRoomId?: string | null }) {
  const { data, isLoading } = useQuery({ queryKey: ["presenca-cadeia", reconRoomId, docRoomId], queryFn: () => carregar(reconRoomId, docRoomId), enabled: !!(reconRoomId || docRoomId) });
  const linhas = data ? montarPresenca(data) : [];
  return (
    <Card>
      <CardHeader>
        <CardTitle className="font-heading text-base font-medium">Presença na cadeia</CardTitle>
        <p className="text-xs text-muted-foreground">Feita: entregou. Reserva: fez com um paciente do sistema porque faltou à etapa anterior. Pendente: está na sala e ainda não entregou. Faltou: não está na sala da etapa. Etapa sem sala ligada fica em branco.</p>
      </CardHeader>
      <CardContent>
        {isLoading ? <p className="text-sm text-muted-foreground">Carregando…</p> : linhas.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum aluno encontrado.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-b text-left text-xs text-muted-foreground"><th className="py-2 pr-3 font-medium">Aluno</th>{ETAPAS_CADEIA.map((e) => <th key={e} className="px-2 py-2 font-medium">{e}</th>)}</tr></thead>
              <tbody>
                {linhas.map((l) => (
                  <tr key={l.chave} className="border-b last:border-0">
                    <td className="py-2 pr-3">{l.nome}</td>
                    {l.etapas.map((s, i) => <td key={i} className="px-2 py-2">{s ? <Badge variant={ROTULO[s].variante}>{ROTULO[s].texto}</Badge> : <span className="text-muted-foreground">·</span>}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
