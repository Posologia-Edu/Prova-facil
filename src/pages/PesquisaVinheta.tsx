import { useCallback, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Loader2, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { ProjetoConsentDialog } from "@/components/vp-room/PesquisaConsent";
import { pesquisaAlunoCred, type ProjetoConsent } from "@/lib/pesquisa-aluno";

interface VinhetaDevida {
  vignette_id: string | null;
  moment: "pre" | "pos" | null;
  feitas: string[];
  prazo?: string | null;
  prazo_vencido?: "pre" | "pos" | null;
  title?: string; scenario?: string; question?: string; options?: { id: string; text: string }[]; justification_prompt?: string;
}
type ProjetoVinheta = ProjetoConsent & { vinheta: VinhetaDevida | null };

/**
 * Página do aluno para a vinheta ética do estudo do Júri (antes e depois). Entra com o código da turma e o e-mail.
 * A decisão sobre o termo vem primeiro; quem não aceitou não vê a vinheta e não perde nada.
 */
export default function PesquisaVinheta() {
  const [params] = useSearchParams();
  const [codigo, setCodigo] = useState((params.get("codigo") || "").toUpperCase());
  const [email, setEmail] = useState("");
  const [carregando, setCarregando] = useState(false);
  const [projetos, setProjetos] = useState<ProjetoVinheta[] | null>(null);
  const [erro, setErro] = useState("");

  const chamar = useCallback(
    (body: Record<string, unknown>) => pesquisaAlunoCred({ modulo: "vinheta", pin: codigo.trim().toUpperCase(), email: email.trim().toLowerCase() }, body),
    [codigo, email],
  );

  const carregar = useCallback(async () => {
    setCarregando(true); setErro("");
    try {
      const r = await chamar({ action: "pendentes" });
      if (r?.ok === false) { setErro("Código ou e-mail não conferem. Use o código que o professor passou e o e-mail cadastrado na turma."); setProjetos(null); }
      else setProjetos(r.projetos || []);
    } catch { setErro("Não foi possível entrar agora. Tente de novo."); setProjetos(null); }
    setCarregando(false);
  }, [chamar]);

  const pendenteTermo = useMemo(() => projetos?.find((p) => p.decisao === "pendente" || p.decisao === "revogado") || null, [projetos]);
  const alvo = projetos?.[0] || null;

  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col gap-4 px-4 py-8">
      <h1 className="text-xl font-semibold">Pesquisa: caso de ética profissional</h1>

      {!projetos && (
        <Card>
          <CardHeader><CardTitle className="text-base">Entrar</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-muted-foreground">Digite o código da turma que o professor passou e o seu e-mail da turma. Você vai ler o termo da pesquisa antes de qualquer pergunta, e pode recusar sem nenhum efeito na sua nota.</p>
            <div className="space-y-1.5"><Label htmlFor="pv-codigo">Código da turma</Label><Input id="pv-codigo" value={codigo} onChange={(e) => setCodigo(e.target.value.toUpperCase())} maxLength={8} autoComplete="off" /></div>
            <div className="space-y-1.5"><Label htmlFor="pv-email">E-mail</Label><Input id="pv-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></div>
            {erro && <p className="text-sm text-destructive">{erro}</p>}
            <Button onClick={carregar} disabled={carregando || codigo.trim().length < 8 || !email.includes("@")}>{carregando && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}Entrar</Button>
          </CardContent>
        </Card>
      )}

      {projetos && projetos.length === 0 && (
        <Card><CardContent className="p-4 text-sm">Esta pesquisa não está recebendo respostas agora. Se você acha que deveria estar, fale com o professor.</CardContent></Card>
      )}

      {pendenteTermo && <ProjetoConsentDialog chamar={chamar} projeto={pendenteTermo} onDecided={carregar} />}

      {alvo && !pendenteTermo && (
        <>
          {alvo.decisao === "recusado" && (
            <Card><CardContent className="p-4 text-sm">Você escolheu não participar. Está tudo certo: nada é registrado e a sua nota não muda. Se mudar de ideia, fale com o professor.</CardContent></Card>
          )}
          {alvo.decisao === "aceito" && !alvo.vinheta && (
            <Card><CardContent className="p-4 text-sm">O caso ainda não foi publicado. Volte mais tarde.</CardContent></Card>
          )}
          {alvo.decisao === "aceito" && alvo.vinheta?.prazo_vencido && (
            <Card><CardContent className="space-y-1 p-4 text-sm">
              <p className="font-medium">O prazo desta etapa terminou.</p>
              <p className="text-muted-foreground">Nada muda na sua nota. Se você ainda quer responder, fale com o professor.</p>
            </CardContent></Card>
          )}
          {alvo.decisao === "aceito" && alvo.vinheta && !alvo.vinheta.moment && !alvo.vinheta.prazo_vencido && (
            <Card><CardContent className="space-y-1 p-4 text-sm">
              <p className="flex items-center gap-2 font-medium"><ShieldCheck className="h-4 w-4 text-primary" />{alvo.vinheta.feitas.includes("pos") ? "Você já respondeu as duas etapas. Obrigado!" : "Você já respondeu a primeira etapa. Obrigado!"}</p>
              {!alvo.vinheta.feitas.includes("pos") && <p className="text-muted-foreground">A segunda etapa é liberada pelo professor depois da atividade. Volte aqui com o mesmo código.</p>}
            </CardContent></Card>
          )}
          {alvo.decisao === "aceito" && alvo.vinheta?.moment && (
            <FormularioVinheta chamar={chamar} projectId={alvo.project_id} v={alvo.vinheta} onFeito={carregar} />
          )}
        </>
      )}
    </main>
  );
}

function FormularioVinheta({ chamar, projectId, v, onFeito }: { chamar: (b: Record<string, unknown>) => Promise<any>; projectId: string; v: VinhetaDevida; onFeito: () => void }) {
  const [decisao, setDecisao] = useState("");
  const [texto, setTexto] = useState("");
  const [enviando, setEnviando] = useState(false);
  const pronta = !!decisao && texto.trim().length >= 30;

  const enviar = async () => {
    setEnviando(true);
    try {
      const r = await chamar({ action: "vinheta_responder", project_id: projectId, vignette_id: v.vignette_id, moment: v.moment, decision: decisao, justification: texto });
      if (r?.ok === false) toast.error(r.motivo === "ainda_nao" ? "Esta etapa ainda não foi liberada." : r.motivo === "prazo" ? "O prazo desta etapa terminou." : "Não foi possível registrar a resposta.");
      else { toast.success("Resposta registrada. Obrigado!"); onFeito(); }
    } catch (e: any) { toast.error(e?.message || "Não foi possível registrar a resposta."); }
    setEnviando(false);
  };

  return (
    <Card>
      <CardHeader><CardTitle className="text-base">{v.title}</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <p className="text-xs text-muted-foreground">{v.moment === "pre" ? "Primeira etapa (antes da atividade)." : "Segunda etapa (depois da atividade)."}{v.prazo ? ` Prazo: ${new Date(v.prazo).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}.` : ""} Não existe resposta certa: o que interessa é como você pensa. Sua resposta não vale nota.</p>
        <div className="whitespace-pre-wrap rounded-md border bg-muted/30 p-3 text-sm leading-relaxed">{v.scenario}</div>
        <div className="space-y-2">
          <p className="text-sm font-medium">{v.question}</p>
          <RadioGroup value={decisao} onValueChange={setDecisao} className="space-y-2">
            {(v.options || []).map((o) => (
              <div key={o.id} className="flex items-start gap-2 rounded-md border p-2.5">
                <RadioGroupItem id={`pv-op-${o.id}`} value={o.id} className="mt-0.5" />
                <Label htmlFor={`pv-op-${o.id}`} className="text-sm font-normal leading-snug">{o.text}</Label>
              </div>
            ))}
          </RadioGroup>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="pv-just">{v.justification_prompt}</Label>
          <Textarea id="pv-just" rows={8} value={texto} onChange={(e) => setTexto(e.target.value)} maxLength={4000} />
          <p className="text-xs text-muted-foreground">Não escreva seu nome nem o de colegas. {texto.trim().length < 30 ? "Escreva ao menos algumas frases." : ""}</p>
        </div>
        <Button onClick={enviar} disabled={!pronta || enviando}>{enviando && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}Enviar resposta</Button>
      </CardContent>
    </Card>
  );
}
