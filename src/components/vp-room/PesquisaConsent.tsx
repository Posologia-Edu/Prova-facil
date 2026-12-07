import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { StatusBadge } from "@/components/ui/status-badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { pesquisaAlunoCred, type ChamarPesquisa, type CredencialPesquisa, type InstrumentoDevido, type ProjetoConsent } from "@/lib/pesquisa-aluno";

const EXPERIENCIA: Record<string, string> = { nenhuma: "Nenhuma", estagio: "Estágio ou prática supervisionada", atua: "Já atuo na área" };
const USO_IA: Record<string, string> = { nunca: "Nunca", raramente: "Raramente", as_vezes: "Às vezes", frequente: "Com frequência" };

/** Perfil opcional do aluno no projeto. Todos os campos podem ficar em branco. */
function PerfilForm({ projectId, chamar, onFim }: { projectId: string; chamar: ChamarPesquisa; onFim: () => void }) {
  const [curso, setCurso] = useState("");
  const [exp, setExp] = useState("");
  const [ia, setIa] = useState("");
  const [salvando, setSalvando] = useState(false);

  // chamar pode mudar a cada renderização da tela que usa o formulário: guarda numa ref para ler o perfil só uma vez.
  const chamarRef = useRef(chamar);
  chamarRef.current = chamar;
  useEffect(() => {
    chamarRef.current({ action: "perfil_ler", project_id: projectId }).then((r) => {
      if (r?.perfil) { setCurso(r.perfil.course || ""); setExp(r.perfil.experience || ""); setIa(r.perfil.ai_use || ""); }
    }).catch(() => { /* perfil é opcional */ });
  }, [projectId]);

  const salvar = async () => {
    setSalvando(true);
    try {
      await chamar({ action: "perfil_salvar", project_id: projectId, course: curso, experience: exp || null, ai_use: ia || null });
      toast.success("Perfil salvo.");
    } catch { toast.error("Não foi possível salvar o perfil."); }
    setSalvando(false);
    onFim();
  };

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">Três perguntas rápidas, todas opcionais. Ajudam a comparar grupos nas análises e você pode deixar qualquer uma em branco.</p>
      <div className="space-y-1.5"><Label htmlFor="pf-curso">Seu curso</Label><Input id="pf-curso" value={curso} onChange={(e) => setCurso(e.target.value)} placeholder="ex.: Farmácia" /></div>
      <div className="space-y-1.5">
        <Label>Experiência prévia com atendimento a pacientes</Label>
        <Select value={exp} onValueChange={setExp}><SelectTrigger><SelectValue placeholder="Prefiro não informar" /></SelectTrigger>
          <SelectContent>{Object.entries(EXPERIENCIA).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent></Select>
      </div>
      <div className="space-y-1.5">
        <Label>Uso de inteligência artificial para estudar</Label>
        <Select value={ia} onValueChange={setIa}><SelectTrigger><SelectValue placeholder="Prefiro não informar" /></SelectTrigger>
          <SelectContent>{Object.entries(USO_IA).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent></Select>
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={onFim} disabled={salvando}>Pular</Button>
        <Button onClick={salvar} disabled={salvando}>{salvando && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}Salvar</Button>
      </div>
    </div>
  );
}

/** Pergunta obrigatória na entrada: mostra o termo do projeto e pede a decisão. Não fecha sem resposta. */
export function ProjetoConsentDialog({ chamar, projeto, onDecided }: {
  chamar: ChamarPesquisa;
  projeto: ProjetoConsent | null;
  onDecided: () => void;
}) {
  const [salvando, setSalvando] = useState(false);
  const [perfilDe, setPerfilDe] = useState<ProjetoConsent | null>(null);

  const decidir = async (decisao: "aceito" | "recusado") => {
    if (!projeto) return;
    setSalvando(true);
    try {
      const r = await chamar({ action: "decidir", project_id: projeto.project_id, term_id: projeto.termo.id, decisao });
      if (r?.ok === false) {
        toast.error(r.motivo === "termo_mudou" ? "O termo foi atualizado. Leia a nova versão." : "Não foi possível registrar sua resposta.");
      } else if (decisao === "aceito") {
        toast.success("Participação registrada. Obrigado!");
        setPerfilDe(projeto);
      } else {
        toast.success("Preferência registrada. Seus dados não serão usados na pesquisa.");
      }
    } catch {
      toast.error("Não foi possível registrar sua resposta.");
    }
    setSalvando(false);
    if (decisao !== "aceito") onDecided();
  };

  // Depois do aceite vem o perfil opcional; a pergunta só some quando ele é salvo ou pulado.
  if (perfilDe) {
    return (
      <Dialog open onOpenChange={() => { /* só fecha salvando ou pulando */ }}>
        <DialogContent className="max-w-md" onInteractOutside={(e) => e.preventDefault()} onEscapeKeyDown={(e) => e.preventDefault()}>
          <DialogHeader><DialogTitle>Seu perfil (opcional)</DialogTitle></DialogHeader>
          <PerfilForm projectId={perfilDe.project_id} chamar={chamar} onFim={() => { setPerfilDe(null); onDecided(); }} />
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open={!!projeto} onOpenChange={() => { /* só fecha respondendo */ }}>
      <DialogContent className="max-w-xl" onInteractOutside={(e) => e.preventDefault()} onEscapeKeyDown={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-primary" /> {projeto?.title || "Pesquisa"}
          </DialogTitle>
          <DialogDescription className="text-left">
            Convite para participar de uma pesquisa. Sua decisão não muda sua nota nem o seu acesso.
          </DialogDescription>
        </DialogHeader>
        <div className="max-h-[50vh] overflow-y-auto whitespace-pre-wrap rounded-md border bg-muted/30 p-3 text-sm leading-relaxed">
          {projeto?.termo.body}
        </div>
        <p className="text-xs text-muted-foreground">
          {projeto?.cep_number ? `Parecer do CEP: ${projeto.cep_number}. ` : ""}Versão do termo: {projeto?.termo.version}.
        </p>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => decidir("recusado")} disabled={salvando}>Não aceito</Button>
          <Button onClick={() => decidir("aceito")} disabled={salvando}>
            {salvando ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <ShieldCheck className="mr-1.5 h-4 w-4" />}
            Aceito participar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Instrumento pré ou pós: uma escala Likert. Pode ser adiada; volta a aparecer na próxima vez. */
export function InstrumentoDialog({ chamar, projectId, instrumento, onFim, onAdiar }: {
  chamar: ChamarPesquisa;
  projectId: string;
  instrumento: InstrumentoDevido | null;
  onFim: () => void;
  onAdiar: () => void;
}) {
  const [resp, setResp] = useState<Record<string, number>>({});
  const [enviando, setEnviando] = useState(false);
  useEffect(() => { setResp({}); }, [instrumento?.instrument_id, instrumento?.moment]);
  if (!instrumento) return null;
  const pontos = Array.from({ length: instrumento.scale_max - instrumento.scale_min + 1 }, (_, i) => instrumento.scale_min + i);
  const completo = instrumento.items.every((it) => resp[it.id] !== undefined);
  const rotulo = (v: number) => instrumento.scale_labels?.[String(v)];

  const enviar = async () => {
    setEnviando(true);
    try {
      const r = await chamar({ action: "instrumento_responder", project_id: projectId, instrument_id: instrumento.instrument_id, moment: instrumento.moment, answers: resp });
      if (r?.ok === false) toast.error("Não foi possível registrar agora. Você pode tentar mais tarde.");
      else toast.success("Respostas registradas. Obrigado!");
    } catch { toast.error("Não foi possível registrar suas respostas."); }
    setEnviando(false);
    onFim();
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onAdiar(); }}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{instrumento.title}</DialogTitle>
          <DialogDescription className="text-left">
            {instrumento.moment === "pre" ? "Antes da atividade. " : "Depois da atividade. "}
            {instrumento.instructions || "Diga o quanto concorda com cada afirmação."} Não há resposta certa e ela não muda sua nota.
          </DialogDescription>
        </DialogHeader>
        <div className="max-h-[55vh] space-y-4 overflow-y-auto pr-1">
          {instrumento.items.map((it, n) => (
            <div key={it.id} className="space-y-2 rounded-md border p-3">
              <p className="text-sm">{n + 1}. {it.text}</p>
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={it.text}>
                {pontos.map((v) => (
                  <button
                    key={v} type="button" role="radio" aria-checked={resp[it.id] === v}
                    onClick={() => setResp({ ...resp, [it.id]: v })}
                    className={`min-w-10 rounded-md border px-3 py-1.5 text-sm transition-colors ${resp[it.id] === v ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted"}`}
                    title={rotulo(v) || undefined}
                  >{v}</button>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                {rotulo(instrumento.scale_min) ? `${instrumento.scale_min} = ${rotulo(instrumento.scale_min)}` : ""}
                {rotulo(instrumento.scale_min) && rotulo(instrumento.scale_max) ? " · " : ""}
                {rotulo(instrumento.scale_max) ? `${instrumento.scale_max} = ${rotulo(instrumento.scale_max)}` : ""}
              </p>
            </div>
          ))}
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onAdiar} disabled={enviando}>Responder depois</Button>
          <Button onClick={enviar} disabled={!completo || enviando}>{enviando && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}Enviar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Mostra o primeiro instrumento devido de qualquer projeto, sem repetir os que o aluno adiou nesta visita. */
export function InstrumentosDevidos({ chamar, projetos, onFim, bloqueado }: {
  chamar: ChamarPesquisa;
  projetos: ProjetoConsent[];
  onFim: () => void;
  /** Não mostra enquanto outra pergunta (o termo) está aberta. */
  bloqueado?: boolean;
}) {
  const [adiados, setAdiados] = useState<string[]>([]);
  if (bloqueado) return null;
  for (const p of projetos) {
    const alvo = (p.instrumentos || []).find((i) => !adiados.includes(`${i.instrument_id}:${i.moment}`));
    if (alvo) {
      return <InstrumentoDialog chamar={chamar} projectId={p.project_id} instrumento={alvo} onFim={onFim} onAdiar={() => setAdiados([...adiados, `${alvo.instrument_id}:${alvo.moment}`])} />;
    }
  }
  return null;
}

const ROTULO: Record<ProjetoConsent["decisao"], { texto: string; tom: "ok" | "neutral" | "warn" }> = {
  aceito: { texto: "Você aceitou", tom: "ok" },
  recusado: { texto: "Você não aceitou", tom: "neutral" },
  revogado: { texto: "Você retirou o consentimento", tom: "neutral" },
  pendente: { texto: "Sem resposta", tom: "warn" },
};

/** "Minha participação": ver a decisão em cada projeto, retirar o consentimento ou aceitar depois. */
export function MinhaParticipacaoDialog({ chamar, open, onOpenChange, projetos, onChanged }: {
  chamar: ChamarPesquisa;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  projetos: ProjetoConsent[];
  onChanged: () => void;
}) {
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [lendo, setLendo] = useState<string | null>(null);
  const [perfil, setPerfil] = useState<string | null>(null);

  const agir = async (p: ProjetoConsent, acao: "revogar" | "aceitar") => {
    setOcupado(p.project_id);
    try {
      const r = acao === "revogar"
        ? await chamar({ action: "revogar", project_id: p.project_id })
        : await chamar({ action: "decidir", project_id: p.project_id, term_id: p.termo.id, decisao: "aceito" });
      if (r?.ok === false) toast.error("Não foi possível atualizar. Recarregue a página e tente de novo.");
      else toast.success(acao === "revogar" ? "Consentimento retirado. Seus dados não entram mais nas análises." : "Participação registrada. Obrigado!");
    } catch {
      toast.error("Não foi possível atualizar sua participação.");
    }
    setOcupado(null);
    onChanged();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-primary" /> Minha participação em pesquisa</DialogTitle>
          <DialogDescription className="text-left">
            Você pode mudar de ideia quando quiser. Retirar o consentimento vale para as análises daqui para frente; resultados já
            publicados de forma agregada não podem ser desfeitos.
          </DialogDescription>
        </DialogHeader>
        <div className="flex max-h-[55vh] flex-col gap-3 overflow-y-auto">
          {projetos.map((p) => {
            const r = ROTULO[p.decisao];
            return (
              <div key={p.project_id} className="rounded-md border p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-medium">{p.title}</p>
                  <StatusBadge tone={r.tom}>{r.texto}</StatusBadge>
                </div>
                {lendo === p.project_id && (
                  <div className="mt-2 max-h-48 overflow-y-auto whitespace-pre-wrap rounded border bg-muted/30 p-2 text-xs leading-relaxed">{p.termo.body}</div>
                )}
                {perfil === p.project_id && (
                  <div className="mt-3 rounded border p-3"><PerfilForm projectId={p.project_id} chamar={chamar} onFim={() => setPerfil(null)} /></div>
                )}
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button variant="ghost" size="sm" onClick={() => setLendo(lendo === p.project_id ? null : p.project_id)}>
                    {lendo === p.project_id ? "Ocultar termo" : "Ler o termo"}
                  </Button>
                  {p.decisao === "aceito" && (
                    <Button variant="ghost" size="sm" onClick={() => setPerfil(perfil === p.project_id ? null : p.project_id)}>Meu perfil</Button>
                  )}
                  {p.decisao === "aceito" ? (
                    <Button variant="outline" size="sm" disabled={ocupado === p.project_id} onClick={() => agir(p, "revogar")}>Retirar meu consentimento</Button>
                  ) : (
                    <Button size="sm" disabled={ocupado === p.project_id} onClick={() => agir(p, "aceitar")}>Aceito participar</Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Pergunta do termo para os módulos fora do Paciente Virtual (anamnese, SOAP, reconciliação, documentação, Júri).
 * Fica ao lado da página do aluno: lê o PIN e o e-mail que a página guarda na sessão do navegador ao entrar, e só
 * aparece se a turma tem projeto ativo com este módulo. Não altera nada da página.
 */
export function PesquisaConsentGate({ modulo, pinKey, emailKey, pinParam, sessionParam }: {
  modulo: CredencialPesquisa["modulo"];
  pinKey?: string;
  emailKey: string;
  /** Júri: o PIN vem do endereço (parâmetro da rota) e não da sessão. */
  pinParam?: string;
  /** Prova: o id da sessão vem do endereço (a última parte do caminho) e não há PIN. */
  sessionParam?: boolean;
}) {
  const [cred, setCred] = useState<CredencialPesquisa | null>(null);
  const [projetos, setProjetos] = useState<ProjetoConsent[]>([]);
  const [aberto, setAberto] = useState(false);

  // A página grava o PIN e o e-mail só depois que o aluno entra: espera ficarem disponíveis.
  useEffect(() => {
    const ler = () => {
      try {
        const email = (sessionStorage.getItem(emailKey) || "").trim().toLowerCase();
        if (sessionParam) {
          const sessionId = decodeURIComponent(window.location.pathname.split("/").filter(Boolean).pop() || "");
          setCred((cur) => (email && sessionId ? (cur && cur.email === email && cur.sessionId === sessionId ? cur : { modulo, pin: "", email, sessionId }) : null));
          return;
        }
        const pin = pinParam
          ? decodeURIComponent(window.location.pathname.split("/").filter(Boolean).pop() || "")
          : (sessionStorage.getItem(pinKey || "") || "").trim();
        setCred((cur) => (email && pin ? (cur && cur.email === email && cur.pin === pin ? cur : { modulo, pin, email }) : null));
      } catch { /* sem armazenamento */ }
    };
    ler();
    const t = setInterval(ler, 2000);
    return () => clearInterval(t);
  }, [modulo, pinKey, emailKey, pinParam, sessionParam]);

  const chamar = useCallback<ChamarPesquisa>((body) => (cred ? pesquisaAlunoCred(cred, body) : Promise.reject(new Error("sem_credencial"))), [cred]);

  const carregar = useCallback(async () => {
    if (!cred) return;
    try {
      const r = await pesquisaAlunoCred(cred, { action: "pendentes" });
      setProjetos(r?.ok ? (r.projetos as ProjetoConsent[]) : []);
    } catch { setProjetos([]); }
  }, [cred]);

  // O instrumento "pós" aparece depois que o aluno conclui a atividade: confere de tempos em tempos.
  useEffect(() => {
    void carregar();
    const t = setInterval(() => { void carregar(); }, 25000);
    return () => clearInterval(t);
  }, [carregar]);

  const pendente = projetos.find((p) => p.decisao === "pendente") || null;
  if (!cred || projetos.length === 0) return null;
  return (
    <>
      <ProjetoConsentDialog chamar={chamar} projeto={pendente} onDecided={() => { void carregar(); }} />
      <InstrumentosDevidos chamar={chamar} projetos={projetos} bloqueado={!!pendente} onFim={() => { void carregar(); }} />
      <MinhaParticipacaoDialog chamar={chamar} open={aberto} onOpenChange={setAberto} projetos={projetos} onChanged={() => { void carregar(); }} />
      <Button
        variant="outline" size="sm"
        className="fixed bottom-3 left-3 z-40 bg-background shadow"
        style={{ bottom: "max(0.75rem, env(safe-area-inset-bottom, 0px))" }}
        onClick={() => setAberto(true)} title="Ver ou mudar sua decisão sobre a pesquisa"
      >
        <ShieldCheck className="mr-1.5 h-3.5 w-3.5" />Minha participação
      </Button>
    </>
  );
}
