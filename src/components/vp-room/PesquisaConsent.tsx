import { useState } from "react";
import { Loader2, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { pesquisaAluno, type ProjetoConsent } from "@/lib/pesquisa-aluno";

/** Pergunta obrigatória na entrada: mostra o termo do projeto e pede a decisão. Não fecha sem resposta. */
export function ProjetoConsentDialog({ cvpId, projeto, onDecided }: {
  cvpId: string;
  projeto: ProjetoConsent | null;
  onDecided: () => void;
}) {
  const [salvando, setSalvando] = useState(false);

  const decidir = async (decisao: "aceito" | "recusado") => {
    if (!projeto) return;
    setSalvando(true);
    try {
      const r = await pesquisaAluno(cvpId, { action: "decidir", project_id: projeto.project_id, term_id: projeto.termo.id, decisao });
      if (r?.ok === false) {
        toast.error(r.motivo === "termo_mudou" ? "O termo foi atualizado. Leia a nova versão." : "Não foi possível registrar sua resposta.");
      } else {
        toast.success(decisao === "aceito" ? "Participação registrada. Obrigado!" : "Preferência registrada. Seus dados não serão usados na pesquisa.");
      }
    } catch {
      toast.error("Não foi possível registrar sua resposta.");
    }
    setSalvando(false);
    onDecided();
  };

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

const ROTULO: Record<ProjetoConsent["decisao"], { texto: string; tom: "ok" | "neutral" | "warn" }> = {
  aceito: { texto: "Você aceitou", tom: "ok" },
  recusado: { texto: "Você não aceitou", tom: "neutral" },
  revogado: { texto: "Você retirou o consentimento", tom: "neutral" },
  pendente: { texto: "Sem resposta", tom: "warn" },
};

/** "Minha participação": ver a decisão em cada projeto, retirar o consentimento ou aceitar depois. */
export function MinhaParticipacaoDialog({ cvpId, open, onOpenChange, projetos, onChanged }: {
  cvpId: string;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  projetos: ProjetoConsent[];
  onChanged: () => void;
}) {
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [lendo, setLendo] = useState<string | null>(null);

  const agir = async (p: ProjetoConsent, acao: "revogar" | "aceitar") => {
    setOcupado(p.project_id);
    try {
      const r = acao === "revogar"
        ? await pesquisaAluno(cvpId, { action: "revogar", project_id: p.project_id })
        : await pesquisaAluno(cvpId, { action: "decidir", project_id: p.project_id, term_id: p.termo.id, decisao: "aceito" });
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
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button variant="ghost" size="sm" onClick={() => setLendo(lendo === p.project_id ? null : p.project_id)}>
                    {lendo === p.project_id ? "Ocultar termo" : "Ler o termo"}
                  </Button>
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
