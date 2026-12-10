import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

async function chamarVinheta(body: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke("pesquisa-vinheta", { body });
  if (error) {
    let msg = error.message;
    try { const j = await (error as any).context?.json?.(); if (j?.error) msg = j.error; } catch { /* sem corpo */ }
    throw new Error(msg);
  }
  if (data?.error) throw new Error(data.error);
  return data;
}

const MODELO = {
  title: "Caso de ética profissional",
  scenario: "",
  question: "O que você faria?",
  options: ["", ""],
  justification_prompt: "Explique por que você decidiu assim: quais valores ou deveres estão em conflito, o que do caso pesou na sua decisão e por que você não escolheu a melhor alternativa que rejeitou.",
};

/** Vinheta ética antes e depois (estudo E6, Júri): caso, código por turma, liberação do "depois", correção por IA e fila cega do docente. */
export function VinhetaCard({ projectId, rascunho, encerrado }: { projectId: string; rascunho: boolean; encerrado: boolean }) {
  const [d, setD] = useState<any | null>(null);
  const [form, setForm] = useState<any>(MODELO);
  const [editando, setEditando] = useState<"A" | "B" | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [provedor2, setProvedor2] = useState<"anthropic" | "google">("google");
  const [fila, setFila] = useState<any | null>(null);
  const [notas, setNotas] = useState<Record<string, string>>({});

  const carregar = useCallback(async () => {
    try {
      const r = await chamarVinheta({ action: "obter", project_id: projectId });
      setD(r);
    } catch (e: any) { toast.error(e.message); }
  }, [projectId]);
  useEffect(() => { carregar(); }, [carregar]);

  const agir = async (corpo: Record<string, unknown>, ok?: string) => {
    setOcupado(true);
    try { const r = await chamarVinheta({ project_id: projectId, ...corpo }); if (ok) toast.success(ok); await carregar(); return r; }
    catch (e: any) { toast.error(e.message); }
    finally { setOcupado(false); }
  };

  const editar = (slot: "A" | "B") => {
    const v = (d?.vinhetas || []).find((x: any) => x.slot === slot);
    setForm(v ? { title: v.title, scenario: v.scenario, question: v.question, options: v.options.map((o: any) => o.text), justification_prompt: v.justification_prompt } : MODELO);
    setEditando(slot);
  };
  const salvar = async () => { const r = await agir({ action: "salvar", slot: editando, ...form }, `Vinheta ${editando} salva.`); if (r) setEditando(null); };
  // Prazo em horário local do navegador; vazio remove o prazo.
  const paraLocal = (iso: string | null) => { if (!iso) return ""; const t = new Date(iso); const p = (n: number) => String(n).padStart(2, "0"); return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}T${p(t.getHours())}:${p(t.getMinutes())}`; };
  const gravarPrazo = (classId: string, campo: "pre_prazo" | "pos_prazo", valor: string) =>
    agir({ action: "turma_config", class_id: classId, [campo]: valor ? new Date(valor).toISOString() : null }, "Prazo salvo.");
  const lembrar = async (classId: string, moment: "pre" | "pos") => {
    const sim = await agir({ action: "lembrete", class_id: classId, moment, simular: true });
    if (!sim) return;
    if (sim.enviaria === 0) { toast.info("Ninguém para avisar: todos já responderam, recusaram ou receberam aviso nas últimas 20 horas."); return; }
    if (!window.confirm(`Enviar o lembrete a ${sim.enviaria} aluno(s) que ainda não responderam esta etapa?`)) return;
    const r = await agir({ action: "lembrete", class_id: classId, moment, site_url: window.location.origin });
    if (r) toast[r.erros?.length ? "error" : "success"](`${r.enviados} e-mail(s) enviado(s)${r.erros?.length ? `, ${r.erros.length} com erro: ${r.erros[0]}` : ""}.`);
  };
  const pontuar = async (modo: "ia" | "ia2") => {
    const r = await agir({ action: "pontuar", modo, provedor: provedor2, limite: 20 });
    if (r) toast[r.erros?.length ? "error" : "success"](`${r.feitos} corrigidas${r.erros?.length ? `, ${r.erros.length} com erro: ${r.erros[0]}` : ""}. Restam ${r.restantes}.`);
  };
  const abrirFila = async () => { const r = await agir({ action: "fila_docente" }); if (r) { setFila(r); setNotas({}); } };
  const gravarNota = async (id: string) => {
    const criterios: Record<string, number> = {};
    for (const c of fila.rubrica) criterios[c.id] = Number(notas[`${id}:${c.id}`]);
    const r = await agir({ action: "nota_docente", response_id: id, criterios }, "Nota gravada.");
    if (r) { const nova = await chamarVinheta({ project_id: projectId, action: "fila_docente" }); setFila(nova); }
  };

  const link = `${window.location.origin}/pesquisa-vinheta`;
  const respostas = d?.total ?? 0;

  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Vinheta ética antes e depois (estudo do Júri)</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <p className="text-xs text-muted-foreground">
          Duas vinhetas equivalentes (A e B), respondidas em casa antes e depois do Júri, cada aluno em ordem cruzada (metade responde A antes e B depois, a outra metade o inverso; a ordem sai de um hash do e-mail). Não há turma de comparação: o estudo é um antes e depois no mesmo grupo e não prova que o Júri causou a mudança. Cada turma recebe um código; o aluno entra em <span className="font-mono">{link}</span> com o código e o e-mail. A IA e o docente pontuam sem saber o momento. A rubrica é do projeto e não tem validação psicométrica: a validade vem da concordância IA × docente. Use temas diferentes dos casos do Júri e opções todas defensáveis.
        </p>

        {!d ? <Loader2 className="h-4 w-4 animate-spin" /> : (
          <>
            {(["A", "B"] as const).map((slot) => {
              const v = (d.vinhetas || []).find((x: any) => x.slot === slot);
              if (editando === slot) return (
                <div key={slot} className="space-y-3 rounded-md border p-3">
                  <p className="text-sm font-medium">Vinheta {slot}</p>
                  <div className="space-y-1.5"><Label htmlFor="vg-t">Título</Label><Input id="vg-t" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></div>
                  <div className="space-y-1.5"><Label htmlFor="vg-c">Caso (um parágrafo ou dois, com os fatos e o conflito de valores)</Label><Textarea id="vg-c" rows={8} value={form.scenario} onChange={(e) => setForm({ ...form, scenario: e.target.value })} /></div>
                  <div className="space-y-1.5"><Label htmlFor="vg-q">Pergunta</Label><Input id="vg-q" value={form.question} onChange={(e) => setForm({ ...form, question: e.target.value })} /></div>
                  <div className="space-y-1.5">
                    <Label htmlFor="vg-o">Opções de decisão, uma por linha (2 a 6, todas defensáveis, sem uma "certa")</Label>
                    <Textarea id="vg-o" rows={4} value={form.options.join("\n")} onChange={(e) => setForm({ ...form, options: e.target.value.split("\n") })} />
                  </div>
                  <div className="space-y-1.5"><Label htmlFor="vg-j">Pedido de justificativa</Label><Textarea id="vg-j" rows={3} value={form.justification_prompt} onChange={(e) => setForm({ ...form, justification_prompt: e.target.value })} /></div>
                  <div className="flex gap-2">
                    <Button size="sm" disabled={ocupado} onClick={salvar}>Salvar</Button>
                    <Button size="sm" variant="outline" onClick={() => { setEditando(null); carregar(); }}>Cancelar</Button>
                  </div>
                </div>
              );
              if (!v) return !encerrado ? <Button key={slot} variant="outline" size="sm" onClick={() => editar(slot)}>Escrever a vinheta {slot}</Button> : null;
              return (
                <div key={slot} className="space-y-1 rounded-md border p-3 text-sm">
                  <p className="font-medium">Vinheta {slot}: {v.title}</p>
                  <p className="whitespace-pre-wrap text-muted-foreground">{v.scenario}</p>
                  <p className="pt-1 font-medium">{v.question}</p>
                  <ul className="list-disc pl-5 text-muted-foreground">{v.options.map((o: any) => <li key={o.id}>{o.text}</li>)}</ul>
                  {respostas === 0 && !encerrado && <Button variant="ghost" size="sm" onClick={() => editar(slot)}>Editar</Button>}
                  {respostas > 0 && <p className="text-xs text-muted-foreground">Já há respostas no projeto: não pode mais ser alterada.</p>}
                </div>
              );
            })}

            {(d.vinhetas || []).length > 0 && (d.turmas || []).length > 0 && (
              <div className="space-y-2">
                <p className="text-sm font-medium">Turmas</p>
                {(d.turmas as any[]).map((t) => (
                  <div key={t.class_id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-2.5 text-sm">
                    <div className="min-w-0">
                      <p className="font-medium">{t.nome}{t.condicao ? ` · ${t.condicao}` : ""}</p>
                      <p className="text-xs text-muted-foreground">
                        Antes: {t.pre} respostas{t.media_ia_pre != null ? ` (média IA ${t.media_ia_pre})` : ""} · Depois: {t.pos}{t.media_ia_pos != null ? ` (média IA ${t.media_ia_pos})` : ""}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      {t.codigo ? <span className="rounded bg-muted px-2 py-1 font-mono text-sm">{t.codigo}</span> : (
                        <Button size="sm" variant="outline" disabled={ocupado || !rascunho} onClick={() => agir({ action: "turma_config", class_id: t.class_id, gerar_codigo: true }, "Código gerado.")}>Gerar código</Button>
                      )}
                      {t.codigo && (
                        <label className="flex items-center gap-1.5 text-xs"><Switch checked={t.pos_aberta} disabled={ocupado || encerrado || d.vinhetas.length < 2} onCheckedChange={(c) => agir({ action: "turma_config", class_id: t.class_id, pos_aberta: c })} />Liberar o "depois"</label>
                      )}
                    </div>
                    {t.codigo && (
                      <div className="grid w-full gap-2 sm:grid-cols-2">
                        {([["pre", "Antes", t.pre_prazo, t.lembretes_pre], ["pos", "Depois", t.pos_prazo, t.lembretes_pos]] as const).map(([m, rotulo, prazo, nLemb]) => (
                          <div key={m} className="space-y-1 rounded border p-2">
                            <Label htmlFor={`pz-${t.class_id}-${m}`} className="text-xs">Prazo do "{rotulo}" (vazio = sem prazo)</Label>
                            <Input id={`pz-${t.class_id}-${m}`} type="datetime-local" defaultValue={paraLocal(prazo)} disabled={ocupado || encerrado} onBlur={(e) => { if (e.target.value !== paraLocal(prazo)) gravarPrazo(t.class_id, m === "pre" ? "pre_prazo" : "pos_prazo", e.target.value); }} />
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs text-muted-foreground">{nLemb} aluno(s) já avisado(s)</span>
                              <Button size="sm" variant="outline" disabled={ocupado || encerrado || !prazo || (m === "pos" && !t.pos_aberta)} onClick={() => lembrar(t.class_id, m)}>Enviar lembrete</Button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
                {!rascunho && <p className="text-xs text-muted-foreground">O código só pode ser gerado com o projeto em rascunho, antes de publicar o termo, para o termo descrever a vinheta.</p>}
              </div>
            )}

            {(d.vinhetas || []).length > 0 && respostas > 0 && (
              <div className="space-y-3 rounded-md border border-dashed p-3">
                <p className="text-sm font-medium">Pontuação</p>
                <p className="text-xs text-muted-foreground">
                  {respostas} respostas de quem aceitou · {d.com_ia} com nota da IA · subamostra cega do docente: {d.subamostra_feita} de {d.subamostra}. Cada correção é uma chamada paga ao provedor; vão até 20 por clique.
                </p>
                <div className="flex flex-wrap items-end gap-2">
                  <Button size="sm" disabled={ocupado || d.com_ia >= respostas} onClick={() => pontuar("ia")}>{ocupado && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}Corrigir com IA</Button>
                  <div className="space-y-1"><Label className="text-xs">Segundo juiz</Label>
                    <Select value={provedor2} onValueChange={(v) => setProvedor2(v as any)}>
                      <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
                      <SelectContent><SelectItem value="google">Gemini (Google)</SelectItem><SelectItem value="anthropic">Claude (Anthropic)</SelectItem></SelectContent>
                    </Select>
                  </div>
                  <Button size="sm" variant="outline" disabled={ocupado || d.com_ia === 0} onClick={() => pontuar("ia2")}>Rodar segundo juiz</Button>
                  <Button size="sm" variant="outline" disabled={ocupado || d.subamostra === 0} onClick={abrirFila}>Pontuar a subamostra (docente)</Button>
                </div>
                <p className="text-xs text-muted-foreground">O segundo juiz precisa ser de provedor diferente da primeira correção; se cair no mesmo, a função não grava.</p>
              </div>
            )}

            {fila && (
              <div className="space-y-3 rounded-md border p-3">
                <p className="text-sm font-medium">Fila cega do docente ({fila.fila.length} nesta rodada)</p>
                {fila.fila.length === 0 && <p className="text-sm text-muted-foreground">Nada pendente na subamostra.</p>}
                {fila.fila.map((it: any) => {
                  const completo = fila.rubrica.every((c: any) => notas[`${it.id}:${c.id}`] !== undefined && notas[`${it.id}:${c.id}`] !== "");
                  return (
                    <div key={it.id} className="space-y-2 rounded-md border p-3">
                      {it.caso && <p className="whitespace-pre-wrap rounded bg-muted/30 p-2 text-xs"><b>Caso:</b> {it.caso.scenario}{"\n\n"}<b>Pergunta:</b> {it.caso.question}</p>}
                      <p className="text-sm"><b>Decisão:</b> {it.decisao}</p>
                      <p className="whitespace-pre-wrap text-sm">{it.justificativa}</p>
                      <div className="grid gap-2 sm:grid-cols-5">
                        {fila.rubrica.map((c: any) => (
                          <div key={c.id} className="space-y-1">
                            <Label htmlFor={`n-${it.id}-${c.id}`} className="text-xs" title={c.descricao}>{c.label} (peso {c.weight})</Label>
                            <Input id={`n-${it.id}-${c.id}`} type="number" min={0} max={10} step={0.5} value={notas[`${it.id}:${c.id}`] ?? ""} onChange={(e) => setNotas({ ...notas, [`${it.id}:${c.id}`]: e.target.value })} />
                          </div>
                        ))}
                      </div>
                      <Button size="sm" disabled={ocupado || !completo} onClick={() => gravarNota(it.id)}>Gravar nota</Button>
                    </div>
                  );
                })}
                <p className="text-xs text-muted-foreground">Notas de 0 a 10 por critério (0 a 2 ausente, 3 a 5 parcial, 6 a 8 adequado, 9 a 10 excelente). Passe o mouse sobre o critério para ver a descrição. Você não vê a nota da IA, o momento nem a turma.</p>
                <Button size="sm" variant="outline" onClick={() => setFila(null)}>Fechar</Button>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
