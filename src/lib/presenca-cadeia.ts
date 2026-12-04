import { normalizarEmail } from "@/lib/aluno-email";

// Presença do aluno nas 4 etapas da simulação realística (anamnese → SOAP → Reconciliação → Documentação).
// feita: entregou; reserva: fez com um paciente do sistema porque faltou à etapa anterior; pendente: está na sala, ainda não entregou;
// faltou: não está na sala da etapa; null: a sala daquela etapa não está ligada à cadeia.

export type EstadoPresenca = "feita" | "reserva" | "pendente" | "faltou";
export const ETAPAS_CADEIA = ["Anamnese", "SOAP", "Reconciliação", "Documentação"] as const;

export type ParticipanteCadeia = {
  id: string;
  student_name: string;
  student_email?: string | null;
  pair_index?: number | null;
  paciente_reserva?: boolean | null;
};

export type EtapaCadeia = {
  participantes: ParticipanteCadeia[];
  /** Participantes que entregaram (anamnese e SOAP: por participante). */
  entregues?: Set<string>;
  /** Duplas que entregaram (Reconciliação e Documentação: por pair_index). */
  duplasEntregues?: Set<number>;
};

export type LinhaPresenca = { chave: string; nome: string; email: string; etapas: (EstadoPresenca | null)[] };

const chaveDe = (p: ParticipanteCadeia) => normalizarEmail(p.student_email) || `nome:${p.student_name.trim().toLowerCase()}`;

function estado(etapa: EtapaCadeia | null, chave: string): EstadoPresenca | null {
  if (!etapa) return null;
  const p = etapa.participantes.find((x) => chaveDe(x) === chave);
  if (!p) return "faltou";
  if (p.paciente_reserva) return "reserva";
  const entregou = etapa.entregues?.has(p.id) || (p.pair_index != null && p.pair_index >= 0 && !!etapa.duplasEntregues?.has(p.pair_index));
  return entregou ? "feita" : "pendente";
}

export function montarPresenca(etapas: (EtapaCadeia | null)[]): LinhaPresenca[] {
  const linhas = new Map<string, LinhaPresenca>();
  for (const e of etapas) {
    for (const p of e?.participantes || []) {
      const chave = chaveDe(p);
      if (!linhas.has(chave)) linhas.set(chave, { chave, nome: p.student_name, email: normalizarEmail(p.student_email), etapas: [] });
    }
  }
  for (const l of linhas.values()) l.etapas = etapas.map((e) => estado(e, l.chave));
  return [...linhas.values()].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}
