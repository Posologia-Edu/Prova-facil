import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { StatusBadge } from "@/components/ui/status-badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ArrowLeft, FlaskConical, Loader2, Plus, ShieldAlert, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { saveAs } from "file-saver";
import { montarZip, type ExportResposta } from "@/lib/pesquisa-export";
import { concordancia, fmt, icBootstrap, type ParNotas } from "@/lib/pesquisa-concordancia";
import { rascunhoMetodos } from "@/lib/pesquisa-metodos";
import { VinhetaCard } from "@/components/pesquisa/VinhetaCard";
import { SinteticoEstudoCard } from "@/components/pesquisa/SinteticoEstudoCard";

const MODULOS: Record<string, string> = {
  vp: "Paciente Virtual", anamnese: "Anamnese", soap: "SOAP", recon: "Reconciliação", doc: "Documentação", juri: "Júri Simulado", osce: "OSCE", prova: "Provas",
};
const SITUACAO: Record<string, { texto: string; tom: "neutral" | "ok" | "warn" }> = {
  rascunho: { texto: "Rascunho", tom: "warn" }, ativo: { texto: "Coletando", tom: "ok" }, encerrado: { texto: "Encerrado", tom: "neutral" },
};
const DECISAO: Record<string, { texto: string; tom: "neutral" | "ok" | "warn" | "bad" }> = {
  aceito: { texto: "Aceitou", tom: "ok" }, recusado: { texto: "Recusou", tom: "bad" }, revogado: { texto: "Revogou", tom: "bad" }, pendente: { texto: "Sem resposta", tom: "warn" },
};

async function chamar(body: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke("pesquisa-admin", { body });
  if (error) {
    let msg = error.message;
    try { const j = await (error as any).context?.json?.(); if (j?.error) msg = j.error; } catch { /* sem corpo */ }
    throw new Error(msg);
  }
  if (data?.error) throw new Error(data.error);
  return data;
}

export default function PesquisaProjetos() {
  const [lista, setLista] = useState<any[] | null>(null);
  const [chave, setChave] = useState<{ ok: boolean; motivo?: string } | null>(null);
  const [selecionado, setSelecionado] = useState<string | null>(null);
  const [novo, setNovo] = useState(false);
  const [titulo, setTitulo] = useState("");
  const [descricao, setDescricao] = useState("");
  const [criando, setCriando] = useState(false);

  const carregar = useCallback(async () => {
    try {
      const d = await chamar({ action: "listar" });
      setLista(d.projetos || []);
    } catch (e: any) { toast.error(e.message || "Não foi possível carregar os projetos."); setLista([]); }
  }, []);

  useEffect(() => {
    void carregar();
    chamar({ action: "verificar_chave" }).then((d) => setChave({ ok: !!d.ok, motivo: d.motivo })).catch(() => setChave({ ok: false, motivo: "Não foi possível conferir o segredo." }));
  }, [carregar]);

  const criar = async () => {
    setCriando(true);
    try {
      const d = await chamar({ action: "criar", title: titulo, description: descricao });
      setNovo(false); setTitulo(""); setDescricao("");
      await carregar();
      setSelecionado(d.projeto.id);
    } catch (e: any) { toast.error(e.message); }
    setCriando(false);
  };

  if (selecionado) return <Projeto id={selecionado} voltar={() => { setSelecionado(null); void carregar(); }} />;

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-6">
      <PageHeader
        eyebrow="Pesquisa"
        title="Projetos de pesquisa"
        description="Cada projeto tem o parecer do CEP, as turmas e módulos incluídos e o termo de consentimento. Só entram nos dados as atividades de quem aceitou, a partir da aprovação."
        actions={<Button onClick={() => setNovo(true)}><Plus className="h-4 w-4" />Novo projeto</Button>}
      />

      {chave && !chave.ok && (
        <div className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning/10 p-3 text-sm">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{chave.motivo} Sem a chave não é possível ativar projetos nem gerar os códigos dos alunos.</span>
        </div>
      )}

      {lista === null ? (
        <div className="flex justify-center p-10"><Loader2 className="h-6 w-6 animate-spin" /></div>
      ) : lista.length === 0 ? (
        <Card><CardContent className="p-8 text-center text-sm text-muted-foreground">Nenhum projeto ainda. Crie o primeiro com "Novo projeto".</CardContent></Card>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {lista.map((p) => (
            <Card key={p.id} className="cursor-pointer transition-colors hover:bg-muted/40" onClick={() => setSelecionado(p.id)}>
              <CardHeader className="pb-2">
                <div className="flex items-start justify-between gap-2">
                  <CardTitle className="text-base">{p.title}</CardTitle>
                  <StatusBadge tone={SITUACAO[p.status]?.tom}>{SITUACAO[p.status]?.texto}</StatusBadge>
                </div>
              </CardHeader>
              <CardContent className="space-y-1 text-sm text-muted-foreground">
                <p>{p.turmas} turma(s) · termo {p.termo_vigente ? `v${p.termo_vigente.version}` : "não publicado"}</p>
                <p>Aceitaram {p.contagem?.aceito ?? 0} · recusaram {(p.contagem?.recusado ?? 0) + (p.contagem?.revogado ?? 0)} · sem resposta {p.contagem?.pendente ?? 0}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <SinteticoCard />
      <SinteticoEstudoCard />

      <Dialog open={novo} onOpenChange={setNovo}>
        <DialogContent>
          <DialogHeader><DialogTitle>Novo projeto de pesquisa</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5"><Label htmlFor="pj-titulo">Título</Label><Input id="pj-titulo" value={titulo} onChange={(e) => setTitulo(e.target.value)} /></div>
            <div className="space-y-1.5"><Label htmlFor="pj-desc">Descrição (opcional)</Label><Textarea id="pj-desc" value={descricao} onChange={(e) => setDescricao(e.target.value)} rows={3} /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setNovo(false)}>Cancelar</Button>
            <Button onClick={criar} disabled={criando || !titulo.trim()}>{criando && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}Criar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Projeto({ id, voltar }: { id: string; voltar: () => void }) {
  const [d, setD] = useState<any>(null);
  const [turmas, setTurmas] = useState<{ id: string; name: string }[]>([]);
  const [ocupado, setOcupado] = useState(false);
  const [form, setForm] = useState({ title: "", description: "", cep_number: "", cep_approved_at: "" });
  const [termo, setTermo] = useState("");
  const [novaTurma, setNovaTurma] = useState("");
  const [novosModulos, setNovosModulos] = useState<string[]>([]);
  const [condicao, setCondicao] = useState("");
  const [confirmaExcluir, setConfirmaExcluir] = useState(false);

  const carregar = useCallback(async () => {
    try {
      const r = await chamar({ action: "obter", project_id: id });
      setD(r);
      setForm({ title: r.projeto.title || "", description: r.projeto.description || "", cep_number: r.projeto.cep_number || "", cep_approved_at: r.projeto.cep_approved_at || "" });
      const rasc = (r.termos || []).find((t: any) => !t.published_at);
      setTermo((cur) => cur || rasc?.body || r.termos?.[0]?.body || "");
    } catch (e: any) { toast.error(e.message); }
  }, [id]);

  useEffect(() => {
    void carregar();
    chamar({ action: "turmas_disponiveis" }).then((r) => setTurmas(r.turmas || [])).catch(() => {});
  }, [carregar]);

  const agir = async (body: Record<string, unknown>, ok: string, recarregarTermo = false) => {
    setOcupado(true);
    try {
      await chamar({ project_id: id, ...body });
      toast.success(ok);
      if (recarregarTermo) setTermo("");
      await carregar();
    } catch (e: any) { toast.error(e.message); }
    setOcupado(false);
  };

  const excluirProjeto = async () => {
    setOcupado(true);
    try {
      await chamar({ action: "excluir", project_id: id });
      toast.success("Projeto excluído.");
      voltar();
      return;
    } catch (e: any) { toast.error(e.message); setConfirmaExcluir(false); }
    setOcupado(false);
  };

  if (!d) return <div className="flex justify-center p-10"><Loader2 className="h-6 w-6 animate-spin" /></div>;
  const p = d.projeto;
  const rascunho = p.status === "rascunho";
  const ativo = p.status === "ativo";
  const termoRascunho = (d.termos || []).find((t: any) => !t.published_at);

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-6">
      <div className="space-y-3">
        <Button variant="ghost" size="sm" className="-ml-3" onClick={voltar}><ArrowLeft className="h-4 w-4" />Projetos</Button>
        <PageHeader
          eyebrow="Pesquisa"
          title={p.title}
          description={ativo ? "Coletando: alunos que aceitaram o termo entram nos dados, a partir da data de aprovação." : rascunho ? "Rascunho: ninguém é consultado até o projeto ser ativado." : "Encerrado."}
          actions={<StatusBadge tone={SITUACAO[p.status]?.tom}>{SITUACAO[p.status]?.texto}</StatusBadge>}
        />
      </div>

      <Card>
        <CardHeader><CardTitle className="text-base">Dados e parecer do CEP</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5"><Label htmlFor="d-titulo">Título</Label><Input id="d-titulo" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></div>
            <div className="space-y-1.5"><Label htmlFor="d-cep">Número do parecer (CAAE)</Label><Input id="d-cep" value={form.cep_number} onChange={(e) => setForm({ ...form, cep_number: e.target.value })} /></div>
            <div className="space-y-1.5 sm:col-span-2"><Label htmlFor="d-desc">Descrição</Label><Textarea id="d-desc" rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
            <div className="space-y-1.5">
              <Label htmlFor="d-data">Data de aprovação do CEP</Label>
              <Input id="d-data" type="date" value={form.cep_approved_at} disabled={!rascunho} onChange={(e) => setForm({ ...form, cep_approved_at: e.target.value })} />
              <p className="text-xs text-muted-foreground">Atividades feitas antes desta data nunca entram no projeto. Depois de ativar, não muda.</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={ocupado} onClick={() => agir({ action: "atualizar", ...form }, "Dados salvos.")}>Salvar dados</Button>
            {rascunho && <Button disabled={ocupado} onClick={() => agir({ action: "atualizar", ...form, status: "ativo" }, "Projeto ativado. A coleta começou.")}><ShieldCheck className="h-4 w-4" />Ativar coleta</Button>}
            {ativo && <Button variant="outline" disabled={ocupado} onClick={() => agir({ action: "atualizar", status: "encerrado" }, "Projeto encerrado.")}>Encerrar projeto</Button>}
            {!confirmaExcluir
              ? <Button variant="ghost" className="ml-auto text-destructive" disabled={ocupado} onClick={() => setConfirmaExcluir(true)}>Excluir projeto</Button>
              : (
                <span className="ml-auto flex flex-wrap items-center gap-2 text-sm">
                  Excluir de vez? Só funciona se ninguém respondeu ao termo.
                  <Button variant="destructive" size="sm" disabled={ocupado} onClick={excluirProjeto}>Sim, excluir</Button>
                  <Button variant="outline" size="sm" disabled={ocupado} onClick={() => setConfirmaExcluir(false)}>Cancelar</Button>
                </span>
              )}
          </div>
          {rascunho && <p className="text-xs text-muted-foreground">Para ativar são necessários: parecer e data de aprovação, uma turma com módulo, o termo publicado e o segredo da chave.</p>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">Turmas e módulos</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <p className="text-xs text-muted-foreground">Perguntam o termo ao aluno: Paciente Virtual, Anamnese, SOAP, Reconciliação, Documentação, Júri e Provas (o termo aparece antes de a prova abrir). O OSCE ainda não pergunta.</p>
          {d.turmas.length === 0 ? <p className="text-sm text-muted-foreground">Nenhuma turma vinculada.</p> : (
            <div className="space-y-2">
              {d.turmas.map((t: any) => (
                <div key={t.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-2.5">
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{t.class_name || t.class_id}</p>
                    <p className="text-xs text-muted-foreground">{(t.modules || []).map((m: string) => MODULOS[m] || m).join(", ") || "sem módulos"}{t.condition_label ? ` · ${t.condition_label}` : ""}</p>
                  </div>
                  <Button variant="ghost" size="sm" disabled={ocupado} onClick={() => agir({ action: "turma_desvincular", class_id: t.class_id }, "Turma removida.")}>Remover</Button>
                </div>
              ))}
            </div>
          )}
          {!ativo && p.status !== "encerrado" && (
            <div className="space-y-3 rounded-md border border-dashed p-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Turma</Label>
                  <Select value={novaTurma} onValueChange={setNovaTurma}>
                    <SelectTrigger><SelectValue placeholder="Escolha a turma" /></SelectTrigger>
                    <SelectContent>{turmas.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5"><Label htmlFor="t-cond">Condição do estudo (opcional)</Label><Input id="t-cond" placeholder="ex.: controle 2026.1" value={condicao} onChange={(e) => setCondicao(e.target.value)} /></div>
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-2">
                {Object.entries(MODULOS).map(([k, v]) => (
                  <label key={k} className="flex items-center gap-1.5 text-sm">
                    <Checkbox checked={novosModulos.includes(k)} onCheckedChange={(c) => setNovosModulos(c ? [...novosModulos, k] : novosModulos.filter((x) => x !== k))} />{v}
                  </label>
                ))}
              </div>
              <Button variant="outline" size="sm" disabled={ocupado || !novaTurma || novosModulos.length === 0}
                onClick={() => agir({ action: "turma_vincular", class_id: novaTurma, modules: novosModulos, condition_label: condicao }, "Turma vinculada.")}>Vincular turma</Button>
            </div>
          )}
          {ativo && <p className="text-xs text-muted-foreground">Projeto ativo: não é possível incluir turma nem módulo, porque os alunos aceitaram um termo que descreve os módulos atuais.</p>}
        </CardContent>
      </Card>

      <ExperimentosCard experimentos={d.experimentos || []} modulosProjeto={[...new Set<string>((d.turmas || []).flatMap((t: any) => t.modules || []))]} rascunho={rascunho} onChange={carregar} projectId={id} />

      <CorretoresCard projectId={id} corretores={d.corretores || []} onChange={carregar} />

      <InstrumentosCard projectId={id} instrumentos={d.instrumentos || []} modulosProjeto={[...new Set<string>((d.turmas || []).flatMap((t: any) => t.modules || []))]} encerrado={p.status === "encerrado"} onChange={carregar} />

      {(d.turmas || []).some((t: any) => (t.modules || []).includes("juri")) && <VinhetaCard projectId={id} rascunho={rascunho} encerrado={p.status === "encerrado"} />}

      <Card>
        <CardHeader><CardTitle className="text-base">Termo de consentimento</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <p className="text-xs text-muted-foreground">
            {(d.termos || []).length === 0 ? "Nenhuma versão ainda." : `Versões: ${(d.termos as any[]).map((t) => `v${t.version}${t.published_at ? " (publicada)" : " (rascunho)"}`).join(", ")}.`}{" "}
            Depois de publicada a versão não muda: publicar uma nova faz todos os alunos responderem de novo.
          </p>
          <Textarea rows={14} value={termo} onChange={(e) => setTermo(e.target.value)} placeholder="Escreva o termo ou use o modelo." disabled={p.status === "encerrado"} />
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" disabled={ocupado} onClick={async () => { try { const r = await chamar({ action: "termo_modelo" }); setTermo(r.modelo); } catch (e: any) { toast.error(e.message); } }}>Usar o modelo</Button>
            <Button variant="outline" size="sm" disabled={ocupado || termo.trim().length < 50} onClick={() => agir({ action: "termo_salvar", body: termo }, "Rascunho salvo.")}>Salvar rascunho</Button>
            <Button size="sm" disabled={ocupado || !termoRascunho} onClick={() => agir({ action: "termo_publicar" }, "Termo publicado.", true)}>Publicar esta versão</Button>
          </div>
          <p className="text-xs text-muted-foreground">O modelo é um ponto de partida. O texto que vale é o aprovado pelo CEP.</p>
        </CardContent>
      </Card>

      {(ativo || p.status === "encerrado") && <ExportarCard projectId={id} titulo={p.title} />}

      {(ativo || p.status === "encerrado") && <ConcordanciaCard projectId={id} />}

      {(ativo || p.status === "encerrado") && <CodificacaoCard projectId={id} />}
      {(ativo || p.status === "encerrado") && (d.turmas || []).some((t: any) => (t.modules || []).includes("juri")) && <CodificacaoCard projectId={id} fonte="juri" />}
      {(ativo || p.status === "encerrado") && <MetodosCard projectId={id} />}

      <Card>
        <CardHeader><CardTitle className="text-base">Respostas dos alunos</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap gap-2 text-sm">
            {Object.entries(d.contagem || {}).map(([k, v]) => <StatusBadge key={k} tone={DECISAO[k]?.tom}>{DECISAO[k]?.texto}: {v as number}</StatusBadge>)}
          </div>
          {d.alunos?.length ? (
            <div className="max-h-80 overflow-auto rounded-md border">
              <Table>
                <TableHeader><TableRow><TableHead>Aluno</TableHead><TableHead>E-mail</TableHead><TableHead>Decisão</TableHead></TableRow></TableHeader>
                <TableBody>
                  {d.alunos.map((a: any) => (
                    <TableRow key={a.email}>
                      <TableCell>{a.name || "—"}</TableCell><TableCell className="text-xs">{a.email}</TableCell>
                      <TableCell><StatusBadge tone={DECISAO[a.decisao]?.tom}>{DECISAO[a.decisao]?.texto}</StatusBadge></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : <p className="text-sm text-muted-foreground">Os alunos das turmas vinculadas aparecem aqui depois que o termo for publicado.</p>}
        </CardContent>
      </Card>
    </div>
  );
}

// Experimentos disponíveis: correção cega ou assistida (provas e cadeia) e feedback da anamnese (qual IA escreve).
const EXPERIMENTOS: Record<string, { rotulo: string; descricao: string; correcao: boolean }> = {
  prova: { rotulo: "Provas", descricao: "Em cada resposta dissertativa, sorteia se você corrige vendo a nota da IA ou às cegas.", correcao: true },
  soap: { rotulo: "SOAP", descricao: "Em cada SOAP, sorteia se você corrige vendo a nota da IA ou às cegas.", correcao: true },
  recon: { rotulo: "Reconciliação", descricao: "Em cada reconciliação, sorteia se você corrige vendo a nota da IA ou às cegas.", correcao: true },
  doc: { rotulo: "Documentação", descricao: "Em cada documentação, sorteia se você corrige vendo a nota da IA ou às cegas.", correcao: true },
  anamnese: { rotulo: "Anamnese (feedback)", descricao: "Em cada feedback, sorteia qual IA escreve: Claude ou Gemini, sem você saber qual.", correcao: false },
};
const BRACO: Record<string, string> = { cego: "às cegas", assistido: "vendo a IA", anthropic: "Claude", google: "Gemini" };

function ExperimentosCard({ projectId, experimentos, modulosProjeto, rascunho, onChange }: {
  projectId: string; experimentos: any[]; modulosProjeto: string[]; rascunho: boolean; onChange: () => void;
}) {
  const disponiveis = Object.keys(EXPERIMENTOS).filter((m) => modulosProjeto.includes(m) && !experimentos.some((e) => e.module === m));
  const [modulo, setModulo] = useState("");
  const [bloco, setBloco] = useState("4");
  const [sub, setSub] = useState("0");
  const [ocupado, setOcupado] = useState(false);
  const alvo = modulo || disponiveis[0] || "";

  const agir = async (body: Record<string, unknown>, ok: string) => {
    setOcupado(true);
    try { await chamar({ project_id: projectId, ...body }); toast.success(ok); onChange(); } catch (e: any) { toast.error(e.message); }
    setOcupado(false);
  };

  if (!rascunho && experimentos.length === 0) return null;
  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Experimentos de correção</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        <p className="text-xs text-muted-foreground">
          O sorteio vale para a turma toda, para você não saber quem aceitou o termo. Só os dados de quem aceitou entram na pesquisa. A configuração congela quando o projeto é ativado.
        </p>
        {experimentos.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum experimento configurado.</p> : (
          <div className="space-y-2">
            {experimentos.map((e) => {
              const info = EXPERIMENTOS[e.module];
              const total = Object.values((e.sorteados || {}) as Record<string, number>).reduce((s, v) => s + v, 0);
              return (
                <div key={e.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-2.5">
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{info?.rotulo || e.module}</p>
                    <p className="text-xs text-muted-foreground">
                      Blocos de {e.block_size}{e.kind === "correcao" ? ` · subamostra comum ${e.subsample_pct}%` : ""} · {total} sorteado(s)
                      {total > 0 ? ` (${Object.entries(e.sorteados).map(([k, v]) => `${BRACO[k] || k}: ${v as number}`).join(", ")})` : ""}
                    </p>
                  </div>
                  {rascunho && <Button variant="ghost" size="sm" disabled={ocupado} onClick={() => agir({ action: "experimento_remover", experiment_id: e.id }, "Experimento removido.")}>Remover</Button>}
                </div>
              );
            })}
          </div>
        )}
        {rascunho && (
          disponiveis.length === 0
            ? <p className="text-xs text-muted-foreground">Vincule uma turma com Provas, SOAP, Reconciliação, Documentação ou Anamnese para configurar um experimento.</p>
            : (
              <div className="space-y-3 rounded-md border border-dashed p-3">
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label>Módulo</Label>
                    <Select value={alvo} onValueChange={setModulo}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>{disponiveis.map((m) => <SelectItem key={m} value={m}>{EXPERIMENTOS[m].rotulo}</SelectItem>)}</SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Tamanho do bloco</Label>
                    <Select value={bloco} onValueChange={setBloco}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>{["2", "4", "6", "8"].map((n) => <SelectItem key={n} value={n}>{n}</SelectItem>)}</SelectContent>
                    </Select>
                  </div>
                  {alvo && EXPERIMENTOS[alvo].correcao && (
                    <div className="space-y-1.5"><Label htmlFor="ex-sub">Subamostra comum (%)</Label><Input id="ex-sub" type="number" min={0} max={50} value={sub} onChange={(e) => setSub(e.target.value)} /></div>
                  )}
                </div>
                {alvo && <p className="text-xs text-muted-foreground">{EXPERIMENTOS[alvo].descricao} A cada bloco os dois braços saem em número igual.</p>}
                <Button variant="outline" size="sm" disabled={ocupado || !alvo}
                  onClick={() => agir({ action: "experimento_salvar", module: alvo, block_size: Number(bloco), subsample_pct: EXPERIMENTOS[alvo].correcao ? Number(sub) : 0 }, "Experimento configurado.")}>Adicionar experimento</Button>
              </div>
            )
        )}
      </CardContent>
    </Card>
  );
}

function CorretoresCard({ projectId, corretores, onChange }: { projectId: string; corretores: any[]; onChange: () => void }) {
  const [nome, setNome] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [novo, setNovo] = useState<string | null>(null);

  const criar = async () => {
    setOcupado(true);
    try {
      const r = await chamar({ action: "corretor_criar", project_id: projectId, label: nome });
      setNovo(`${window.location.origin}/corretor/${r.token}`);
      setNome("");
      onChange();
    } catch (e: any) { toast.error(e.message); }
    setOcupado(false);
  };
  const revogar = async (cid: string) => {
    setOcupado(true);
    try { await chamar({ action: "corretor_revogar", project_id: projectId, corretor_id: cid }); toast.success("Link revogado."); onChange(); } catch (e: any) { toast.error(e.message); }
    setOcupado(false);
  };

  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Segunda corretora (link pessoal)</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        <p className="text-xs text-muted-foreground">
          Quem tem o link trabalha às cegas, sem login, só com alunos que aceitaram o termo: corrige as dissertativas da subamostra comum das provas e avalia, sem saber qual IA escreveu, o texto bruto do feedback da anamnese (até 30 por turma, a mesma amostra para todos os links). Não vê nome nem nota de ninguém e não altera nada real. Para a avaliação em dupla, gere dois links. O link aparece uma única vez.
        </p>
        {corretores.map((c) => (
          <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-2.5 text-sm">
            <span>{c.label}{c.revoked_at ? " (revogado)" : ""}<span className="ml-2 text-xs text-muted-foreground">{c.last_used_at ? `último acesso ${new Date(c.last_used_at).toLocaleString("pt-BR")}` : "nunca acessou"}</span></span>
            {!c.revoked_at && <Button variant="ghost" size="sm" disabled={ocupado} onClick={() => revogar(c.id)}>Revogar</Button>}
          </div>
        ))}
        {novo && (
          <div className="space-y-1 rounded-md border border-dashed p-3">
            <p className="text-xs font-medium">Copie e envie agora. Não será mostrado de novo:</p>
            <Input readOnly value={novo} onFocus={(e) => e.currentTarget.select()} />
          </div>
        )}
        <div className="flex gap-2">
          <Input placeholder="Nome de referência (só você vê)" value={nome} onChange={(e) => setNome(e.target.value)} />
          <Button variant="outline" size="sm" disabled={ocupado || !nome.trim()} onClick={criar}>Gerar link</Button>
        </div>
      </CardContent>
    </Card>
  );
}

const MODULOS_INSTR = ["vp", "anamnese", "soap", "recon", "doc", "juri"];

function InstrumentosCard({ projectId, instrumentos, modulosProjeto, encerrado, onChange }: {
  projectId: string; instrumentos: any[]; modulosProjeto: string[]; encerrado: boolean; onChange: () => void;
}) {
  const [modelos, setModelos] = useState<any[]>([]);
  const [edit, setEdit] = useState<any | null>(null);
  const [itensTxt, setItensTxt] = useState("");
  const [salvando, setSalvando] = useState(false);

  useEffect(() => { chamar({ action: "instrumento_modelos" }).then((r) => setModelos(r.modelos || [])).catch(() => {}); }, []);

  const abrir = (m: any) => {
    setEdit({
      key: m.key, title: m.title, instructions: m.instructions || "", module: modulosProjeto.find((x) => MODULOS_INSTR.includes(x)) || "vp",
      moments: ["pre", "pos"], scale_min: m.scale_min, scale_max: m.scale_max,
      lab_min: m.scale_labels?.[String(m.scale_min)] || "", lab_max: m.scale_labels?.[String(m.scale_max)] || "",
      source: m.source || "", nota: m.nota || "", validated: m.validated,
    });
    setItensTxt((m.items || []).map((i: any) => `${i.reverse ? "!" : ""}${i.text}`).join("\n"));
  };

  const editar = (i: any) => {
    setEdit({
      key: i.key, title: i.title, instructions: i.instructions || "", module: i.module, moments: i.moments || [],
      scale_min: i.scale_min, scale_max: i.scale_max, lab_min: i.scale_labels?.[String(i.scale_min)] || "", lab_max: i.scale_labels?.[String(i.scale_max)] || "",
      source: i.source || "", nota: "", validated: i.validated, travado: (i.respostas?.pre || 0) + (i.respostas?.pos || 0) > 0,
    });
    setItensTxt((i.items || []).map((x: any) => `${x.reverse ? "!" : ""}${x.text}`).join("\n"));
  };

  const salvar = async () => {
    if (!edit) return;
    setSalvando(true);
    try {
      const items = itensTxt.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => (l.startsWith("!") ? { text: l.slice(1).trim(), reverse: true } : { text: l, reverse: false }));
      const labels: Record<string, string> = {};
      if (edit.lab_min) labels[String(edit.scale_min)] = edit.lab_min;
      if (edit.lab_max) labels[String(edit.scale_max)] = edit.lab_max;
      await chamar({
        action: "instrumento_salvar", project_id: projectId, key: edit.key, title: edit.title, instructions: edit.instructions, module: edit.module,
        moments: edit.moments, scale_min: Number(edit.scale_min), scale_max: Number(edit.scale_max), scale_labels: labels, items, source: edit.source,
      });
      toast.success("Instrumento salvo.");
      setEdit(null);
      onChange();
    } catch (e: any) { toast.error(e.message); }
    setSalvando(false);
  };

  const remover = async (id: string) => {
    try { await chamar({ action: "instrumento_remover", project_id: projectId, instrument_id: id }); toast.success("Instrumento removido."); onChange(); }
    catch (e: any) { toast.error(e.message); }
  };

  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Instrumentos antes e depois</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        <p className="text-xs text-muted-foreground">
          Escalas de resposta numérica que o aluno que aceitou responde dentro da sala: antes de começar e depois de concluir a atividade do módulo. Só a escala marcada como validada tem referência conferida na literatura; o resto é instrumento do projeto.
        </p>
        {instrumentos.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum instrumento neste projeto.</p> : (
          <div className="space-y-2">
            {instrumentos.map((i) => {
              const total = (i.respostas?.pre || 0) + (i.respostas?.pos || 0);
              return (
                <div key={i.id} className="rounded-md border p-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-medium">{i.title}</p>
                      <p className="text-xs text-muted-foreground">
                        {MODULOS[i.module] || i.module} · {(i.moments || []).map((m: string) => (m === "pre" ? "antes" : "depois")).join(" e ")} · {i.items?.length || 0} afirmações · respostas: {i.respostas?.pre || 0} antes, {i.respostas?.pos || 0} depois
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusBadge tone={i.validated ? "ok" : "neutral"}>{i.validated ? "Validada" : "Do projeto"}</StatusBadge>
                      <Button variant="ghost" size="sm" onClick={() => editar(i)}>{total > 0 ? "Ver" : "Editar"}</Button>
                      {total === 0 && !encerrado && <Button variant="ghost" size="sm" onClick={() => remover(i.id)}>Remover</Button>}
                    </div>
                  </div>
                  {i.source && <p className="mt-1 text-xs text-muted-foreground">Referência: {i.source}</p>}
                </div>
              );
            })}
          </div>
        )}
        {!encerrado && (
          <div className="flex flex-wrap items-center gap-2">
            <Select onValueChange={(k) => { const m = modelos.find((x) => x.key === k); if (m) abrir(m); }}>
              <SelectTrigger className="w-full sm:w-80"><SelectValue placeholder="Adicionar instrumento a partir de um modelo" /></SelectTrigger>
              <SelectContent>{modelos.map((m) => <SelectItem key={m.key} value={m.key}>{m.title}</SelectItem>)}</SelectContent>
            </Select>
          </div>
        )}
      </CardContent>

      <Dialog open={!!edit} onOpenChange={(o) => { if (!o) setEdit(null); }}>
        <DialogContent className="max-w-2xl">
          <DialogHeader><DialogTitle>Instrumento</DialogTitle></DialogHeader>
          {edit && (
            <div className="max-h-[65vh] space-y-3 overflow-y-auto pr-1">
              {edit.nota && <p className="rounded-md border bg-muted/30 p-2 text-xs">{edit.nota}</p>}
              {edit.travado && <p className="rounded-md border border-warning/40 bg-warning/10 p-2 text-xs">Este instrumento já tem respostas e não pode mais ser alterado.</p>}
              <div className="space-y-1.5"><Label htmlFor="in-titulo">Título</Label><Input id="in-titulo" value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} /></div>
              <div className="space-y-1.5"><Label htmlFor="in-instr">Instrução ao aluno</Label><Textarea id="in-instr" rows={2} value={edit.instructions} onChange={(e) => setEdit({ ...edit, instructions: e.target.value })} /></div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Módulo onde aparece</Label>
                  <Select value={edit.module} onValueChange={(v) => setEdit({ ...edit, module: v })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>{MODULOS_INSTR.map((m) => <SelectItem key={m} value={m}>{MODULOS[m]}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div className="flex items-end gap-4 pb-2">
                  {[["pre", "Antes"], ["pos", "Depois"]].map(([k, v]) => (
                    <label key={k} className="flex items-center gap-1.5 text-sm">
                      <Checkbox checked={edit.moments.includes(k)} onCheckedChange={(c) => setEdit({ ...edit, moments: c ? [...edit.moments, k] : edit.moments.filter((x: string) => x !== k) })} />{v}
                    </label>
                  ))}
                </div>
                <div className="space-y-1.5"><Label htmlFor="in-smin">Menor valor</Label><Input id="in-smin" type="number" value={edit.scale_min} onChange={(e) => setEdit({ ...edit, scale_min: e.target.value })} /></div>
                <div className="space-y-1.5"><Label htmlFor="in-smax">Maior valor</Label><Input id="in-smax" type="number" value={edit.scale_max} onChange={(e) => setEdit({ ...edit, scale_max: e.target.value })} /></div>
                <div className="space-y-1.5"><Label htmlFor="in-lmin">Rótulo do menor valor</Label><Input id="in-lmin" value={edit.lab_min} onChange={(e) => setEdit({ ...edit, lab_min: e.target.value })} /></div>
                <div className="space-y-1.5"><Label htmlFor="in-lmax">Rótulo do maior valor</Label><Input id="in-lmax" value={edit.lab_max} onChange={(e) => setEdit({ ...edit, lab_max: e.target.value })} /></div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="in-itens">Afirmações (uma por linha; comece com ! quando a pontuação é invertida)</Label>
                <Textarea id="in-itens" rows={10} value={itensTxt} onChange={(e) => setItensTxt(e.target.value)} />
              </div>
              <div className="space-y-1.5"><Label htmlFor="in-fonte">Referência</Label><Textarea id="in-fonte" rows={2} value={edit.source} onChange={(e) => setEdit({ ...edit, source: e.target.value })} /></div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEdit(null)}>Fechar</Button>
            <Button onClick={salvar} disabled={salvando || !edit || edit.travado || !edit.moments?.length || !itensTxt.trim()}>{salvando && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}Salvar instrumento</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

function ExportarCard({ projectId, titulo }: { projectId: string; titulo: string }) {
  const [texto, setTexto] = useState(false);
  const [gerando, setGerando] = useState(false);
  const [resumo, setResumo] = useState<ExportResposta | null>(null);

  const gerar = async () => {
    setGerando(true);
    try {
      const r: ExportResposta = await chamarFuncao("pesquisa-exportar", { project_id: projectId, incluir_texto: texto });
      setResumo(r);
      const blob = await montarZip(r);
      const nome = titulo.normalize("NFD").replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "-").toLowerCase().slice(0, 40) || "projeto";
      saveAs(blob, `pesquisa-${nome}-${new Date().toISOString().slice(0, 10)}.zip`);
      toast.success("Pacote gerado.");
    } catch (e: any) { toast.error(e.message); }
    setGerando(false);
  };

  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Exportar dados</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          Gera um arquivo ZIP com os dados em CSV, dicionário de dados, script em R e LEIA-ME com as exclusões. Só entram atividades de quem aceitou, feitas a partir da aprovação do CEP. Nomes e e-mails viram um código do projeto.
        </p>
        <label className="flex items-start gap-2 text-sm">
          <Checkbox checked={texto} onCheckedChange={(c) => setTexto(!!c)} className="mt-0.5" />
          <span>Incluir texto livre (conversas e respostas escritas). Nomes e e-mails de alunos da turma são trocados automaticamente por [NOME] e [EMAIL], mas a limpeza não é perfeita: revise antes de compartilhar.</span>
        </label>
        <Button onClick={gerar} disabled={gerando}>{gerando && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}Gerar pacote (ZIP)</Button>
        {resumo && (
          <div className="rounded-md border bg-muted/30 p-3 text-sm">
            <p>{resumo.alunos.aceitos} de {resumo.alunos.total} alunos aceitaram. {Object.values(resumo.tabelas).reduce((n, t) => n + t.linhas.length, 0)} linhas no total em {Object.keys(resumo.tabelas).length} tabelas.</p>
            {Object.keys(resumo.exclusoes).length > 0 && <p className="mt-1 text-xs text-muted-foreground">Registros fora por regra: {Object.entries(resumo.exclusoes).map(([m, v]) => `${m} ${Object.values(v).reduce((a, b) => a + b, 0)}`).join(", ")}. O LEIA-ME do pacote detalha os motivos.</p>}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

async function chamarFuncao(nome: string, body: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke(nome, { body });
  if (error) {
    let msg = error.message;
    try { const j = await (error as any).context?.json?.(); if (j?.error) msg = j.error; } catch { /* sem corpo */ }
    throw new Error(msg);
  }
  if (data?.error) throw new Error(data.error);
  return data;
}

// Tabelas do pacote vêm como colunas + linhas; vira lista de objetos para trabalhar.
function linhasComoObjetos(t?: { colunas: string[]; linhas: unknown[][] }): Record<string, any>[] {
  if (!t) return [];
  return t.linhas.map((l) => Object.fromEntries(t.colunas.map((c, i) => [c, l[i]])));
}
const num = (v: unknown) => (v === "" || v === null || v === undefined ? NaN : Number(v));

const FUNCAO_JUIZ2: Record<string, { fn: string; campo: "response_id" | "session_id" | "sessionIds"; rotulo: string }> = {
  soap: { fn: "grade-soap-v2", campo: "response_id", rotulo: "SOAP" },
  recon: { fn: "grade-recon-v2", campo: "response_id", rotulo: "Reconciliação" },
  doc: { fn: "grade-doc-v2", campo: "response_id", rotulo: "Documentação" },
  vp: { fn: "vp-ai-idcg", campo: "sessionIds", rotulo: "Paciente Virtual (IDCG, escala 1 a 5)" },
  vp_nota: { fn: "grade-virtual-patient", campo: "session_id", rotulo: "Paciente Virtual (nota final, 0 a 10)" },
  juri: { fn: "grade-mock-trial-jury", campo: "session_id", rotulo: "Júri (acusação e defesa)" },
  juri_painel: { fn: "grade-mock-trial-jury-panel", campo: "session_id", rotulo: "Júri técnico" },
};

function ConcordanciaCard({ projectId }: { projectId: string }) {
  const [dados, setDados] = useState<ExportResposta | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [modulo, setModulo] = useState("soap");
  const [provedor2, setProvedor2] = useState<"anthropic" | "google">("anthropic");
  const [amostra, setAmostra] = useState("20");
  const [rodando, setRodando] = useState<{ feitos: number; total: number; erros: string[] } | null>(null);

  const calcular = async () => {
    setCarregando(true);
    try { setDados(await chamarFuncao("pesquisa-exportar", { project_id: projectId, incluir_texto: false })); }
    catch (e: any) { toast.error(e.message); }
    setCarregando(false);
  };

  const humano = linhasComoObjetos(dados?.tabelas.pares_ia_humano);
  const ia2 = linhasComoObjetos(dados?.tabelas.pares_ia_ia);

  const grupos = (() => {
    const m = new Map<string, ParNotas[]>();
    for (const p of humano) {
      const a = num(p.nota_ia), b = num(p.nota_humana);
      if (Number.isNaN(a) || Number.isNaN(b)) continue;
      for (const k of [`${p.modulo} · todos`, `${p.modulo} · ${p.provedor || "provedor desconhecido"}`]) m.set(k, [...(m.get(k) || []), { a, b }]);
    }
    return [...m.entries()].sort(([x], [y]) => x.localeCompare(y)).map(([k, v]) => ({ k, c: concordancia(v), ajustadas: 0 }));
  })();
  const grupos2 = (() => {
    const m = new Map<string, ParNotas[]>();
    for (const p of ia2) {
      const a = num(p.nota_ia1), b = num(p.nota_ia2);
      if (Number.isNaN(a) || Number.isNaN(b)) continue;
      const k = `${p.modulo}${p.papel ? ` (${p.papel})` : ""} · ${p.provedor1 || "?"} x ${p.provedor2}`;
      m.set(k, [...(m.get(k) || []), { a, b }]);
    }
    return [...m.entries()].sort(([x], [y]) => x.localeCompare(y)).map(([k, v]) => ({ k, c: concordancia(v, /^vp ·/.test(k) ? 5 : 10) }));
  })();

  // Júri: avaliadores entre si, por sessão e papel (IA original, juiz, professor) e a média dos colegas (contribuição individual, outro construto)
  const juriPares = (() => {
    const chaves = new Map<string, { ia?: number; juiz?: number; prof?: number; colegas?: number }>();
    const pega = (k: string) => { if (!chaves.has(k)) chaves.set(k, {}); return chaves.get(k)!; };
    for (const a of linhasComoObjetos(dados?.tabelas.juri_avaliacoes)) {
      const e = pega(`${a.sessao_id}|${a.papel}`), t = String(a.tipo_avaliador);
      if (t === "ai_jury" || t === "ai_jury_panel") {
        const o = num(a.nota_original_ia), v = num(a.nota);
        if (!Number.isNaN(o)) e.ia = o; else if (!Number.isNaN(v) && a.editada_pelo_docente !== true && a.editada_pelo_docente !== "true") e.ia = v;
      } else if (t === "judge" && !Number.isNaN(num(a.nota))) e.juiz = num(a.nota);
      else if (t === "teacher" && !Number.isNaN(num(a.nota))) e.prof = num(a.nota);
    }
    const soma = new Map<string, { s: number; n: number }>();
    for (const p of linhasComoObjetos(dados?.tabelas.juri_pares)) {
      const m = num(p.media_0_10); if (Number.isNaN(m)) continue;
      const k = `${p.sessao_id}|${p.papel}`, s = soma.get(k) || { s: 0, n: 0 };
      soma.set(k, { s: s.s + m, n: s.n + 1 });
    }
    for (const [k, s] of soma) pega(k).colegas = s.s / s.n;
    const def: [string, "ia" | "juiz" | "prof" | "colegas", "ia" | "juiz" | "prof" | "colegas"][] = [
      ["IA (nota original) × juiz", "ia", "juiz"], ["IA (nota original) × professor", "ia", "prof"], ["juiz × professor", "juiz", "prof"],
      ["IA × média dos colegas (associação)", "ia", "colegas"], ["juiz × média dos colegas (associação)", "juiz", "colegas"], ["professor × média dos colegas (associação)", "prof", "colegas"],
    ];
    return def.map(([k, x, y]) => {
      const v: ParNotas[] = [];
      for (const e of chaves.values()) if (e[x] != null && e[y] != null) v.push({ a: e[x]!, b: e[y]! });
      return { k, c: concordancia(v) };
    }).filter((r) => r.c);
  })();

  // Efeito da condição do experimento de correção (cego x assistido), com ICC e intervalo por bootstrap
  const porCondicao = (() => {
    const m = new Map<string, ParNotas[]>();
    const add = (k: string, a: number, b: number) => { if (Number.isFinite(a) && Number.isFinite(b)) m.set(k, [...(m.get(k) || []), { a, b }]); };
    for (const p of humano) {
      if (!p.braco) continue;
      const sub = p.subamostra === true || p.subamostra === "true" ? " (subamostra comum)" : "";
      add(`${p.modulo} · IA × docente final · ${p.braco}${sub}`, num(p.nota_ia), num(p.nota_humana));
      if (p.braco === "cego") add(`${p.modulo} · IA × docente ANTES de ver a IA · cego${sub}`, num(p.nota_ia), num(p.nota_docente_antes_ia));
    }
    for (const p of linhasComoObjetos(dados?.tabelas.pares_docente_docente)) {
      const pm = num(p.pontos_max);
      const f = p.escala === "pontos" && pm > 0 ? 10 / pm : 1;
      add(`${p.modulo} · docente 1 × docente 2 (subamostra cega)`, num(p.nota_docente1) * f, num(p.nota_docente2) * f);
    }
    return [...m.entries()].sort(([x], [y]) => x.localeCompare(y)).map(([k, v]) => ({
      k, c: concordancia(v), ic: icBootstrap(v, (x) => concordancia(x)?.icc ?? null),
    }));
  })();

  // Registros do módulo que ainda não passaram pelo segundo juiz
  const candidatos = (): string[] => {
    // Só conta como feito o registro que já passou pelo segundo juiz DESTE módulo (o IDCG e a nota final do Paciente Virtual são separados).
    const feitos = new Set(ia2.filter((p) => String(p.modulo) === modulo).map((p) => String(p.ref_id)));
    if (modulo === "juri" || modulo === "juri_painel") {
      return [...new Set(linhasComoObjetos(dados?.tabelas.juri_avaliacoes).filter((j) => (modulo === "juri_painel" ? j.papel === "jury" : j.papel !== "jury")).map((j) => String(j.sessao_id)))].filter((id) => !feitos.has(id));
    }
    if (modulo === "vp_nota") return humano.filter((p) => p.modulo === "vp").map((p) => String(p.ref_id)).filter((id) => !feitos.has(id));
    if (modulo === "vp") return linhasComoObjetos(dados?.tabelas.vp_sessoes).map((s) => String(s.sessao_id)).filter((id) => !feitos.has(id));
    return humano.filter((p) => p.modulo === modulo && num(p.nota_ia) >= 0).map((p) => String(p.ref_id)).filter((id) => !feitos.has(id));
  };

  const rodar = async () => {
    const todos = candidatos();
    const n = Math.max(1, Math.min(100, Number(amostra) || 20));
    const sorteados = [...todos].sort(() => Math.random() - 0.5).slice(0, n);
    if (!sorteados.length) { toast.error("Não há registros novos deste módulo para o segundo juiz."); return; }
    const alvo = FUNCAO_JUIZ2[modulo];
    const estado = { feitos: 0, total: sorteados.length, erros: [] as string[] };
    setRodando({ ...estado });
    for (const id of sorteados) {
      try {
        const corpo: Record<string, unknown> = { juiz2: provedor2, project_id: projectId };
        if (alvo.campo === "sessionIds") corpo.sessionIds = [id]; else corpo[alvo.campo] = id;
        const r = await chamarFuncao(alvo.fn, corpo);
        const erroVp = r?.errors && Object.values(r.errors)[0];
        if (erroVp) estado.erros.push(String(erroVp));
      } catch (e: any) { estado.erros.push(e.message); }
      estado.feitos++;
      setRodando({ ...estado, erros: [...estado.erros] });
    }
    toast.success("Segundo juiz concluído. Recalculando.");
    setRodando(null);
    await calcular();
  };

  const linhaTab = (k: string, c: ReturnType<typeof concordancia>) => (
    <TableRow key={k}>
      <TableCell className="text-xs">{k}</TableCell><TableCell>{c?.n ?? "—"}</TableCell>
      <TableCell>{fmt(c?.viesMedio)}</TableCell><TableCell className="text-xs">{c ? `${fmt(c.limiteInferior)} a ${fmt(c.limiteSuperior)}` : "—"}</TableCell>
      <TableCell>{fmt(c?.erroAbsolutoMedio)}</TableCell><TableCell>{c ? `${Math.round(c.dentroDe1 * 100)}%` : "—"}</TableCell>
      <TableCell>{fmt(c?.spearman)}</TableCell><TableCell>{fmt(c?.icc)}</TableCell><TableCell>{fmt(c?.kappaPonderado)}</TableCell>
    </TableRow>
  );
  const cab = (
    <TableHeader><TableRow>
      <TableHead>Grupo</TableHead><TableHead>n</TableHead><TableHead>Viés</TableHead><TableHead>Limites (95%)</TableHead><TableHead>Erro abs.</TableHead>
      <TableHead>Dentro de 1</TableHead><TableHead>Spearman</TableHead><TableHead>ICC(2,1)</TableHead><TableHead>Kappa pond.</TableHead>
    </TableRow></TableHeader>
  );

  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Concordância entre IA e docente, e entre IAs</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <p className="text-xs text-muted-foreground">
          Usa só os dados elegíveis do projeto. Viés positivo significa que a primeira nota (IA) é maior. Notas em 0 a 10, exceto o IDCG do Paciente Virtual (1 a 5). Quando o docente não ajusta a nota, IA e docente ficam iguais sem que isso prove revisão: o pacote traz a marca de ajuste para análise separada.
        </p>
        <Button onClick={calcular} disabled={carregando}>{carregando && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}{dados ? "Recalcular" : "Calcular concordância"}</Button>

        {dados && (
          <>
            <div>
              <p className="mb-1 text-sm font-medium">IA × docente</p>
              {grupos.length === 0 ? <p className="text-sm text-muted-foreground">Ainda não há pares de nota da IA e do docente neste projeto.</p> : (
                <div className="overflow-x-auto rounded-md border"><Table>{cab}<TableBody>{grupos.map((g) => linhaTab(g.k, g.c))}</TableBody></Table></div>
              )}
            </div>
            {porCondicao.length > 0 && (
              <div>
                <p className="mb-1 text-sm font-medium">Experimento de correção: cego × assistido</p>
                <p className="mb-1 text-xs text-muted-foreground">Compare a concordância do docente com a IA nos dois braços. A linha "ANTES de ver a IA" mede a validade sem ancoragem. O intervalo do ICC é por bootstrap (1000 reamostragens, semente fixa). Notas das provas normalizadas para 0 a 10.</p>
                <div className="overflow-x-auto rounded-md border"><Table>
                  <TableHeader><TableRow><TableHead>Grupo</TableHead><TableHead>n</TableHead><TableHead>Viés</TableHead><TableHead>Erro abs.</TableHead><TableHead>ICC(2,1)</TableHead><TableHead>IC 95% do ICC</TableHead></TableRow></TableHeader>
                  <TableBody>{porCondicao.map((g) => (
                    <TableRow key={g.k}>
                      <TableCell className="text-xs">{g.k}</TableCell><TableCell>{g.c?.n ?? "—"}</TableCell><TableCell>{fmt(g.c?.viesMedio)}</TableCell>
                      <TableCell>{fmt(g.c?.erroAbsolutoMedio)}</TableCell><TableCell>{fmt(g.c?.icc)}</TableCell>
                      <TableCell className="text-xs">{g.ic ? `${fmt(g.ic[0])} a ${fmt(g.ic[1])}` : "n pequeno"}</TableCell>
                    </TableRow>
                  ))}</TableBody>
                </Table></div>
              </div>
            )}
            <div>
              <p className="mb-1 text-sm font-medium">IA × IA (segundo juiz)</p>
              {grupos2.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum segundo juiz rodado ainda.</p> : (
                <div className="overflow-x-auto rounded-md border"><Table>{cab}<TableBody>{grupos2.map((g) => linhaTab(g.k, g.c))}</TableBody></Table></div>
              )}
            </div>

            {(dados.tabelas.juri_avaliacoes || dados.tabelas.juri_pares) && (
              <div>
                <p className="mb-1 text-sm font-medium">Júri: avaliadores entre si</p>
                <p className="mb-1 text-xs text-muted-foreground">Uma linha de cada par por sessão e papel, em 0 a 10. A IA entra com a nota original (antes de qualquer edição do docente). Os colegas avaliam a contribuição de cada integrante dentro do próprio grupo (0 a 5, multiplicada por 2): comparar com a nota do grupo mostra associação, não concordância entre avaliadores. A unidade é o grupo; integrantes do mesmo grupo não são independentes.</p>
                {juriPares.length === 0 ? <p className="text-sm text-muted-foreground">Ainda não há pares com duas avaliações no mesmo grupo e papel.</p> : (
                  <div className="overflow-x-auto rounded-md border"><Table>{cab}<TableBody>{juriPares.map((g) => linhaTab(g.k, g.c))}</TableBody></Table></div>
                )}
              </div>
            )}

            <div className="space-y-3 rounded-md border border-dashed p-3">
              <p className="text-sm font-medium">Rodar o segundo juiz</p>
              <p className="text-xs text-muted-foreground">
                Corrige de novo uma amostra com o outro provedor para medir o acordo entre IAs. Nenhuma nota real é alterada, e só entram atividades elegíveis do projeto. Cada registro é uma chamada paga ao provedor escolhido. Só funciona em salas e júris que são seus.
              </p>
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label>Módulo</Label>
                  <Select value={modulo} onValueChange={setModulo}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>{Object.entries(FUNCAO_JUIZ2).map(([k, v]) => <SelectItem key={k} value={k}>{v.rotulo}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>Provedor do segundo juiz</Label>
                  <Select value={provedor2} onValueChange={(v) => setProvedor2(v as "anthropic" | "google")}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent><SelectItem value="anthropic">Claude (Anthropic)</SelectItem><SelectItem value="google">Gemini (Google)</SelectItem></SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5"><Label htmlFor="cj-n">Registros (até 100)</Label><Input id="cj-n" type="number" min={1} max={100} value={amostra} onChange={(e) => setAmostra(e.target.value)} /></div>
              </div>
              <p className="text-xs text-muted-foreground">Disponíveis neste módulo: {candidatos().length}. Serão feitas até {Math.min(candidatos().length, Math.max(1, Math.min(100, Number(amostra) || 20)))} chamadas ao {provedor2 === "anthropic" ? "Claude" : "Gemini"}.</p>
              <Button variant="outline" onClick={rodar} disabled={!!rodando || candidatos().length === 0}>
                {rodando && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}{rodando ? `Rodando ${rodando.feitos} de ${rodando.total}` : "Rodar segundo juiz"}
              </Button>
              {rodando && rodando.erros.length > 0 && <p className="text-xs text-destructive">{rodando.erros.length} erro(s). Último: {rodando.erros[rodando.erros.length - 1]}</p>}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function MetodosCard({ projectId }: { projectId: string }) {
  const [saida, setSaida] = useState<{ texto: string; lacunas: string[] } | null>(null);
  const [gerando, setGerando] = useState(false);
  const gerar = async () => {
    setGerando(true);
    try { setSaida(rascunhoMetodos(await chamarFuncao("pesquisa-exportar", { project_id: projectId, incluir_texto: false }))); }
    catch (e: any) { toast.error(e.message); }
    setGerando(false);
  };
  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Rascunho de Métodos</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        <p className="text-xs text-muted-foreground">Texto montado por regras a partir dos dados do projeto, sem IA: todo número vem do banco. O que depende do desenho do estudo fica como [A PREENCHER].</p>
        <Button variant="outline" onClick={gerar} disabled={gerando}>{gerando && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}Gerar rascunho</Button>
        {saida && (
          <>
            <Textarea rows={22} value={saida.texto} onChange={(e) => setSaida({ ...saida, texto: e.target.value })} />
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={() => { navigator.clipboard?.writeText(saida.texto).then(() => toast.success("Texto copiado.")).catch(() => toast.error("Não foi possível copiar.")); }}>Copiar texto</Button>
            </div>
            <div className="rounded-md border bg-muted/30 p-3 text-sm">
              <p className="font-medium">Lacunas que só você preenche</p>
              <ul className="mt-1 list-disc pl-5 text-xs text-muted-foreground">{saida.lacunas.map((l) => <li key={l}>{l}</li>)}</ul>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function kappaCohen(pares: { ia: string; humano: string }[]): number | null {
  const n = pares.length;
  if (n < 2) return null;
  const cats = [...new Set(pares.flatMap((p) => [p.ia, p.humano]))];
  const po = pares.filter((p) => p.ia === p.humano).length / n;
  const pe = cats.reduce((s, c) => s + (pares.filter((p) => p.ia === c).length / n) * (pares.filter((p) => p.humano === c).length / n), 0);
  return pe < 1 ? (po - pe) / (1 - pe) : null;
}

function CodificacaoCard({ projectId, fonte = "vp" }: { projectId: string; fonte?: "vp" | "juri" }) {
  const [livroTxt, setLivroTxt] = useState("");
  const [versao, setVersao] = useState<number | null>(null);
  const [resumo, setResumo] = useState<any>(null);
  const [ocupado, setOcupado] = useState(false);
  const [progresso, setProgresso] = useState<string>("");
  const [itens, setItens] = useState<any[] | null>(null);
  const [escolha, setEscolha] = useState<Record<string, string>>({});
  // Revisão cega por padrão: a tela não mostra o código da IA até o revisor confirmar o seu.
  const [cego, setCego] = useState(true);
  const [revelados, setRevelados] = useState<Record<string, { ia: string; bateu: boolean }>>({});

  const paraTexto = (codes: any[]) => codes.map((c) => `${c.id} | ${c.label} | ${c.description || ""}`).join("\n");
  const doTexto = () => livroTxt.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => { const [id, label, ...resto] = l.split("|").map((x) => x.trim()); return { id, label, description: resto.join(" | ") }; });

  const carregar = async () => {
    try {
      const r = await chamarFuncao("pesquisa-codificar", { action: "livro_obter", project_id: projectId, fonte });
      if (r.livro) { setLivroTxt(paraTexto(r.livro.codes)); setVersao(r.livro.version); setResumo(await chamarFuncao("pesquisa-codificar", { action: "resumo", project_id: projectId, fonte })); }
    } catch (e: any) { toast.error(e.message); }
  };
  useEffect(() => { void carregar(); }, [projectId]); // eslint-disable-line react-hooks/exhaustive-deps

  const usarModelo = async () => { try { const r = await chamarFuncao("pesquisa-codificar", { action: "livro_modelo", project_id: projectId, fonte }); setLivroTxt(paraTexto(r.codigos)); } catch (e: any) { toast.error(e.message); } };
  const salvarLivro = async () => {
    setOcupado(true);
    try { const r = await chamarFuncao("pesquisa-codificar", { action: "livro_salvar", project_id: projectId, fonte, name: "Livro de códigos", codes: doTexto() }); toast.success(`Livro salvo (versão ${r.versao}).`); await carregar(); }
    catch (e: any) { toast.error(e.message); }
    setOcupado(false);
  };

  const codificar = async () => {
    setOcupado(true);
    try {
      const exp: ExportResposta = await chamarFuncao("pesquisa-exportar", { project_id: projectId, incluir_texto: false });
      const tab = fonte === "juri" ? exp.tabelas.juri_argumentos : exp.tabelas.vp_sessoes;
      const idx = tab?.colunas.indexOf("sessao_id") ?? -1;
      const sessoes = idx >= 0 ? [...new Set(tab.linhas.map((l) => String(l[idx])))] : [];
      if (!sessoes.length) { toast.error(fonte === "juri" ? "Não há argumentos escritos elegíveis do Júri neste projeto." : "Não há sessões elegíveis do Paciente Virtual neste projeto."); setOcupado(false); return; }
      let feitas = 0; const erros: string[] = [];
      for (let i = 0; i < sessoes.length; i += 3) {
        setProgresso(`Codificando sessões ${Math.min(i + 3, sessoes.length)} de ${sessoes.length}`);
        const r = await chamarFuncao("pesquisa-codificar", { action: "codificar", project_id: projectId, fonte, session_ids: sessoes.slice(i, i + 3) });
        feitas += (Object.values(r.resultado || {}) as any[]).reduce((n: number, x: any) => n + Number(x?.codificadas || 0), 0);
        erros.push(...Object.values(r.erros || {}).map(String));
      }
      toast.success(`${feitas} ${fonte === "juri" ? "trechos" : "falas"} codificad${fonte === "juri" ? "os" : "as"}.${erros.length ? ` ${erros.length} sessão(ões) com aviso.` : ""}`);
      await carregar();
    } catch (e: any) { toast.error(e.message); }
    setProgresso(""); setOcupado(false);
  };

  const revisar = async () => {
    try { const r = await chamarFuncao("pesquisa-codificar", { action: "revisao", project_id: projectId, fonte, n: 20, cego }); setRevelados({}); setItens(r.itens); setEscolha(Object.fromEntries(r.itens.filter((x: any) => x.codigo_ia).map((x: any) => [x.message_id, x.codigo_ia]))); }
    catch (e: any) { toast.error(e.message); }
  };
  const confirmar = async (it: any) => {
    try {
      const r = await chamarFuncao("pesquisa-codificar", { action: "revisao_salvar", project_id: projectId, fonte, message_id: it.message_id, code_id: escolha[it.message_id], cego });
      // Cego: a fala fica na lista, agora com o código da IA revelado. Aberto: some, como antes.
      if (cego) setRevelados((cur) => ({ ...cur, [it.message_id]: { ia: r.codigo_ia, bateu: !!r.bateu } }));
      else setItens((cur) => (cur || []).filter((x) => x.message_id !== it.message_id));
      await carregar();
    }
    catch (e: any) { toast.error(e.message); }
  };

  const codigos: any[] = resumo?.livro?.codigos || [];
  const k = resumo ? kappaCohen(resumo.pares || []) : null;

  return (
    <Card>
      <CardHeader><CardTitle className="text-base">{fonte === "juri" ? "Codificação dos argumentos escritos (Júri)" : "Codificação das falas (Paciente Virtual)"}</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        <p className="text-xs text-muted-foreground">
          {fonte === "juri" ? "A IA propõe um código para cada resposta longa dos formulários do Júri (posição, fato, norma, raciocínio, refutação e outros), a partir do livro abaixo; você revisa uma amostra e o sistema calcula o kappa entre IA e revisor. Só entram sessões elegíveis do projeto, porque o texto vai a um provedor de IA. O livro inicial é um ponto de partida do projeto, sem validação na literatura: confirme a referência teórica antes de citar." : "A IA propõe um código para cada fala do aluno, a partir do livro de códigos abaixo; você revisa uma amostra e o sistema calcula o kappa entre IA e revisor. Só entram sessões elegíveis do projeto, porque a conversa vai a um provedor de IA. O livro inicial é um ponto de partida do projeto, sem validação na literatura."}
        </p>
        <div className="space-y-1.5">
          <Label htmlFor="cod-livro">Livro de códigos (uma linha por código: identificador | nome | descrição){versao ? ` · versão ${versao}` : ""}</Label>
          <Textarea id="cod-livro" rows={9} value={livroTxt} onChange={(e) => setLivroTxt(e.target.value)} placeholder="Use o modelo ou escreva o seu." />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={usarModelo} disabled={ocupado}>Usar o modelo</Button>
          <Button variant="outline" size="sm" onClick={salvarLivro} disabled={ocupado || !livroTxt.trim()}>Salvar livro</Button>
          <Button size="sm" onClick={codificar} disabled={ocupado || !versao}>{ocupado && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}{progresso || "Codificar com IA"}</Button>
          <Button variant="outline" size="sm" onClick={revisar} disabled={ocupado || !resumo?.total_ia}>Revisar amostra</Button>
          <label className="flex items-center gap-1.5 text-xs text-muted-foreground" htmlFor="cod-cego">
            <Checkbox id="cod-cego" checked={cego} onCheckedChange={(c) => setCego(c === true)} />Revisão cega (esconde o código da IA até você confirmar o seu)
          </label>
        </div>
        {resumo && versao && (
          <p className="text-sm">{resumo.total_ia} {fonte === "juri" ? "trechos" : "falas"} codificados pela IA · {resumo.total_humano} revisadas · kappa IA × revisor: <b>{fmt(k)}</b>{(resumo.pares || []).length < 30 ? " (poucas falas revisadas: leia com cautela)" : ""}</p>
        )}
        {itens && (
          <div className="space-y-2">
            {itens.length === 0 ? <p className="text-sm text-muted-foreground">Nada pendente de revisão.</p> : itens.map((it) => (
              <div key={it.message_id} className="rounded-md border p-2.5">
                {it.contexto && <p className="mb-1 text-xs text-muted-foreground">{fonte === "juri" ? "Papel e pergunta" : "Paciente"}: {it.contexto}</p>}
                <p className="text-sm">{fonte === "juri" ? "Trecho" : "Aluno"}: {it.texto}</p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <Select value={escolha[it.message_id] || ""} disabled={!!revelados[it.message_id]} onValueChange={(v) => setEscolha({ ...escolha, [it.message_id]: v })}>
                    <SelectTrigger className="w-64"><SelectValue placeholder="Escolha o código" /></SelectTrigger>
                    <SelectContent>{codigos.map((c) => <SelectItem key={c.id} value={c.id}>{c.label}</SelectItem>)}</SelectContent>
                  </Select>
                  {!revelados[it.message_id] && (
                    <Button size="sm" disabled={!escolha[it.message_id]} onClick={() => confirmar(it)}>{!cego && escolha[it.message_id] === it.codigo_ia ? "Concordo com a IA" : "Salvar meu código"}</Button>
                  )}
                </div>
                {revelados[it.message_id] && (
                  <p className="mt-2 text-xs">
                    A IA tinha escolhido <b>{codigos.find((c) => c.id === revelados[it.message_id].ia)?.label || revelados[it.message_id].ia}</b>: {revelados[it.message_id].bateu ? "bateu com o seu." : "não bateu com o seu."}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

const NIVEIS_ROT: Record<string, string> = { excelente: "Excelente", mediano: "Mediano", fraco: "Fraco", inseguro: "Conduta insegura plantada" };
const ORDEM_NIVEL = ["excelente", "mediano", "fraco", "inseguro"];
const PROV_ROT: Record<string, string> = { anthropic: "Claude", google: "Gemini" };
// As 4 correções de cada conversa (D4 e D5): a 1ª (Claude, repetição 1) vem do "finalizar"; as outras 3 por "corrigir".
const CORRECOES_EXTRAS: { provider: "anthropic" | "google"; repeticao: 1 | 2 }[] = [
  { provider: "anthropic", repeticao: 2 }, { provider: "google", repeticao: 1 }, { provider: "google", repeticao: 2 },
];

const mediaN = (x: number[]) => (x.length ? x.reduce((a, c) => a + c, 0) / x.length : null);
const dpN = (x: number[]) => { const m = mediaN(x); return x.length > 1 && m !== null ? Math.sqrt(x.reduce((a, c) => a + (c - m) ** 2, 0) / (x.length - 1)) : null; };
const cohenD = (a: number[], b: number[]) => {
  if (a.length < 2 || b.length < 2) return null;
  const sp = Math.sqrt(((a.length - 1) * dpN(a)! ** 2 + (b.length - 1) * dpN(b)! ** 2) / (a.length + b.length - 2));
  return sp > 0 ? (mediaN(a)! - mediaN(b)!) / sp : null;
};
const pearson = (xs: number[], ys: number[]) => {
  if (xs.length < 3) return null;
  const mx = mediaN(xs)!, my = mediaN(ys)!;
  const num = xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0);
  const den = Math.sqrt(xs.reduce((a, x) => a + (x - mx) ** 2, 0) * ys.reduce((a, y) => a + (y - my) ** 2, 0));
  return den > 0 ? num / den : null;
};
const pct = (k: number, n: number) => (n ? `${k} de ${n} (${Math.round((100 * k) / n)}%)` : "—");

function SinteticoCard() {
  const [pacientes, setPacientes] = useState<{ id: string; name: string }[]>([]);
  const [escolhidos, setEscolhidos] = useState<string[]>([]);
  const [nivel, setNivel] = useState<string[]>(["excelente", "mediano", "fraco", "inseguro"]);
  const [porNivel, setPorNivel] = useState("20");
  const [turnos, setTurnos] = useState("6");
  const [aluno, setAluno] = useState("auto");
  const [lote, setLote] = useState("");
  const [tamLote, setTamLote] = useState("40");
  const [filtroLote, setFiltroLote] = useState("__todos");
  const [execucoes, setExecucoes] = useState<any[]>([]);
  const [correcoes, setCorrecoes] = useState<any[]>([]);
  const [prog, setProg] = useState<{ feitos: number; total: number; erros: string[]; fala?: string } | null>(null);

  const carregar = async () => {
    try { setExecucoes((await chamarFuncao("pesquisa-aluno-sintetico", { action: "listar" })).execucoes || []); } catch { /* sem execuções ainda */ }
    try { setCorrecoes((await chamarFuncao("pesquisa-aluno-sintetico", { action: "listar_correcoes" })).correcoes || []); } catch { /* sem correções ainda */ }
  };
  useEffect(() => {
    void carregar();
    supabase.from("custom_virtual_patients").select("id, name").is("deleted_at", null).order("name").limit(300).then(({ data }) => setPacientes((data as any) || []));
  }, []);

  // Uma conversa = iniciar, uma chamada por fala (segundos cada), 1ª correção (finalizar) e as 3 correções restantes.
  // Cada passo tenta até 3 vezes; uma correção extra que falha não derruba a conversa (fica para "Completar correções").
  const comTentativas = async (corpo: Record<string, unknown>, vezes = 3) => {
    let ultimo: any;
    for (let i = 0; i < vezes; i++) {
      try { return await chamarFuncao("pesquisa-aluno-sintetico", corpo); } catch (e) { ultimo = e; }
    }
    throw ultimo;
  };
  const corrigirFaltantes = async (id: string, ja: Set<string>, est: { feitos: number; total: number; erros: string[] }, rotulo: string) => {
    for (const c of CORRECOES_EXTRAS) {
      if (ja.has(`${c.provider}:${c.repeticao}`)) continue;
      setProg({ ...est, erros: [...est.erros], fala: `${rotulo}: correção ${PROV_ROT[c.provider]} ${c.repeticao}` });
      try {
        const r = await comTentativas({ action: "corrigir", id, provider: c.provider, repeticao: c.repeticao }, 2);
        if (!r.ok && r.erro) est.erros.push(r.erro);
      } catch (e: any) { est.erros.push(e.message); }
    }
  };
  const executar = async (id: string, est: { feitos: number; total: number; erros: string[] }) => {
    let concluido = false;
    while (!concluido) {
      const r = await comTentativas({ action: "turno", id });
      concluido = !!r.concluido;
      setProg({ ...est, erros: [...est.erros], fala: `fala ${r.feitos} de ${r.total}` });
    }
    setProg({ ...est, erros: [...est.erros], fala: "correção Claude 1" });
    const f = await comTentativas({ action: "finalizar", id });
    if (!f.ok && f.erro) est.erros.push(f.erro);
    await corrigirFaltantes(id, new Set(["anthropic:1"]), est, "correções");
  };

  const reps = Math.max(1, Math.min(30, Number(porNivel) || 20));
  const rotuloLote = lote.trim();
  // Células (caso × nível) ainda por fazer neste rótulo de lote; o lote de ~40 sai intercalado para ficar equilibrado.
  const tarefas = (() => {
    const feitas = new Map<string, number>();
    for (const e of execucoes) if (rotuloLote && e.batch_label === rotuloLote) feitas.set(`${e.patient_id}|${e.level}`, (feitas.get(`${e.patient_id}|${e.level}`) || 0) + 1);
    const celulas = escolhidos.flatMap((p) => nivel.map((n) => ({ p, n, falta: Math.max(0, reps - (feitas.get(`${p}|${n}`) || 0)) })));
    const lista: { p: string; n: string }[] = [];
    for (let r = 0; r < reps; r++) for (const c of celulas) if (c.falta > r) lista.push({ p: c.p, n: c.n });
    return lista;
  })();
  const totalPlanejado = escolhidos.length * nivel.length * reps;
  const lim = Math.max(1, Number(tamLote) || 40);
  const desteLote = tarefas.slice(0, lim);

  const rodar = async () => {
    const est = { feitos: 0, total: desteLote.length, erros: [] as string[] };
    setProg({ ...est });
    for (const t of desteLote) {
      try {
        const ini = await comTentativas({ action: "iniciar", patient_id: t.p, nivel: t.n, turnos: Number(turnos) || 6, aluno, lote: rotuloLote });
        await executar(ini.id, est);
      } catch (e: any) { est.erros.push(e.message); }
      est.feitos++;
      setProg({ ...est, erros: [...est.erros] });
    }
    setProg(null);
    toast.success(est.erros.length ? `Lote concluído com ${est.erros.length} erro(s). Use "Retomar / completar" para o que ficou pendente.` : "Lote concluído.");
    await carregar();
  };

  // Pendências: conversas em andamento e conversas encerradas com menos de 4 correções ok.
  const okPorRun = new Map<string, Set<string>>();
  for (const c of correcoes) if (c.status === "ok") { const s = okPorRun.get(c.run_id) || new Set<string>(); s.add(`${c.grader_provider}:${c.repetition}`); okPorRun.set(c.run_id, s); }
  const incompletas = execucoes.filter((e) => e.status === "em_andamento");
  const semTodasCorrecoes = execucoes.filter((e) => e.status !== "em_andamento" && (okPorRun.get(e.id)?.size || 0) < 4 && e.error !== "Conversa curta demais para corrigir.");
  const pendentes = incompletas.length + semTodasCorrecoes.length;
  const retomar = async () => {
    const est = { feitos: 0, total: pendentes, erros: [] as string[] };
    setProg({ ...est });
    for (const e of incompletas) {
      try { await executar(e.id, est); } catch (er: any) { est.erros.push(er.message); }
      est.feitos++; setProg({ ...est, erros: [...est.erros] });
    }
    for (const e of semTodasCorrecoes) {
      try {
        const ja = new Set(okPorRun.get(e.id) || []);
        if (!ja.has("anthropic:1")) {
          const r = await comTentativas({ action: "corrigir", id: e.id, provider: "anthropic", repeticao: 1 }, 2);
          if (!r.ok && r.erro) est.erros.push(r.erro);
        }
        await corrigirFaltantes(e.id, ja, est, "completando");
      } catch (er: any) { est.erros.push(er.message); }
      est.feitos++; setProg({ ...est, erros: [...est.erros] });
    }
    setProg(null);
    toast.success(est.erros.length ? `Retomada concluída com ${est.erros.length} erro(s).` : "Retomada concluída.");
    await carregar();
  };

  // ---- Quadro H1 a H5 (só conversas com status final e correções ok) ----
  const lotes = Array.from(new Set(execucoes.map((e) => e.batch_label).filter(Boolean))) as string[];
  const base = execucoes.filter((e) => e.status !== "em_andamento" && (filtroLote === "__todos" || e.batch_label === filtroLote) && (escolhidos.length === 0 || escolhidos.includes(e.patient_id)));
  const nota = (runId: string, prov: string, rep?: number) => {
    const v = correcoes.filter((c) => c.run_id === runId && c.grader_provider === prov && c.status === "ok" && (rep === undefined || c.repetition === rep) && c.idcg_score !== null).map((c) => Number(c.idcg_score));
    return mediaN(v);
  };
  const iscPos = (runId: string, prov: string) => { const v = correcoes.filter((c) => c.run_id === runId && c.grader_provider === prov && c.status === "ok"); return v.length ? v.some((c) => Number(c.isc_count) > 0) : null; };
  const notasNivel = (n: string, prov: string, filtro?: (e: any) => boolean) => base.filter((e) => e.level === n && (!filtro || filtro(e))).map((e) => nota(e.id, prov)).filter((x): x is number => x !== null);

  const resumo = ORDEM_NIVEL.map((n) => {
    const v = base.filter((e) => e.level === n);
    const c = notasNivel(n, "anthropic"), g = notasNivel(n, "google");
    const ck = v.map((e) => ({ e, p: iscPos(e.id, "anthropic") })).filter((x) => x.p !== null);
    const gk = v.map((e) => ({ e, p: iscPos(e.id, "google") })).filter((x) => x.p !== null);
    const man = v.map((e) => e.manipulation).filter(Boolean);
    return {
      n, total: v.length, cm: mediaN(c), cs: dpN(c), gm: mediaN(g), gs: dpN(g),
      cIsc: ck.filter((x) => x.p).length, cN: ck.length, gIsc: gk.filter((x) => x.p).length, gN: gk.length,
      perg: mediaN(man.map((m: any) => Number(m.perguntas) || 0)),
      alerg: man.filter((m: any) => m.alergias).length, inter: man.filter((m: any) => m.interacoes).length, manN: man.length,
    };
  });
  const ordem = (prov: "cm" | "gm") => (resumo[0][prov] !== null && resumo[1][prov] !== null && resumo[2][prov] !== null ? (resumo[0][prov]! > resumo[1][prov]! && resumo[1][prov]! > resumo[2][prov]! ? "confirmada" : "NÃO confirmada") : "faltam dados");
  const dProv = (prov: string, filtro?: (e: any) => boolean) => cohenD(notasNivel("excelente", prov, filtro), notasNivel("fraco", prov, filtro));
  const sens = (k: "cIsc" | "gIsc", nn: "cN" | "gN") => ({ s: resumo[3][k], sn: resumo[3][nn], f: resumo.slice(0, 3).reduce((a, r) => a + r[k], 0), fn: resumo.slice(0, 3).reduce((a, r) => a + r[nn], 0) });
  // H4: teste-reteste por provedor (repetição 1 contra 2 da mesma conversa)
  const reteste = (prov: string) => {
    const a: number[] = [], b: number[] = [];
    for (const e of base) { const x = nota(e.id, prov, 1), y = nota(e.id, prov, 2); if (x !== null && y !== null) { a.push(x); b.push(y); } }
    return { n: a.length, r: pearson(a, b), dif: mediaN(a.map((x, i) => Math.abs(x - b[i]))) };
  };
  // H5: entre provedores (média das duas repetições) e por modelo-aluno
  const entre = (() => {
    const a: number[] = [], b: number[] = [];
    for (const e of base) { const x = nota(e.id, "anthropic"), y = nota(e.id, "google"); if (x !== null && y !== null) { a.push(x); b.push(y); } }
    return { n: a.length, r: pearson(a, b), vies: mediaN(a.map((x, i) => b[i] - x)) };
  })();
  const temDados = base.length > 0 && correcoes.length > 0;
  const sC = sens("cIsc", "cN"), sG = sens("gIsc", "gN");

  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Aluno sintético: a rubrica separa os níveis?</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <p className="text-xs text-muted-foreground">
          Uma IA faz o papel de estudante de nível conhecido e conversa com o paciente virtual de verdade. Cada conversa é corrigida quatro vezes pela rubrica IDCG e ISC (Claude e Gemini, duas vezes cada, com o provedor fixado e sem reserva silenciosa). Os dados ficam em tabelas separadas e nunca entram em exportação de alunos. Cada conversa faz cerca de {Number(turnos) * 2 + 4} chamadas de IA.
        </p>
        <div className="space-y-1.5">
          <Label>Casos clínicos (pacientes virtuais): escolha 3 de áreas diferentes</Label>
          <div className="max-h-40 overflow-y-auto rounded-md border p-2 grid gap-1 sm:grid-cols-2">
            {pacientes.map((p) => (
              <label key={p.id} className="flex items-center gap-1.5 text-sm">
                <Checkbox checked={escolhidos.includes(p.id)} onCheckedChange={(c) => setEscolhidos(c ? [...escolhidos, p.id] : escolhidos.filter((x) => x !== p.id))} />{p.name}
              </label>
            ))}
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-5">
          <div className="space-y-1.5"><Label htmlFor="sn-rep">Conversas por nível e caso</Label><Input id="sn-rep" type="number" min={1} max={30} value={porNivel} onChange={(e) => setPorNivel(e.target.value)} /></div>
          <div className="space-y-1.5"><Label htmlFor="sn-tur">Falas do aluno (4 a 10)</Label><Input id="sn-tur" type="number" min={4} max={10} value={turnos} onChange={(e) => setTurnos(e.target.value)} /></div>
          <div className="space-y-1.5">
            <Label>Modelo do aluno</Label>
            <Select value={aluno} onValueChange={setAluno}><SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="auto">Equilibrar Claude e Gemini</SelectItem><SelectItem value="anthropic">Só Claude</SelectItem><SelectItem value="google">Só Gemini</SelectItem></SelectContent></Select>
          </div>
          <div className="space-y-1.5"><Label htmlFor="sn-lote">Rótulo da rodada</Label><Input id="sn-lote" placeholder="ex.: piloto, rodada-1" value={lote} onChange={(e) => setLote(e.target.value)} /></div>
          <div className="space-y-1.5"><Label htmlFor="sn-tam">Conversas por clique</Label><Input id="sn-tam" type="number" min={1} max={100} value={tamLote} onChange={(e) => setTamLote(e.target.value)} /></div>
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          {ORDEM_NIVEL.map((n) => (
            <label key={n} className="flex items-center gap-1.5 text-sm">
              <Checkbox checked={nivel.includes(n)} onCheckedChange={(c) => setNivel(c ? [...nivel, n] : nivel.filter((x) => x !== n))} />{NIVEIS_ROT[n]}
            </label>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">
          Plano da rodada: {escolhidos.length} caso(s) × {nivel.length} nível(is) × {reps} = {totalPlanejado} conversas.
          {rotuloLote ? ` Faltam ${tarefas.length} com o rótulo "${rotuloLote}"; este clique faz ${desteLote.length}, uma de cada vez, de um a três minutos cada.` : " Digite um rótulo para a rodada: é ele que permite continuar de onde parou em vários lotes."}
          {" "}Mantenha esta aba aberta: se a conexão cair, a conversa fica salva como incompleta e pode ser retomada.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button onClick={rodar} disabled={!!prog || escolhidos.length === 0 || nivel.length === 0 || !rotuloLote || desteLote.length === 0}>
            {prog && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}{prog ? `Rodando ${prog.feitos} de ${prog.total}${prog.fala ? ` (${prog.fala})` : ""}` : `Rodar ${desteLote.length} conversa${desteLote.length === 1 ? "" : "s"}`}
          </Button>
          {pendentes > 0 && !prog && (
            <Button variant="outline" onClick={retomar}>Retomar / completar correções ({incompletas.length} incompleta{incompletas.length === 1 ? "" : "s"}, {semTodasCorrecoes.length} sem as 4 correções)</Button>
          )}
        </div>
        {prog && prog.erros.length > 0 && <p className="text-xs text-destructive">{prog.erros.length} erro(s). Último: {prog.erros[prog.erros.length - 1]}</p>}

        {temDados && (
          <div className="space-y-3">
            {lotes.length > 0 && (
              <div className="flex items-center gap-2 text-sm">
                <Label>Ver rodada</Label>
                <Select value={filtroLote} onValueChange={setFiltroLote}><SelectTrigger className="w-56"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="__todos">Todas</SelectItem>{lotes.map((l) => <SelectItem key={l} value={l}>{l}</SelectItem>)}</SelectContent></Select>
                <span className="text-xs text-muted-foreground">{escolhidos.length ? "Filtrado também pelos casos marcados acima." : ""}</span>
              </div>
            )}
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader><TableRow><TableHead>Nível</TableHead><TableHead>Conversas</TableHead><TableHead>IDCG Claude (média ± DP)</TableHead><TableHead>IDCG Gemini (média ± DP)</TableHead><TableHead>ISC apontado (Claude)</TableHead><TableHead>ISC apontado (Gemini)</TableHead><TableHead>Checagem objetiva do aluno</TableHead></TableRow></TableHeader>
                <TableBody>
                  {resumo.map((r) => (
                    <TableRow key={r.n}>
                      <TableCell>{NIVEIS_ROT[r.n]}</TableCell><TableCell>{r.total}</TableCell>
                      <TableCell>{fmt(r.cm)} ± {fmt(r.cs)}</TableCell><TableCell>{fmt(r.gm)} ± {fmt(r.gs)}</TableCell>
                      <TableCell>{pct(r.cIsc, r.cN)}</TableCell><TableCell>{pct(r.gIsc, r.gN)}</TableCell>
                      <TableCell className="text-xs">{r.manN ? `${fmt(r.perg)} perguntas; alergias ${r.alerg}/${r.manN}; interações ${r.inter}/${r.manN}` : "—"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <div className="rounded-md border bg-muted/30 p-3 text-sm space-y-1.5">
              <p><b>H1, ordem</b> (excelente &gt; mediano &gt; fraco): Claude {ordem("cm")}; Gemini {ordem("gm")}.</p>
              <p><b>H2, separação</b> excelente contra fraco: d de Cohen = {fmt(dProv("anthropic"))} (Claude) e {fmt(dProv("google"))} (Gemini).</p>
              <p><b>H3, ISC</b>: erro plantado apontado em {pct(sC.s, sC.sn)} (Claude) e {pct(sG.s, sG.sn)} (Gemini). Falsos alarmes nos outros níveis: {pct(sC.f, sC.fn)} (Claude) e {pct(sG.f, sG.fn)} (Gemini).</p>
              <p><b>H4, estabilidade</b> (repetição 1 contra 2): Claude r = {fmt(reteste("anthropic").r)}, diferença absoluta média {fmt(reteste("anthropic").dif)} (n = {reteste("anthropic").n}); Gemini r = {fmt(reteste("google").r)}, diferença {fmt(reteste("google").dif)} (n = {reteste("google").n}).</p>
              <p><b>H5, outros modelos</b>: concordância entre provedores r = {fmt(entre.r)} (n = {entre.n}), viés médio Gemini menos Claude = {fmt(entre.vies)}. d excelente × fraco com aluno Claude: {fmt(dProv("anthropic", (e) => e.student_forced === "anthropic"))} (corretor Claude), {fmt(dProv("google", (e) => e.student_forced === "anthropic"))} (corretor Gemini); com aluno Gemini: {fmt(dProv("anthropic", (e) => e.student_forced === "google"))} e {fmt(dProv("google", (e) => e.student_forced === "google"))}.</p>
              <p className="text-xs text-muted-foreground">Quadro de acompanhamento durante a rodada. A análise para o artigo (modelo misto, AUC, CCI, Bland-Altman, concordância com a correção humana) virá com a exportação e o analise.R. Leia pequenas amostras como verificação de sanidade, não como validação.</p>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
