import { useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

// Página pública (link do e-mail do relatório): o aluno entra com PIN da sala e e-mail e responde 5 afirmações sobre o feedback recebido.
async function chamar(body: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke("pesquisa-percepcao", { body });
  if (error) {
    let msg = error.message;
    try { const j = await (error as any).context?.json?.(); if (j?.error) msg = j.error; } catch { /* sem corpo */ }
    throw new Error(msg);
  }
  if (data?.error) throw new Error(data.error);
  return data;
}

export default function PercepcaoFeedback() {
  const [pin, setPin] = useState("");
  const [email, setEmail] = useState("");
  const [estado, setEstado] = useState<any>(null);
  const [resp, setResp] = useState<Record<string, number>>({});
  const [comentario, setComentario] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [feito, setFeito] = useState(false);

  const entrar = async () => {
    setOcupado(true);
    try {
      const r = await chamar({ action: "estado", pin: pin.trim(), email: email.trim() });
      if (r.ok === false) toast.error("PIN ou e-mail não conferem.");
      else setEstado(r);
    } catch (e: any) { toast.error(e.message); }
    setOcupado(false);
  };
  const enviar = async () => {
    setOcupado(true);
    try {
      const r = await chamar({ action: "responder", pin: pin.trim(), email: email.trim(), answers: resp, comentario });
      if (r.ok) setFeito(true);
    } catch (e: any) { toast.error(e.message); }
    setOcupado(false);
  };

  const completo = estado?.perguntas?.every((p: any) => resp[p.id]);
  return (
    <main className="mx-auto max-w-xl space-y-4 p-4">
      <h1 className="text-xl font-semibold">Sua opinião sobre o feedback</h1>
      {feito || estado?.ja_respondido ? (
        <p className="rounded-md border p-4 text-sm">Obrigado! Sua resposta foi registrada.</p>
      ) : estado && !estado.convite ? (
        <p className="rounded-md border p-4 text-sm">Não há perguntas para você agora. Esta pesquisa é só para quem atuou como profissional e aceitou participar.</p>
      ) : estado ? (
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">Pense no feedback que você recebeu depois da sua anamnese. Não há resposta certa, e a sua resposta não afeta a sua nota. De 1 (discordo totalmente) a 5 (concordo totalmente).</p>
          {estado.perguntas.map((p: any) => (
            <div key={p.id} className="space-y-1.5">
              <Label>{p.texto}</Label>
              <div className="flex gap-1">{[1, 2, 3, 4, 5].map((n) => (
                <Button key={n} type="button" size="sm" className="h-9 w-9 p-0" variant={resp[p.id] === n ? "default" : "outline"} onClick={() => setResp((r) => ({ ...r, [p.id]: n }))}>{n}</Button>
              ))}</div>
            </div>
          ))}
          <div className="space-y-1.5">
            <Label htmlFor="com">Comentário (opcional)</Label>
            <Textarea id="com" rows={3} value={comentario} onChange={(e) => setComentario(e.target.value)} />
          </div>
          <Button onClick={enviar} disabled={ocupado || !completo}>{ocupado ? <Loader2 className="h-4 w-4 animate-spin" /> : null}Enviar</Button>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">Entre com o PIN da sala e o e-mail que você usou na atividade.</p>
          <div className="space-y-1.5"><Label htmlFor="pin">PIN da sala</Label><Input id="pin" value={pin} onChange={(e) => setPin(e.target.value)} /></div>
          <div className="space-y-1.5"><Label htmlFor="em">E-mail</Label><Input id="em" type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
          <Button onClick={entrar} disabled={ocupado || pin.trim().length < 4 || !email.trim()}>{ocupado ? <Loader2 className="h-4 w-4 animate-spin" /> : null}Entrar</Button>
        </div>
      )}
    </main>
  );
}
