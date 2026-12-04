import { useState } from "react";
import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

// Aba "Rubrica e metodologia" da sala de um módulo da simulação realística: método de cada etapa, composição da nota e a
// rubrica completa (critérios, pesos e níveis). O conteúdo vem das MESMAS constantes que geram os formulários e a nota,
// então esta página nunca diverge do que vale nota.

export type EtapaMetodo = {
  n: string;
  titulo: string;
  duracao: string;
  quem: string;
  objetivo: string;
  metodo: string;
  professor: string[];
  alunos: string[];
  evidencia: string;
  cuidado?: string;
};

export type CriterioRubrica = {
  label: string;
  peso: number;
  /** Os 5 níveis (0 a 4), quando existem. */
  niveis?: string[];
  /** Texto livre de âncora (observador: Sim, Parcial, Não). */
  descricao?: string;
  /** Texto de "não se aplica", quando o critério aceita. */
  naoSeAplica?: string;
  /** Só vale em condição especial (ex.: aconselhamento com paciente virtual). */
  condicao?: string;
};

export type DominioRubrica = { dominio: string; criterios: CriterioRubrica[] };

export type InstrumentoRubrica = {
  id: string;
  nome: string;
  quem: string;
  escala: string;
  /** Esconde "soma N" quando os pesos não somam 10 por desenho (extras, revisão de pesos iguais). */
  semSoma?: boolean;
  dominios: DominioRubrica[];
};

export type ComposicaoNota = {
  resumo: string;
  partes: { nome: string; pct: number; detalhe?: string }[];
  regras: string[];
};

export type ConteudoRubrica = {
  modulo: string;
  formato: string;
  etapas: EtapaMetodo[];
  nota: ComposicaoNota;
  instrumentos: InstrumentoRubrica[];
};

const fmt = (n: number) => String(n).replace(".", ",");
const somaPesos = (i: InstrumentoRubrica) => i.dominios.reduce((s, d) => s + d.criterios.reduce((x, c) => x + c.peso, 0), 0);
const qtdCriterios = (i: InstrumentoRubrica) => i.dominios.reduce((s, d) => s + d.criterios.length, 0);
const CORES = ["bg-primary", "bg-highlight", "bg-muted-foreground", "bg-success"];

export function RubricaMetodologia({ conteudo }: { conteudo: ConteudoRubrica }) {
  const [etapaSel, setEtapaSel] = useState(0);
  const [instSel, setInstSel] = useState(0);
  const [abrirTodos, setAbrirTodos] = useState(false);
  const etapa = conteudo.etapas[etapaSel];
  const inst = conteudo.instrumentos[instSel];

  return (
    <div className="space-y-8 print:space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-xl font-semibold text-foreground">Rubrica e metodologia: {conteudo.modulo}</h2>
          <p className="text-sm text-muted-foreground max-w-3xl">{conteudo.formato}</p>
        </div>
        <div className="flex gap-2 print:hidden">
          <Button variant="outline" size="sm" onClick={() => setAbrirTodos((v) => !v)}>{abrirTodos ? "Recolher os níveis" : "Abrir todos os níveis"}</Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              // O PDF precisa dos níveis abertos: abre, imprime e devolve o estado.
              const antes = abrirTodos;
              setAbrirTodos(true);
              setTimeout(() => { window.print(); setAbrirTodos(antes); }, 150);
            }}
          >
            <Printer className="h-4 w-4 mr-1.5" />Imprimir ou salvar em PDF
          </Button>
        </div>
      </div>

      {/* Etapas */}
      <section className="space-y-3">
        <h3 className="text-base font-semibold text-foreground">Etapas e método</h3>
        <div className="grid gap-2 grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 print:hidden" role="group" aria-label="Etapas">
          {conteudo.etapas.map((e, i) => (
            <button
              key={e.n}
              type="button"
              aria-pressed={i === etapaSel}
              onClick={() => setEtapaSel(i)}
              className={`text-left rounded-lg border p-2.5 transition-colors ${i === etapaSel ? "bg-primary text-primary-foreground border-primary" : "bg-card hover:bg-muted"}`}
            >
              <span className="block text-[11px] font-mono opacity-80">{e.n}</span>
              <span className="block text-sm font-medium leading-tight">{e.titulo}</span>
              <span className="block text-[11px] font-mono opacity-80 mt-0.5">{e.duracao}</span>
            </button>
          ))}
        </div>
        <div className="hidden print:block space-y-4">
          {conteudo.etapas.map((e) => <EtapaPainel key={e.n} etapa={e} />)}
        </div>
        <div className="print:hidden" aria-live="polite">{etapa && <EtapaPainel etapa={etapa} />}</div>
      </section>

      {/* Nota */}
      <section className="space-y-3">
        <h3 className="text-base font-semibold text-foreground">Como a nota é calculada</h3>
        <p className="text-sm text-muted-foreground max-w-3xl">{conteudo.nota.resumo}</p>
        <div className="flex h-14 overflow-hidden rounded-lg border" role="img" aria-label={conteudo.nota.partes.map((p) => `${p.nome} ${p.pct}%`).join(", ")}>
          {conteudo.nota.partes.map((p, i) => (
            <div key={p.nome} style={{ width: `${p.pct}%` }} className={`${CORES[i % CORES.length]} text-primary-foreground grid place-content-center text-center px-1 min-w-0`}>
              <span className="text-xs font-semibold truncate">{p.nome}</span>
              <span className="text-[11px] opacity-90">{p.pct}%</span>
            </div>
          ))}
        </div>
        <ul className="list-disc pl-5 space-y-1 text-sm text-muted-foreground max-w-3xl">
          {conteudo.nota.partes.filter((p) => p.detalhe).map((p) => <li key={p.nome}><strong className="text-foreground">{p.nome}:</strong> {p.detalhe}</li>)}
          {conteudo.nota.regras.map((r) => <li key={r}>{r}</li>)}
        </ul>
      </section>

      {/* Rubrica */}
      <section className="space-y-3">
        <h3 className="text-base font-semibold text-foreground">Rubrica</h3>
        <div className="flex flex-wrap gap-2 print:hidden" role="group" aria-label="Instrumento">
          {conteudo.instrumentos.map((it, i) => (
            <button
              key={it.id}
              type="button"
              aria-pressed={i === instSel}
              onClick={() => setInstSel(i)}
              className={`rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors ${i === instSel ? "border-foreground shadow-[inset_0_-3px_0_hsl(var(--foreground))]" : "bg-card hover:bg-muted"}`}
            >
              {it.nome}
            </button>
          ))}
        </div>
        <div className="hidden print:block space-y-6">
          {conteudo.instrumentos.map((it) => <InstrumentoPainel key={it.id} inst={it} abrir />)}
        </div>
        <div className="print:hidden">{inst && <InstrumentoPainel inst={inst} abrir={abrirTodos} />}</div>
      </section>
    </div>
  );
}

function EtapaPainel({ etapa }: { etapa: EtapaMetodo }) {
  return (
    <Card className="p-5 space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 className="text-base font-semibold text-foreground">{etapa.n} · {etapa.titulo}</h4>
        <span className="text-xs text-muted-foreground font-mono">{etapa.duracao} · {etapa.quem}</span>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <Bloco titulo="Objetivo"><p>{etapa.objetivo}</p></Bloco>
        <Bloco titulo="Método"><p>{etapa.metodo}</p></Bloco>
        <Bloco titulo="O professor faz"><Lista itens={etapa.professor} /></Bloco>
        <Bloco titulo="Os alunos fazem"><Lista itens={etapa.alunos} /></Bloco>
      </div>
      <p className="text-sm"><strong>Evidência produzida:</strong> <span className="text-muted-foreground">{etapa.evidencia}</span></p>
      {etapa.cuidado && <p className="text-sm rounded-md bg-muted px-3 py-2"><strong>Cuidado:</strong> {etapa.cuidado}</p>}
    </Card>
  );
}

function Bloco({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1 text-sm text-muted-foreground min-w-0">
      <p className="text-[11px] font-mono uppercase tracking-wider">{titulo}</p>
      {children}
    </div>
  );
}

function Lista({ itens }: { itens: string[] }) {
  return <ul className="list-disc pl-5 space-y-1">{itens.map((t) => <li key={t}>{t}</li>)}</ul>;
}

function InstrumentoPainel({ inst, abrir }: { inst: InstrumentoRubrica; abrir: boolean }) {
  return (
    <div className="space-y-3 break-inside-avoid-page">
      <div className="space-y-0.5">
        <h4 className="text-base font-semibold text-foreground">{inst.nome}</h4>
        <p className="text-sm text-muted-foreground">
          {inst.quem} · {inst.escala} · {qtdCriterios(inst)} critérios{inst.semSoma ? "" : ` · soma ${fmt(somaPesos(inst))}`}
        </p>
      </div>
      {inst.dominios.map((d) => (
        <div key={d.dominio} className="space-y-2">
          <h5 className="text-sm font-semibold text-foreground">
            {d.dominio} <span className="text-xs font-normal text-muted-foreground font-mono">peso {fmt(d.criterios.reduce((s, c) => s + c.peso, 0))}</span>
          </h5>
          {d.criterios.map((c) => <CriterioLinha key={c.label} c={c} abrir={abrir} />)}
        </div>
      ))}
    </div>
  );
}

function CriterioLinha({ c, abrir }: { c: CriterioRubrica; abrir: boolean }) {
  const temDetalhe = !!(c.niveis || c.descricao || c.naoSeAplica || c.condicao);
  const cabeca = (
    <>
      <span className="flex-1 min-w-0 text-sm text-foreground">{c.label}</span>
      <span className="flex-none text-xs font-mono rounded-full bg-muted px-2 py-0.5">peso {fmt(c.peso)}</span>
    </>
  );
  if (!temDetalhe) return <div className="flex items-start justify-between gap-3 rounded-lg border bg-card px-4 py-2.5">{cabeca}</div>;
  return (
    <details className="group rounded-lg border bg-card overflow-hidden" open={abrir || undefined}>
      <summary className="flex items-start justify-between gap-3 px-4 py-2.5 cursor-pointer list-none [&::-webkit-details-marker]:hidden group-open:bg-muted group-open:border-b">{cabeca}</summary>
      {c.niveis && (
        <div className="grid gap-px bg-border sm:grid-cols-5">
          {c.niveis.map((n, i) => (
            <div key={i} className="bg-card p-3 text-xs text-muted-foreground">
              <b className="block font-mono text-[11px] mb-1">{i}{i === 0 ? " · 0%" : i === 4 ? " · 100%" : ""}</b>
              {n.charAt(0).toUpperCase() + n.slice(1)}
            </div>
          ))}
        </div>
      )}
      {c.descricao && <p className="px-4 py-2.5 text-xs text-muted-foreground">{c.descricao}</p>}
      {c.condicao && <p className="px-4 py-2 text-xs text-muted-foreground border-t">{c.condicao}</p>}
      {c.naoSeAplica && <p className="px-4 py-2 text-xs text-muted-foreground border-t">{c.naoSeAplica}</p>}
    </details>
  );
}
