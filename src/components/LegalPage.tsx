import { FileText } from "lucide-react";
import { Fragment } from "react";
import { useT } from "@/i18n";

/**
 * Text page for legal documents in the page's language: title, the date of
 * the version, a «Текст готовится» note while the document is still a draft,
 * contents and sections. Section text is plain: paragraphs are separated by
 * a blank line, a paragraph of «• » lines is a list, single line breaks are
 * kept (addresses), and emails and https links become links.
 */
export function LegalPage({ doc }: { doc: "terms" | "privacy" }) {
  const dict = useT();
  const t = dict.legal;
  const title = dict.pages[doc].title;
  const sections = t[doc];
  const draft = t.isDraft[doc];
  return (
    <div className="container-page py-10 md:py-16">
      <div className="mx-auto max-w-[760px]">
        <h1 className="h1-display text-foreground">{title}</h1>
        <p className="mt-3 text-[15px] text-muted-foreground">{t.updated[doc]}</p>

        {draft && (
          <div className="mt-8 flex gap-3 rounded-[16px] border border-warning/30 bg-warning/10 p-5">
            <FileText className="mt-0.5 h-5 w-5 shrink-0 text-warning" />
            <div>
              <p className="text-[16px] font-semibold text-foreground">{t.draft}</p>
              <p className="mt-1 text-[15px] text-foreground">{t.draftText}</p>
            </div>
          </div>
        )}

        <nav
          aria-label={t.contents}
          className="mt-10 rounded-[16px] border border-border bg-card p-6"
        >
          <p className="text-[14px] font-semibold uppercase tracking-wide text-muted-foreground">
            {t.contents}
          </p>
          <ol className="mt-2 flex flex-col">
            {sections.map((s, i) => (
              <li key={s.title}>
                <a
                  href={`#section-${i + 1}`}
                  className="inline-flex min-h-10 items-center text-[15px] text-primary hover:underline"
                >
                  {s.title}
                </a>
              </li>
            ))}
          </ol>
        </nav>

        <div className="mt-12 flex flex-col gap-10">
          {sections.map((s, i) => (
            <section key={s.title} id={`section-${i + 1}`} className="scroll-mt-28">
              <h2 className="h3-display text-foreground">{s.title}</h2>
              <LegalText text={s.text} />
              {draft && <p className="mt-2 text-[14px] italic text-muted-foreground">{t.draft}…</p>}
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}

const BULLET = "• ";

function LegalText({ text }: { text: string }) {
  const paragraphs = text.split(/\n\s*\n/);
  return (
    <>
      {paragraphs.map((p, i) => {
        const lines = p.split("\n");
        if (lines.every((l) => l.startsWith(BULLET))) {
          return (
            <ul
              key={i}
              className="mt-3 flex list-disc flex-col gap-1.5 pl-6 text-[16px] leading-relaxed text-foreground"
            >
              {lines.map((l, j) => (
                <li key={j}>{linkify(l.slice(BULLET.length))}</li>
              ))}
            </ul>
          );
        }
        return (
          <p key={i} className="mt-3 text-[16px] leading-relaxed text-foreground">
            {lines.map((l, j) => (
              <Fragment key={j}>
                {j > 0 && <br />}
                {linkify(l)}
              </Fragment>
            ))}
          </p>
        );
      })}
    </>
  );
}

const LINK = /(https:\/\/[^\s,;)]+|[\w.+-]+@[\w-]+\.[\w.-]+\w)/g;

/** Turns emails and https links in a line into anchors; the rest stays text. */
function linkify(line: string) {
  const parts = line.split(LINK);
  return parts.map((part, i) => {
    if (i % 2 === 0) return part;
    const email = !part.startsWith("https://");
    return (
      <a
        key={i}
        href={email ? `mailto:${part}` : part}
        className="text-primary underline-offset-2 hover:underline"
        {...(email ? {} : { target: "_blank", rel: "noreferrer" })}
      >
        {part}
      </a>
    );
  });
}
