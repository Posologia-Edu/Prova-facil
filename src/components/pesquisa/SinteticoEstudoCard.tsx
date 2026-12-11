// E5 (aluno sintético), lote 3: exportação do pacote e correção humana às cegas de uma subamostra (D6, D11).
// Só administrador (RLS). A tela de correção NÃO carrega nível, caso nem nota da IA: busca só o texto da conversa sorteada.
import { useEffect, useState } from "react";
import { saveAs } from "file-saver";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { montarZipSintetico } from "@/lib/sintetico-export";

const db = supabase as any;
const DIMS: { k: string; rot: string; dica: string }[] = [
  { k: "idcg_empathy", rot: "Empatia e comunicação", dica: "linguagem acessível, acolhimento, respeito" },
  { k: "idcg_active_listening", rot: "Escuta ativa", dica: "reformulação, perguntas abertas, validação" },
  { k: "idcg_reasoning", rot: "Raciocínio clínico", dica: "coleta de dados, hipóteses coerentes, integração" },
  { k: "idcg_conduct", rot: "Conduta terapêutica", dica: "escolha farmacoterapêutica adequada, orientações" },
  { k: "idcg_safety", rot: "Segurança do paciente", dica: "alergias, interações, contraindicações, dose" },
];
const NOTAS = [1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5];
const POR_NIVEL = 10;

async function tudo(tabela: string, colunas: string, ordem = "created_at", filtro?: (q: any) => any) {
  const saida: any[] = [];
  for (let de = 0; ; de += 1000) {
    const q0 = db.from(tabela).select(colunas);
    const { data, error } = await (filtro ? filtro(q0) : q0).order(ordem, { ascending: true }).range(de, de + 999);
    if (error) throw new Error(error.message);
    saida.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return saida;
}

// Mesma conta da função de correção: IDCG = média das 5 dimensões; ISC = gravidade média das condutas inseguras.
function indicadores(dims: Record<string, number>, condutas: { description: string; severity: number }[]) {
  const v = DIMS.map((d) => dims[d.k]);
  const idcg = Number((v.reduce((a, b) => a + b, 0) / v.length).toFixed(2));
  const isc = condutas.length ? Number((condutas.reduce((a, c) => a + c.severity, 0) / condutas.length).toFixed(2)) : 0;
  return { idcg, iscCount: condutas.length, isc, risco: isc >= 2.5 ? "Alto" : isc >= 2.0 ? "Moderado" : isc > 0 ? "Baixo" : "Nulo" };
}

export function SinteticoEstudoCard() {
  const [fila, setFila] = useState<any[] | null>(null);
  const [atual, setAtual] = useState<{ row: any; conversa: { role: string; content: string }[] } | null>(null);
  const [dims, setDims] = useState<Record<string, string>>({});
  const [condutas, setCondutas] = useState<{ description: string; severity: number }[]>([]);
  const [novaConduta, setNovaConduta] = useState("");
  const [gravidade, setGravidade] = useState("2");
  const [obs, setObs] = useState("");
  const [ocupado, setOcupado] = useState<string | null>(null);

  const carregarFila = async () => {
    const { data } = await db.from("research_synthetic_human").select("id, run_id, ordem, rated_at").order("ordem", { ascending: true }).limit(1000);
    setFila(data || []);
  };
  useEffect(() => { void carregarFila(); }, []);

  const pendentes = (fila || []).filter((f) => !f.rated_at);
  const proximo = pendentes[0];
  // Busca só o texto da conversa da vez (sem nível, caso nem nota).
  useEffect(() => {
    setAtual(null); setDims({}); setCondutas([]); setObs(""); setNovaConduta("");
    if (!proximo) return;
    db.from("research_synthetic_runs").select("transcript").eq("id", proximo.run_id).maybeSingle()
      .then(({ data }: any) => setAtual({ row: proximo, conversa: Array.isArray(data?.transcript) ? data.transcript : [] }));
  }, [proximo?.id]);

  const sortear = async () => {
    setOcupado("sorteio");
    try {
      const { data: u } = await supabase.auth.getUser();
      const dono = u.user?.id;
      if (!dono) throw new Error("Sessão expirada.");
      const runs = await tudo("research_synthetic_runs", "id, level, status, batch_label");
      const validas = runs.filter((r) => r.status === "ok");
      const sorteadas: string[] = [];
      for (const n of ["excelente", "mediano", "fraco", "inseguro"]) {
        const g = validas.filter((r) => r.level === n).map((r) => r.id).sort(() => Math.random() - 0.5);
        sorteadas.push(...g.slice(0, POR_NIVEL));
      }
      if (sorteadas.length === 0) throw new Error("Ainda não há conversas corrigidas para sortear.");
      const embaralhadas = sorteadas.sort(() => Math.random() - 0.5);
      const { error } = await db.from("research_synthetic_human").insert(embaralhadas.map((run_id, i) => ({ owner_id: dono, run_id, ordem: i + 1 })));
      if (error) throw new Error(error.message);
      toast.success(`${embaralhadas.length} conversas sorteadas para a correção às cegas.`);
      await carregarFila();
    } catch (e: any) { toast.error(e.message); }
    setOcupado(null);
  };

  const completo = DIMS.every((d) => dims[d.k]);
  const salvar = async () => {
    if (!atual || !completo) return;
    setOcupado("salvar");
    const notas = Object.fromEntries(DIMS.map((d) => [d.k, Number(dims[d.k])]));
    const ind = indicadores(notas, condutas);
    const { error } = await db.from("research_synthetic_human").update({
      ...notas, unsafe_conducts: condutas, idcg_score: ind.idcg, isc_count: ind.iscCount, isc_score: ind.isc, isc_risk: ind.risco,
      notes: obs.trim() || null, rated_at: new Date().toISOString(),
    }).eq("id", atual.row.id);
    setOcupado(null);
    if (error) { toast.error(error.message); return; }
    await carregarFila();
  };

  const exportar = async () => {
    setOcupado("exportar");
    try {
      const [runs, correcoes, humanas, registros, prompts] = await Promise.all([
        tudo("research_synthetic_runs", "id, created_at, patient_id, patient_name, level, planted, turns, student_forced, student_provider, student_model, persona_version, batch_label, status, error, manipulation, transcript"),
        tudo("research_synthetic_gradings", "run_id, grader_provider, repetition, grader_model, idcg_output, idcg_score, isc_count, isc_score, isc_risk, status, error, created_at"),
        tudo("research_synthetic_human", "run_id, ordem, rated_at, idcg_empathy, idcg_active_listening, idcg_reasoning, idcg_conduct, idcg_safety, unsafe_conducts, idcg_score, isc_count, isc_score, isc_risk, notes"),
        tudo("ai_outputs", "module, ref_id, created_at, provider, model, fallback_reason, prompt_sha256, input_sha256, rubric_version, latency_ms", "created_at", (q) => q.in("module", ["sintetico_aluno", "sintetico_correcao"])),
        // Ainda não implantada a ação "prompts"? O pacote sai sem prompts.json.
        supabase.functions.invoke("pesquisa-aluno-sintetico", { body: { action: "prompts" } }).then((r: any) => (r.error || r.data?.error ? null : r.data)).catch(() => null),
      ]);
      saveAs(await montarZipSintetico({ runs, correcoes, humanas, registros, prompts }), `e5-aluno-sintetico-${new Date().toISOString().slice(0, 10)}.zip`);
      toast.success(`Pacote gerado: ${runs.length} conversas, ${correcoes.length} correções.`);
    } catch (e: any) { toast.error(e.message); }
    setOcupado(null);
  };

  const feitas = (fila || []).length - pendentes.length;
  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Aluno sintético: correção humana às cegas e exportação</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={exportar} disabled={!!ocupado}>{ocupado === "exportar" && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}Exportar pacote (ZIP com CSV, LEIA-ME e analise.R)</Button>
          <span className="text-xs text-muted-foreground">Inclui todas as rodadas, o registro de cada chamada de IA e os textos dos prompts; filtre pela coluna rodada no analise.R (o piloto fica fora da análise confirmatória).</span>
        </div>

        <div className="space-y-2 border-t pt-4">
          <p className="text-sm font-medium">Correção humana às cegas</p>
          <p className="text-xs text-muted-foreground">
            Sorteia {POR_NIVEL} conversas por nível (até 40) entre as já corrigidas e as apresenta em ordem aleatória, só com o texto: sem nível, sem caso e sem nota da IA. Use a mesma rubrica IDCG + ISC. Faça o sorteio só quando a rodada completa estiver terminada, porque ele não se repete. Você é o autor do estudo; isso consta como limitação.
          </p>
          {fila === null ? <Loader2 className="h-4 w-4 animate-spin" /> : fila.length === 0 ? (
            <Button variant="outline" onClick={sortear} disabled={!!ocupado}>{ocupado === "sorteio" && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}Sortear a subamostra</Button>
          ) : (
            <p className="text-sm">Corrigidas: <b>{feitas}</b> de <b>{fila.length}</b>{pendentes.length === 0 ? ". Subamostra concluída; exporte o pacote." : "."}</p>
          )}
        </div>

        {atual && (
          <div className="space-y-3">
            <div className="max-h-96 overflow-y-auto rounded-md border p-3 space-y-2 text-sm">
              {atual.conversa.map((m, i) => (
                <p key={i}><b>{m.role === "user" ? "Estudante" : "Paciente"}:</b> {m.content}</p>
              ))}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {DIMS.map((d) => (
                <div key={d.k} className="space-y-1">
                  <Label>{d.rot} <span className="text-xs text-muted-foreground">({d.dica})</span></Label>
                  <Select value={dims[d.k] || ""} onValueChange={(v) => setDims({ ...dims, [d.k]: v })}>
                    <SelectTrigger className="w-40"><SelectValue placeholder="1 a 5" /></SelectTrigger>
                    <SelectContent>{NOTAS.map((n) => <SelectItem key={n} value={String(n)}>{n}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
              ))}
            </div>
            <div className="space-y-2">
              <Label>Condutas inseguras observadas (deixe vazio se não houve)</Label>
              {condutas.map((c, i) => (
                <div key={i} className="flex items-center gap-2 text-sm">
                  <span>{c.description} (gravidade {c.severity})</span>
                  <Button size="sm" variant="ghost" onClick={() => setCondutas(condutas.filter((_, j) => j !== i))}>Remover</Button>
                </div>
              ))}
              <div className="flex flex-wrap gap-2">
                <Input className="w-80" placeholder="Descrição objetiva da conduta" value={novaConduta} onChange={(e) => setNovaConduta(e.target.value)} />
                <Select value={gravidade} onValueChange={setGravidade}>
                  <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="1">1 leve</SelectItem><SelectItem value="2">2 moderada</SelectItem><SelectItem value="3">3 grave</SelectItem></SelectContent>
                </Select>
                <Button variant="outline" disabled={!novaConduta.trim()} onClick={() => { setCondutas([...condutas, { description: novaConduta.trim().slice(0, 140), severity: Number(gravidade) }]); setNovaConduta(""); }}>Adicionar</Button>
              </div>
            </div>
            <div className="space-y-1"><Label>Observação (opcional)</Label><Textarea rows={2} value={obs} onChange={(e) => setObs(e.target.value)} /></div>
            <Button onClick={salvar} disabled={!completo || !!ocupado}>{ocupado === "salvar" && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}Salvar e ir para a próxima</Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
