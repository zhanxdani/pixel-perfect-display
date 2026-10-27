import { useEffect } from "react";
import { EsimVideo } from "@/components/esim/EsimVideo";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { useT } from "@/i18n";

/**
 * «Как пользоваться eSIM» on /esim (docs/extra.md): for someone who never
 * used one — what it is, how buying works, whether the phone fits, how to
 * install it on iPhone and Android, questions; and the install video. The
 * sections are folded, so the page stays short.
 */
export function EsimGuide({ videoUrl }: { videoUrl: string | null | undefined }) {
  const g = useT().esim.shop.guide;
  // From «Мои eSIM» (/esim#guide): the guide shows up after the catalogue loads.
  useEffect(() => {
    if (window.location.hash === "#guide") document.getElementById("guide")?.scrollIntoView();
  }, []);
  const steps = (items: readonly string[]) => (
    <ol className="flex list-none flex-col gap-3 p-0">
      {items.map((step, i) => (
        <li key={step} className="flex gap-3 text-[15px] leading-relaxed text-foreground">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-secondary text-[13px] font-semibold text-primary">
            {i + 1}
          </span>
          <span className="min-w-0 pt-0.5">{step}</span>
        </li>
      ))}
    </ol>
  );
  const paragraphs = (items: readonly string[]) => (
    <div className="flex flex-col gap-3">
      {items.map((p) => (
        <p key={p} className="text-[15px] leading-relaxed text-foreground">
          {p}
        </p>
      ))}
    </div>
  );
  const sections = [
    { id: "what", title: g.whatTitle, body: paragraphs(g.what) },
    { id: "how", title: g.howTitle, body: steps(g.how) },
    { id: "phone", title: g.phoneTitle, body: paragraphs(g.phone) },
    { id: "iphone", title: g.iphoneTitle, body: steps(g.iphone) },
    { id: "android", title: g.androidTitle, body: steps(g.android) },
    {
      id: "faq",
      title: g.faqTitle,
      body: (
        <dl className="flex flex-col gap-4">
          {g.faq.map((f) => (
            <div key={f.q}>
              <dt className="text-[15px] font-semibold text-foreground">{f.q}</dt>
              <dd className="mt-1 text-[15px] leading-relaxed text-muted-foreground">{f.a}</dd>
            </div>
          ))}
        </dl>
      ),
    },
  ];

  return (
    <section id="guide" aria-labelledby="esim-guide" className="mt-14 scroll-mt-24">
      <h2 id="esim-guide" className="h2-display text-foreground">
        {g.title}
      </h2>
      <p className="mt-3 max-w-2xl text-[16px] text-muted-foreground">{g.lead}</p>
      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)] lg:items-start">
        <Accordion
          type="multiple"
          className="rounded-[16px] border border-border bg-card px-4 shadow-[var(--shadow-card)] md:px-6"
        >
          {sections.map((s) => (
            <AccordionItem key={s.id} value={s.id} className="last:border-b-0">
              <AccordionTrigger className="py-4 text-[16px] font-semibold text-foreground hover:no-underline">
                {s.title}
              </AccordionTrigger>
              <AccordionContent className="pb-5">{s.body}</AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
        <div className="lg:sticky lg:top-28">
          <EsimVideo url={videoUrl} />
        </div>
      </div>
    </section>
  );
}
