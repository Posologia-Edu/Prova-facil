import { useEffect, useState } from "react";
import { abrirCorrecaoCadeia, type CorrecaoCadeiaEstado, type ModuloCadeia } from "@/lib/pesquisa-correcao";

/** Consulta se a resposta está em um experimento de correção (e em que braço). Falha silenciosa: fora de experimento nada muda. */
export function useCorrecaoCadeia(modulo: ModuloCadeia, responseId: string) {
  const [estado, setEstado] = useState<CorrecaoCadeiaEstado | null>(null);
  useEffect(() => {
    let vivo = true;
    setEstado(null);
    abrirCorrecaoCadeia(modulo, responseId).then((e) => { if (vivo) setEstado(e); }).catch(() => { if (vivo) setEstado({ experimento: false }); });
    return () => { vivo = false; };
  }, [modulo, responseId]);
  const cego = !!estado?.experimento && estado.arm === "cego" && !estado.revelada;
  return { estado, setEstado, cego };
}
