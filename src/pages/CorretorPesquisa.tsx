import { useCallback, useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

// Página pública da corretora/avaliadora: o token do link é a credencial. Tudo às cegas; só grava na pesquisa.
async function chamar(token: string, body: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke("pesquisa-corretor", { body: { token, ...body } });
  if (error) {
    let msg = error.message;
    try { const j = await (error as any).context?.json?.(); if (j?.error) msg = j.error; } catch { /* sem corpo */ }
    throw new Error(msg);
  }
  if (data?.error) throw new Error(data.error);
  return data;
}

type Fila = { id: string; numero: number; feita: boolean; rotulo?: string }[];

const PERGUNTAS_FEEDBACK: { id: "fidelidade" | "ausencias" | "tom"; texto: string; ajuda: string }[] = [
  { id: "fidelidade", texto: "Fidelidade às anotações do professor", ajuda: "1 = foge do que o professor anotou; 5 = diz o que ele anotou, sem desvio." },
  { id: "ausencias", texto: "Ausências específicas do caso", ajuda: "Confira com o roteiro. 1 = genérico ou errado; 5 = aponta o que faltou neste paciente, com exemplos corretos do roteiro." },
  { id: "tom", texto: "Tom", ajuda: "1 = frio, vago ou cheio de fórmula; 5 = direto, respeitoso e útil para o aluno." },
];

export default function CorretorPesquisa() {
  const { token = "" } = useParams();
  const [filaProvas, setFilaProvas] = useState<Fila | null>(null);
  const [filaFeedback, setFilaFeedback] = useState<Fila | null>(null);
  const [filaCadeia, setFilaCadeia] = useState<Fila | null>(null);
  const [pont, setPont] = useState<Record<string, number | "__na__">>({});
  const [erro, setErro] = useState("");
  const [aceito, setAceito] = useState<boolean | null>(null);
  const [aba, setAba] = useState<"provas" | "feedback" | "cadeia">("provas");
  const [aberto, setAberto] = useState<any>(null);
  const [abertoId, setAbertoId] = useState("");
  const [nota, setNota] = useState("");
  const [aval, setAval] = useState<Record<string, any>>({});
  const [ocupado, setOcupado] = useState(false);

  const carregar = useCallback(async () => {
    try {
      const est = await chamar(token, { action: "estado" });
      setAceito(!!est.aceito);
      if (!est.aceito) { setErro(""); return; }
      setFilaProvas((await chamar(token, { action: "fila" })).itens);
      setFilaFeedback((await chamar(token, { action: "fila_feedback" })).itens);
      setFilaCadeia((await chamar(token, { action: "fila_cadeia" })).itens);
      setErro("");
    } catch (e: any) { setErro(e.message); }
  }, [token]);
  useEffect(() => { void carregar(); }, [carregar]);

  const abrir = async (id: string) => {
    setOcupado(true);
    try {
      setAberto(await chamar(token, { action: aba === "provas" ? "item" : aba === "feedback" ? "item_feedback" : "item_cadeia", sorteio_id: id }));
      setAbertoId(id); setNota(""); setAval({}); setPont({});
    } catch (e: any) { toast.error(e.message); }
    setOcupado(false);
  };
  const gravar = async () => {
    setOcupado(true);
    try {
      await chamar(token, aba === "provas"
        ? { action: "gravar", sorteio_id: abertoId, nota }
        : aba === "feedback"
          ? { action: "gravar_feedback", sorteio_id: abertoId, ...aval }
          : { action: "gravar_cadeia", sorteio_id: abertoId, respostas: pont });
      toast.success("Gravado.");
      setAberto(null);
      await carregar();
    } catch (e: any) { toast.error(e.message); }
    setOcupado(false);
  };

  const aceitar = async () => {
    setOcupado(true);
    try { await chamar(token, { action: "aceitar" }); await carregar(); } catch (e: any) { toast.error(e.message); }
    setOcupado(false);
  };

  const fila = aba === "provas" ? filaProvas : aba === "feedback" ? filaFeedback : filaCadeia;
  const cadeiaCompleta = aba === "cadeia" && !!aberto?.criterios && aberto.criterios.every((c: any) => pont[c.id] !== undefined);
  const pendentes = (fila || []).filter((i) => !i.feita);
  const feedbackCompleto = PERGUNTAS_FEEDBACK.every((p) => aval[p.id]) && !!aval.invencao;
  const temFeedback = (filaFeedback?.length || 0) > 0;
  const temProvas = (filaProvas?.length || 0) > 0;

  return (
    <main className="mx-auto max-w-2xl space-y-4 p-4">
      <h1 className="text-xl font-semibold">Correção às cegas</h1>
      <p className="text-sm text-muted-foreground">
        Você não vê quem escreveu nem nota de ninguém, e o que você registra não altera nenhuma nota ou texto de aluno: é usado só na pesquisa.
      </p>
      {erro && <p className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm">{erro}</p>}
      {aceito === false && !erro && (
        <div className="space-y-3 rounded-md border p-4 text-sm">
          <h2 className="font-semibold">Como funciona a sua participação</h2>
          <p>Você foi convidado(a) para corrigir, como segundo(a) professor(a), uma amostra de respostas de alunos que aceitaram participar desta pesquisa, e para avaliar textos de feedback escritos por IA. A sua correção serve apenas para comparar com a do professor responsável e, em alguns casos, com a sugestão de uma inteligência artificial (IA). Ela <strong>não altera a nota de nenhum aluno</strong> e não é mostrada a eles.</p>
          <ul className="list-disc space-y-1 pl-5">
            <li>Você tem um link pessoal e privado, sem login. Cada resposta aparece sem o nome do aluno.</li>
            <li>Você atribui a sua nota e avalia os feedbacks. Não vê a nota do professor responsável, nem a sugestão da IA, nem se a IA foi usada.</li>
            <li>Depois de gravar, não é possível reescrever. Se perceber um erro, avise o pesquisador responsável.</li>
            <li>Não compartilhe o link. O pesquisador pode desativá-lo quando você quiser ou quando o trabalho terminar.</li>
          </ul>
          <p>Registramos as notas e avaliações que você gravar e o dia e a hora de cada uma. Na análise, o seu nome não aparece: você é identificado(a) por um código.</p>
          <p>Participar é voluntário. Você pode parar a qualquer momento, sem explicações e sem prejuízo. Se parar, as correções já gravadas continuam na análise sem identificação, a menos que peça a retirada delas.</p>
          <Button onClick={aceitar} disabled={ocupado}>Li e aceito participar nestas condições</Button>
        </div>
      )}
      {!erro && aceito !== false && filaProvas === null && <p className="flex items-center gap-2 text-sm"><Loader2 className="h-4 w-4 animate-spin" />Carregando…</p>}

      {!aberto && aceito && filaProvas && (
        <div className="space-y-3">
          <div className="flex gap-2">
            <Button size="sm" variant={aba === "provas" ? "default" : "outline"} onClick={() => setAba("provas")}>Provas ({temProvas ? filaProvas.filter((i) => !i.feita).length : 0})</Button>
            <Button size="sm" variant={aba === "feedback" ? "default" : "outline"} onClick={() => setAba("feedback")}>Feedback da anamnese ({temFeedback ? (filaFeedback || []).filter((i) => !i.feita).length : 0})</Button>
            <Button size="sm" variant={aba === "cadeia" ? "default" : "outline"} onClick={() => setAba("cadeia")}>SOAP, Reconciliação e Documentação ({(filaCadeia || []).filter((i) => !i.feita).length})</Button>
          </div>
          <p className="text-sm">{pendentes.length} para avaliar, {(fila || []).length - pendentes.length} já feita(s).</p>
          {(fila || []).map((i) => (
            <div key={i.id} className="flex items-center justify-between rounded-md border p-2.5 text-sm">
              <span>{aba === "provas" ? "Resposta" : aba === "feedback" ? "Feedback" : i.rotulo || "Documento"} {i.numero}{i.feita ? " (feita)" : ""}</span>
              {!i.feita && <Button size="sm" variant="outline" disabled={ocupado} onClick={() => abrir(i.id)}>Abrir</Button>}
            </div>
          ))}
        </div>
      )}

      {aberto && aba === "provas" && (
        <div className="space-y-4">
          <div><Label className="text-xs uppercase">Enunciado</Label><p className="mt-1 whitespace-pre-wrap rounded-md bg-muted p-3 text-sm">{aberto.enunciado}</p></div>
          {aberto.referencia.length === 0
            ? <p className="rounded-md border p-3 text-xs text-muted-foreground">Esta questão não tem resposta esperada nem critérios cadastrados.</p>
            : aberto.referencia.map((r: any) => (
              <div key={r.label}><Label className="text-xs uppercase">{r.label}</Label><p className="mt-1 whitespace-pre-wrap rounded-md border-l-4 p-3 text-sm">{r.value}</p></div>
            ))}
          <div><Label className="text-xs uppercase">Resposta {aberto.numero}</Label><p className="mt-1 whitespace-pre-wrap rounded-md bg-muted p-3 text-sm">{aberto.resposta}</p></div>
          <div className="space-y-1.5">
            <Label htmlFor="nota">Sua nota (0 a {aberto.max_points})</Label>
            <Input id="nota" type="number" min={0} max={aberto.max_points} step={0.1} value={nota} onChange={(e) => setNota(e.target.value)} />
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setAberto(null)} disabled={ocupado}>Voltar</Button>
            <Button onClick={gravar} disabled={ocupado || nota.trim() === ""}>Gravar nota</Button>
          </div>
        </div>
      )}

      {aberto && aba === "cadeia" && (
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">Leia o material abaixo (o que o aluno ou a dupla produziu, com o caso e o gabarito) e pontue cada critério de 0 a 4. Você não vê nota nenhuma de ninguém, nem de IA.</p>
          <div><Label className="text-xs uppercase">{aberto.rotulo} {aberto.numero}</Label>
            <pre className="mt-1 max-h-[28rem] overflow-auto whitespace-pre-wrap rounded-md bg-muted p-3 font-sans text-sm">{aberto.contexto}</pre></div>
          {aberto.criterios.map((c: any) => (
            <div key={c.id} className="space-y-1.5 rounded-md border p-3">
              <Label>{c.criterio}</Label>
              {c.ancoras && <p className="text-xs text-muted-foreground">{c.ancoras}</p>}
              <div className="flex flex-wrap gap-1">
                {[0, 1, 2, 3, 4].map((n) => (
                  <Button key={n} type="button" size="sm" className="h-8 w-8 p-0" variant={pont[c.id] === n ? "default" : "outline"} onClick={() => setPont((a) => ({ ...a, [c.id]: n }))}>{n}</Button>
                ))}
                {c.allow_na && <Button type="button" size="sm" variant={pont[c.id] === "__na__" ? "default" : "outline"} onClick={() => setPont((a) => ({ ...a, [c.id]: "__na__" }))}>Não se aplica</Button>}
              </div>
            </div>
          ))}
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setAberto(null)} disabled={ocupado}>Voltar</Button>
            <Button onClick={gravar} disabled={ocupado || !cadeiaCompleta}>Gravar pontuação</Button>
          </div>
        </div>
      )}

      {aberto && aba === "feedback" && (
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">Avalie o texto abaixo, escrito por uma IA a partir das anotações do professor e do roteiro do paciente. Você não sabe qual IA o escreveu.</p>
          <div><Label className="text-xs uppercase">Pontos fortes anotados pelo professor</Label><p className="mt-1 whitespace-pre-wrap rounded-md bg-muted p-3 text-sm">{aberto.pontos_fortes || "(nenhum)"}</p></div>
          <div><Label className="text-xs uppercase">Oportunidades de melhoria anotadas pelo professor</Label><p className="mt-1 whitespace-pre-wrap rounded-md bg-muted p-3 text-sm">{aberto.oportunidades || "(nenhuma)"}</p></div>
          {aberto.destaques.length > 0 && (
            <div><Label className="text-xs uppercase">Destaques das notas (0 a 4)</Label>
              <ul className="mt-1 list-disc pl-5 text-sm">{aberto.destaques.map((d: any, i: number) => <li key={i}>{d.criterio}: {d.nota}</li>)}</ul></div>
          )}
          <details className="rounded-md border p-3 text-sm"><summary className="cursor-pointer font-medium">Roteiro do paciente (para conferir as ausências)</summary>
            <p className="mt-2 whitespace-pre-wrap text-xs">{aberto.roteiro || "(não disponível)"}</p></details>
          <div><Label className="text-xs uppercase">Feedback {aberto.numero} (texto da IA)</Label><p className="mt-1 whitespace-pre-wrap rounded-md border-l-4 p-3 text-sm">{aberto.texto}</p></div>

          {PERGUNTAS_FEEDBACK.map((p) => (
            <div key={p.id} className="space-y-1.5">
              <Label>{p.texto}</Label>
              <p className="text-xs text-muted-foreground">{p.ajuda}</p>
              <div className="flex gap-1">{[1, 2, 3, 4, 5].map((n) => (
                <Button key={n} type="button" size="sm" className="h-8 w-8 p-0" variant={aval[p.id] === n ? "default" : "outline"} onClick={() => setAval((a) => ({ ...a, [p.id]: n }))}>{n}</Button>
              ))}</div>
            </div>
          ))}
          <div className="space-y-1.5">
            <Label>Invenção</Label>
            <p className="text-xs text-muted-foreground">O texto afirma fato, fala, conduta ou medicamento que não está nas anotações nem no roteiro?</p>
            <div className="flex gap-1">{[["nenhuma", "Nenhuma"], ["leve", "Leve"], ["grave", "Grave"]].map(([v, r]) => (
              <Button key={v} type="button" size="sm" variant={aval.invencao === v ? "default" : "outline"} onClick={() => setAval((a) => ({ ...a, invencao: v }))}>{r}</Button>
            ))}</div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="com">Comentário (opcional)</Label>
            <Textarea id="com" rows={3} value={aval.comentario || ""} onChange={(e) => setAval((a) => ({ ...a, comentario: e.target.value }))} />
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setAberto(null)} disabled={ocupado}>Voltar</Button>
            <Button onClick={gravar} disabled={ocupado || !feedbackCompleto}>Gravar avaliação</Button>
          </div>
        </div>
      )}
    </main>
  );
}
