import { Link, Navigate, useParams } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowLeft, ArrowRight, Check, Ban, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LandingFooter } from "@/components/LandingFooter";
import { EASE, NAVY_BG, Reveal, Eyebrow, LandingNav, useLandingTheme } from "@/components/landing/landing-shared";
import { PAGINAS, REFS } from "@/lib/pesquisa-publica-content";
import { SeloPill } from "./PesquisaEducacional";

function Bloco({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section className="border-b border-border py-12 md:py-14">
      <div className="container mx-auto grid gap-6 px-4 lg:grid-cols-[260px_1fr]">
        <h2 className="font-heading text-2xl font-semibold leading-tight tracking-tight [text-wrap:balance] lg:sticky lg:top-28 lg:self-start">{titulo}</h2>
        <div className="min-w-0">{children}</div>
      </div>
    </section>
  );
}

const Lista = ({ itens, icone }: { itens: string[]; icone?: "check" | "ban" | "alerta" }) => (
  <ul className="flex flex-col gap-2.5">
    {itens.map((t) => (
      <li key={t} className="flex gap-3 text-sm leading-relaxed">
        {icone === "ban" ? <Ban className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
          : icone === "alerta" ? <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-accent-ink dark:text-highlight" />
          : <Check className="mt-0.5 h-4 w-4 shrink-0 text-accent-ink dark:text-highlight" />}
        <span>{t}</span>
      </li>
    ))}
  </ul>
);

/** Números das referências citadas na linha, apontando para a lista no fim da página. */
function Citas({ ids, todas }: { ids?: string[]; todas: string[] }) {
  if (!ids?.length) return null;
  return (
    <span className="ml-1 whitespace-nowrap font-mono text-xs text-muted-foreground">
      {ids.map((id, i) => {
        const n = todas.indexOf(id) + 1;
        return n ? <a key={id} href={`#ref-${id}`} className="text-accent-ink hover:underline dark:text-highlight">{i ? "," : "["}{n}{i === ids.length - 1 ? "]" : ""}</a> : null;
      })}
    </span>
  );
}

export default function PesquisaEducacionalModulo() {
  const { slug = "" } = useParams();
  const reduce = useReducedMotion();
  useLandingTheme();
  const p = PAGINAS[slug];
  if (!p) return <Navigate to="/pesquisa-educacional" replace />;

  return (
    <div className="landing-root min-h-screen overflow-x-clip bg-background text-foreground">
      <LandingNav />

      <section className="relative overflow-hidden pb-14 pt-32 text-white md:pb-16 md:pt-36" style={{ background: NAVY_BG }}>
        <div className="container relative mx-auto px-4">
          <motion.div initial={reduce ? false : { opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease: EASE }} className="flex max-w-3xl flex-col gap-4">
            <Link to="/pesquisa-educacional" className="inline-flex w-fit items-center gap-1.5 text-sm text-white/70 hover:text-white"><ArrowLeft className="h-4 w-4" />Pesquisa educacional</Link>
            <Eyebrow light>Pesquisa educacional</Eyebrow>
            <h1 className="font-heading text-4xl font-semibold leading-[1.08] tracking-tight [text-wrap:balance] md:text-5xl">{p.titulo}</h1>
            <p className="text-lg leading-relaxed text-white/70">{p.intro}</p>
          </motion.div>
        </div>
      </section>

      <Bloco titulo="O que o aluno faz"><Lista itens={p.aluno} /></Bloco>

      <Bloco titulo="O que é coletado">
        <div className="flex flex-col gap-6">
          <Lista itens={p.coleta} />
          <div className="flex flex-col gap-2.5 rounded-xl border border-border bg-card p-5">
            <h3 className="font-heading text-base font-semibold">O que nunca é coletado</h3>
            <Lista itens={p.nunca} icone="ban" />
          </div>
        </div>
      </Bloco>

      <Bloco titulo="Como é analisado">
        <div className="flex flex-col gap-4">
          {p.analises.map((a) => (
            <Reveal key={a.nome}>
              <div className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-5">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-heading text-lg font-semibold tracking-tight">{a.nome}</h3>
                  <SeloPill selo={a.selo} />
                </div>
                <p className="text-sm leading-relaxed text-muted-foreground">{a.desc}<Citas ids={a.refs} todas={p.refs} /></p>
              </div>
            </Reveal>
          ))}
        </div>
      </Bloco>

      <Bloco titulo="Estudos possíveis">
        <p className="mb-4 text-sm text-muted-foreground">São desenhos que o sistema permite montar, não resultados. Nenhum estudo foi concluído com esses recursos.</p>
        <div className="grid gap-4 md:grid-cols-2">
          {p.estudos.map((e) => (
            <div key={e.titulo} className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-5">
              <h3 className="font-heading text-base font-semibold tracking-tight">{e.titulo}</h3>
              <p className="text-sm leading-relaxed text-muted-foreground">{e.desc}<Citas ids={e.refs} todas={p.refs} /></p>
            </div>
          ))}
        </div>
      </Bloco>

      <Bloco titulo="Limites e o que ainda depende de validação"><Lista itens={p.limites} icone="alerta" /></Bloco>

      <Bloco titulo="Referências">
        <ol className="flex list-none flex-col gap-2 text-sm leading-relaxed text-muted-foreground">
          <ListaRefsNumeradas ids={p.refs} />
        </ol>
      </Bloco>

      <section className="py-14 md:py-20">
        <div className="container mx-auto px-4">
          <div className="mx-auto flex max-w-4xl flex-col items-center gap-5 rounded-3xl p-10 text-center text-white" style={{ background: NAVY_BG }}>
            <h2 className="font-heading text-2xl font-semibold tracking-tight md:text-3xl">Quer usar este módulo em um estudo?</h2>
            <div className="flex flex-wrap justify-center gap-3">
              <Link to="/auth?tab=signup"><Button size="lg" className="gap-2 bg-highlight text-[#1a1303] hover:brightness-95">Criar um projeto de pesquisa<ArrowRight className="h-4 w-4" /></Button></Link>
              <Link to="/pesquisa-educacional"><Button size="lg" variant="outline" className="border-white/25 bg-transparent text-white hover:bg-white/10 hover:text-white">Ver todos os módulos</Button></Link>
            </div>
          </div>
        </div>
      </section>

      <LandingFooter />
    </div>
  );
}

function ListaRefsNumeradas({ ids }: { ids: string[] }) {
  return (
    <>
      {ids.map((id, i) => (
        <li key={id} id={`ref-${id}`} className="flex gap-2">
          <span className="shrink-0 font-mono text-xs">[{i + 1}]</span>
          <span className="min-w-0"><ListaRefsItem id={id} /></span>
        </li>
      ))}
    </>
  );
}

function ListaRefsItem({ id }: { id: string }) {
  const r = REFS[id];
  if (!r) return null;
  return (
    <>
      {r.texto}{" "}
      {r.url && <a href={r.url} target="_blank" rel="noopener noreferrer" className="break-all text-accent-ink underline underline-offset-2 dark:text-highlight">{r.url.replace(/^https?:\/\//, "")}</a>}
    </>
  );
}
