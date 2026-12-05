import { useState } from "react";
import { Loader2, PenLine } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

type Props = {
  /** Área da sala: reconciliation, documentation, soap, simulation, nursing... (define de quem é a sala). */
  area: string;
  roomId: string;
  /** Correção item a item (o texto que o professor copiaria para o Gemini). */
  correcaoTexto: string;
  /** Nota final de 0 a 10, só para dosar o tamanho do texto. */
  nota: number | null;
  /** Texto que já está no campo de feedback; se houver, pede confirmação antes de substituir. */
  valorAtual: string;
  onGerado: (texto: string) => void;
  contexto?: string;
  destinatario?: "dupla" | "aluno";
};

/**
 * Escreve o feedback final no tom do professor, a partir da correção e das anotações dele (opcionais).
 * É o passo que antes era feito colando a correção no Gemini. O resultado é um rascunho que o professor edita e envia.
 */
export default function EscreverFeedback({ area, roomId, correcaoTexto, nota, valorAtual, onGerado, contexto, destinatario = "dupla" }: Props) {
  const [anotacoes, setAnotacoes] = useState("");
  const [aberto, setAberto] = useState(false);
  const [gerando, setGerando] = useState(false);

  const gerar = async () => {
    if (!correcaoTexto.trim() && !anotacoes.trim()) {
      toast({ title: "Nada para escrever", description: "Corrija com a IA primeiro ou escreva suas anotações.", variant: "destructive" });
      return;
    }
    if (valorAtual.trim() && !window.confirm("O campo de feedback já tem texto. Substituir pelo texto novo?")) return;
    setGerando(true);
    try {
      const { data, error } = await supabase.functions.invoke("write-dupla-feedback", {
        body: { area, room_id: roomId, correcao_texto: correcaoTexto, nota, notas_professor: anotacoes, destinatario, contexto },
      });
      if (error || data?.error) throw new Error(data?.error || error?.message || "Falha ao escrever");
      onGerado(String(data.feedback || ""));
      const avisos: string[] = Array.isArray(data.avisos) ? data.avisos : [];
      toast({
        title: "Texto escrito",
        description: avisos.length ? `Leia com atenção: ${avisos.join("; ")}.` : "É um rascunho: leia, ajuste do seu jeito e envie.",
      });
    } catch (e: any) {
      toast({ title: "Não foi possível escrever o feedback", description: e.message, variant: "destructive" });
    } finally {
      setGerando(false);
    }
  };

  return (
    <div className="space-y-2 rounded-md border border-dashed p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">Escreve o texto final para a {destinatario === "dupla" ? "dupla" : "pessoa"} a partir da correção. Você revisa antes de enviar.</p>
        <div className="flex gap-2">
          <Button type="button" size="sm" variant="ghost" onClick={() => setAberto((v) => !v)}>{aberto ? "Ocultar anotações" : "Minhas anotações"}</Button>
          <Button type="button" size="sm" variant="outline" onClick={gerar} disabled={gerando}>
            {gerando ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <PenLine className="mr-1 h-3.5 w-3.5" />}
            Escrever feedback
          </Button>
        </div>
      </div>
      {aberto && (
        <div className="space-y-1">
          <Label className="text-xs">Suas anotações (opcional). O que você quer que apareça ou que a IA não percebeu; elas mandam sobre a correção.</Label>
          <Textarea value={anotacoes} onChange={(e) => setAnotacoes(e.target.value)} rows={3} placeholder="Ex.: o ponto principal foi o omeprazol; elogiar a BPMH completa; pedir que revisem o horário da metformina." />
        </div>
      )}
    </div>
  );
}
