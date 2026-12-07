import { Link } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowRight, BadgeCheck, FlaskConical, Mail, ShieldCheck, Ban } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LandingFooter } from "@/components/LandingFooter";
import { useLanguage } from "@/i18n/LanguageContext";
import { EASE, NAVY_BG, Reveal, Eyebrow, LandingNav, useLandingTheme } from "@/components/landing/landing-shared";
import { CONTATO, REFS, SLUGS_MODULOS, SLUG_TRANSVERSAL, conteudoPesquisa, type Selo, type UiPesquisa } from "@/lib/pesquisa-publica-content";

export function SeloPill({ selo, ui }: { selo: Selo; ui: UiPesquisa }) {
  const tom = selo === "disponivel" ? "bg-brand-soft text-brand-text" : selo === "teste" ? "bg-highlight/15 text-accent-ink dark:text-highlight" : "border border-border text-muted-foreground";
  return <span title={ui.selos[selo].texto} className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 font-mono text-[11px] font-medium ${tom}`}>{ui.selos[selo].rotulo}</span>;
}

export function ItemRef({ id }: { id: string }) {
  const r = REFS[id];
  if (!r) return null;
  return (
    <>
      {r.texto}{" "}
      {r.url && <a href={r.url} target="_blank" rel="noopener noreferrer" className="break-all text-accent-ink underline underline-offset-2 dark:text-highlight">{r.url.replace(/^https?:\/\//, "")}</a>}
    </>
  );
}

export default function PesquisaEducacional() {
  const { language } = useLanguage();
  const c = conteudoPesquisa(language);
  const { ui, hub } = c;
  const reduce = useReducedMotion();
  useLandingTheme();
  const transversal = c.paginas[SLUG_TRANSVERSAL];

  return (
    <div className="landing-root min-h-screen overflow-x-clip bg-background text-foreground">
      <LandingNav />

      <section className="relative overflow-hidden pb-16 pt-32 text-white md:pb-20 md:pt-40" style={{ background: NAVY_BG }}>
        <div className="pointer-events-none absolute -right-40 -top-40 h-[480px] w-[480px] rounded-full opacity-20 blur-3xl" style={{ background: "radial-gradient(circle, #f7b93b, transparent 70%)" }} />
        <div className="container relative mx-auto px-4">
          <motion.div initial={reduce ? false : { opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, ease: EASE }} className="flex max-w-3xl flex-col gap-5">
            <Eyebrow light>{ui.eyebrow}</Eyebrow>
            <h1 className="font-heading text-4xl font-semibold leading-[1.08] tracking-tight [text-wrap:balance] md:text-5xl">{hub.titulo}</h1>
            <p className="text-lg leading-relaxed text-white/70">{hub.sub}</p>
            <div className="mt-2 flex flex-wrap gap-3">
              <Link to="/auth?tab=signup"><Button size="lg" className="gap-2 bg-highlight text-[#1a1303] hover:brightness-95">{ui.criar}<ArrowRight className="h-4 w-4" /></Button></Link>
              <a href="#modulos"><Button size="lg" variant="outline" className="border-white/25 bg-transparent text-white hover:bg-white/10 hover:text-white">{ui.verModulos}</Button></a>
            </div>
          </motion.div>
        </div>
      </section>

      <section className="border-b border-border py-16 md:py-20">
        <div className="container mx-auto flex flex-col gap-10 px-4">
          <Reveal className="flex max-w-2xl flex-col gap-3">
            <Eyebrow>{ui.cicloEyebrow}</Eyebrow>
            <h2 className="font-heading text-3xl font-semibold leading-tight tracking-tight [text-wrap:balance] md:text-4xl">{ui.cicloTitulo}</h2>
          </Reveal>
          <div className="grid gap-4 md:grid-cols-2">
            {hub.ciclo.map((s, i) => (
              <Reveal key={s.titulo} delay={(i % 2) * 0.06}>
                <div className="flex h-full flex-col gap-2 rounded-2xl border border-border bg-card p-6">
                  <h3 className="font-heading text-xl font-semibold tracking-tight">{s.titulo}</h3>
                  <p className="text-sm leading-relaxed text-muted-foreground">{s.texto}</p>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      <section className="border-b border-border bg-sunken py-16 md:py-20">
        <div className="container mx-auto grid gap-10 px-4 lg:grid-cols-[320px_1fr]">
          <Reveal className="flex flex-col gap-3 lg:sticky lg:top-28 lg:self-start">
            <Eyebrow>{ui.porqueEyebrow}</Eyebrow>
            <h2 className="font-heading text-3xl font-semibold leading-tight tracking-tight [text-wrap:balance]">{ui.porqueTitulo}</h2>
          </Reveal>
          <ul className="flex flex-col gap-3">
            {hub.porque.map((t) => (
              <li key={t} className="flex gap-3 rounded-xl border border-border bg-card p-4 text-sm leading-relaxed">
                <BadgeCheck className="mt-0.5 h-5 w-5 shrink-0 text-accent-ink dark:text-highlight" strokeWidth={1.6} />
                <span>{t}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section id="modulos" className="scroll-mt-24 border-b border-border py-16 md:py-20">
        <div className="container mx-auto flex flex-col gap-10 px-4">
          <Reveal className="flex max-w-2xl flex-col gap-3">
            <Eyebrow>{ui.modulosEyebrow}</Eyebrow>
            <h2 className="font-heading text-3xl font-semibold leading-tight tracking-tight [text-wrap:balance] md:text-4xl">{ui.modulosTitulo}</h2>
            <p className="text-lg leading-relaxed text-muted-foreground">{ui.modulosSub}</p>
          </Reveal>

          <Reveal>
            <Link to={`/pesquisa-educacional/${SLUG_TRANSVERSAL}`} className="group flex flex-col gap-2 rounded-2xl border border-highlight/50 bg-card p-6 transition-colors hover:bg-sunken">
              <span className="inline-flex items-center gap-2 font-mono text-xs uppercase tracking-wide text-accent-ink dark:text-highlight"><ShieldCheck className="h-4 w-4" />{ui.todosModulos}</span>
              <h3 className="font-heading text-xl font-semibold tracking-tight">{transversal.titulo}</h3>
              <p className="text-sm leading-relaxed text-muted-foreground">{transversal.resumo}</p>
              <span className="mt-1 inline-flex items-center gap-1 text-sm font-medium text-accent-ink dark:text-highlight">{ui.abrir}<ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" /></span>
            </Link>
          </Reveal>

          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {SLUGS_MODULOS.map((slug, i) => {
              const m = c.paginas[slug];
              return (
                <Reveal key={slug} delay={(i % 3) * 0.05}>
                  <Link to={`/pesquisa-educacional/${slug}`} className="group flex h-full flex-col gap-2 rounded-2xl border border-border bg-card p-6 transition-colors hover:bg-sunken">
                    <FlaskConical className="h-6 w-6 text-accent-ink dark:text-highlight" strokeWidth={1.4} />
                    <h3 className="font-heading text-lg font-semibold tracking-tight">{m.titulo}</h3>
                    <p className="text-sm leading-relaxed text-muted-foreground">{m.resumo}</p>
                    <span className="mt-auto inline-flex items-center gap-1 pt-2 text-sm font-medium text-accent-ink dark:text-highlight">{ui.abrir}<ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" /></span>
                  </Link>
                </Reveal>
              );
            })}
          </div>
        </div>
      </section>

      <section className="border-b border-border bg-sunken py-12">
        <div className="container mx-auto flex flex-col gap-4 px-4">
          <h2 className="font-heading text-xl font-semibold tracking-tight">{ui.selosTitulo}</h2>
          <div className="grid gap-3 md:grid-cols-3">
            {(Object.keys(ui.selos) as Selo[]).map((s) => (
              <div key={s} className="flex flex-col items-start gap-2 rounded-xl border border-border bg-card p-4">
                <SeloPill selo={s} ui={ui} />
                <p className="text-sm text-muted-foreground">{ui.selos[s].texto}</p>
              </div>
            ))}
          </div>
          <p className="text-sm text-muted-foreground">{ui.selosNota}</p>
        </div>
      </section>

      <section className="border-b border-border py-16 md:py-20">
        <div className="container mx-auto grid gap-8 px-4 md:grid-cols-2">
          <Reveal>
            <div className="flex h-full flex-col gap-3 rounded-2xl border border-border bg-card p-6">
              <h2 className="inline-flex items-center gap-2 font-heading text-xl font-semibold tracking-tight"><ShieldCheck className="h-5 w-5 text-accent-ink dark:text-highlight" strokeWidth={1.6} />{ui.eticaTitulo}</h2>
              <ul className="flex list-disc flex-col gap-2 pl-5 text-sm leading-relaxed text-muted-foreground">{hub.etica.map((t) => <li key={t}>{t}</li>)}</ul>
            </div>
          </Reveal>
          <Reveal delay={0.06}>
            <div className="flex h-full flex-col gap-3 rounded-2xl border border-border bg-card p-6">
              <h2 className="inline-flex items-center gap-2 font-heading text-xl font-semibold tracking-tight"><Ban className="h-5 w-5 text-accent-ink dark:text-highlight" strokeWidth={1.6} />{ui.naoFazTitulo}</h2>
              <ul className="flex list-disc flex-col gap-2 pl-5 text-sm leading-relaxed text-muted-foreground">{hub.naoFaz.map((t) => <li key={t}>{t}</li>)}</ul>
            </div>
          </Reveal>
        </div>
      </section>

      <section className="border-b border-border py-12">
        <div className="container mx-auto flex max-w-4xl flex-col gap-4 px-4">
          <h2 className="font-heading text-xl font-semibold tracking-tight">{ui.refsPagina}</h2>
          <ol className="flex flex-col gap-2 text-sm leading-relaxed text-muted-foreground">
            {hub.refs.map((id) => <li key={id} id={`ref-${id}`}><ItemRef id={id} /></li>)}
          </ol>
        </div>
      </section>

      <section className="py-16 md:py-24">
        <div className="container mx-auto px-4">
          <Reveal>
            <div className="relative mx-auto max-w-4xl overflow-hidden rounded-3xl p-10 text-center text-white md:p-14" style={{ background: NAVY_BG }}>
              <h2 className="font-heading text-3xl font-semibold leading-tight tracking-tight md:text-4xl">{ui.ctaTitulo}</h2>
              <p className="mx-auto mt-4 max-w-xl text-lg text-white/70">{ui.ctaSub}</p>
              <div className="mt-8 flex flex-wrap justify-center gap-3">
                <Link to="/auth?tab=signup"><Button size="lg" className="gap-2 bg-highlight text-[#1a1303] hover:brightness-95">{ui.criar}<ArrowRight className="h-4 w-4" /></Button></Link>
              </div>
              <p className="mt-6 inline-flex items-center gap-2 text-sm text-white/70"><Mail className="h-4 w-4" />{CONTATO}</p>
            </div>
          </Reveal>
        </div>
      </section>

      <LandingFooter />
    </div>
  );
}
