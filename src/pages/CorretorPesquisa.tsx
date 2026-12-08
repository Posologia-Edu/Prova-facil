import { useCallback, useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

// Página pública da segunda corretora: o token do link é a credencial. Corrige às cegas e só grava nota na pesquisa.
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

export default function CorretorPesquisa() {
  const { token = "" } = useParams();
  const [fila, setFila] = useState<{ id: string; numero: number; feita: boolean }[] | null>(null);
  const [erro, setErro] = useState("");
  const [aberto, setAberto] = useState<any>(null);
  const [abertoId, setAbertoId] = useState("");
  const [nota, setNota] = useState("");
  const [ocupado, setOcupado] = useState(false);

  const carregar = useCallback(async () => {
    try { setFila((await chamar(token, { action: "fila" })).itens); setErro(""); } catch (e: any) { setErro(e.message); }
  }, [token]);
  useEffect(() => { void carregar(); }, [carregar]);

  const abrir = async (id: string) => {
    setOcupado(true);
    try { setAberto(await chamar(token, { action: "item", sorteio_id: id })); setAbertoId(id); setNota(""); } catch (e: any) { toast.error(e.message); }
    setOcupado(false);
  };
  const gravar = async () => {
    setOcupado(true);
    try {
      await chamar(token, { action: "gravar", sorteio_id: abertoId, nota });
      toast.success("Nota gravada.");
      setAberto(null);
      await carregar();
    } catch (e: any) { toast.error(e.message); }
    setOcupado(false);
  };

  const pendentes = (fila || []).filter((i) => !i.feita);
  return (
    <main className="mx-auto max-w-2xl space-y-4 p-4">
      <h1 className="text-xl font-semibold">Correção às cegas</h1>
      <p className="text-sm text-muted-foreground">
        Dê a sua nota a cada resposta com base no enunciado e na referência. Você não vê quem escreveu nem nota de ninguém, e a sua nota não altera a nota do aluno: ela é usada só na pesquisa.
      </p>
      {erro && <p className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm">{erro}</p>}
      {!erro && fila === null && <p className="flex items-center gap-2 text-sm"><Loader2 className="h-4 w-4 animate-spin" />Carregando…</p>}

      {!aberto && fila && (
        <div className="space-y-2">
          <p className="text-sm">{pendentes.length} para corrigir, {fila.length - pendentes.length} já corrigida(s).</p>
          {fila.map((i) => (
            <div key={i.id} className="flex items-center justify-between rounded-md border p-2.5 text-sm">
              <span>Resposta {i.numero}{i.feita ? " (corrigida)" : ""}</span>
              {!i.feita && <Button size="sm" variant="outline" disabled={ocupado} onClick={() => abrir(i.id)}>Corrigir</Button>}
            </div>
          ))}
        </div>
      )}

      {aberto && (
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
    </main>
  );
}
