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

const MODULOS: Record<string, string> = {
  vp: "Paciente Virtual", juri: "Júri Simulado", soap: "SOAP", recon: "Reconciliação", doc: "Documentação", osce: "OSCE", prova: "Provas",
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
          </div>
          {rascunho && <p className="text-xs text-muted-foreground">Para ativar são necessários: parecer e data de aprovação, uma turma com módulo, o termo publicado e o segredo da chave.</p>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">Turmas e módulos</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <p className="text-xs text-muted-foreground">Por enquanto só o Paciente Virtual pergunta o termo ao aluno. Os demais módulos passam a perguntar quando forem ligados ao projeto.</p>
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
