import { Link } from "@tanstack/react-router";
import { Download, RotateCcw, Share2 } from "lucide-react";
import { useState } from "react";
import { kochkorAvoid } from "@/components/kochkor/avoid";
import { localePath, useT, type SiteLang } from "@/i18n";
import { track } from "@/lib/analytics";
import { ANSWER_ORDER, TRAVELLER_CATEGORIES, travellerOf, type Traveller } from "@/lib/quiz";
import { drawQuizImage } from "@/lib/quizImage";
import { canSaveFiles, saveFile } from "@/lib/saveFile";
import { miniAppOpenLink } from "@/lib/tma";
import { useCatalogCategories } from "@/lib/tours";
import { cn } from "@/lib/utils";

const RAM = "/partners/become-partner-ram-720.webp";

/**
 * What «Поделиться» can do here: give the picture to another app, save it, or
 * — in the Android app and in Telegram, which do neither — send the link.
 */
function shareWay(): "picture" | "save" | "link" {
  const probe = [new File([], "a.png", { type: "image/png" })];
  if (typeof navigator.canShare === "function" && navigator.canShare({ files: probe }))
    return "picture";
  return canSaveFiles() ? "save" : "link";
}

/**
 * «Какой вы путешественник?» (docs/quiz.md): five questions one by one, the
 * kind of traveller, its places, «Подобрать тур» by its kind of tour, and a
 * picture for stories made in the browser.
 */
export function QuizPage({ lang }: { lang: SiteLang }) {
  const texts = useT();
  const t = texts.quiz;
  const [answers, setAnswers] = useState<Traveller[] | null>(null);
  const [busy, setBusy] = useState(false);
  const categories = useCatalogCategories();

  const step = answers?.length ?? -1;
  const done = answers !== null && answers.length === t.questions.length;
  const type = done ? travellerOf(answers) : null;

  const answer = (a: Traveller) => {
    const next = [...(answers ?? []), a];
    setAnswers(next);
    if (next.length === t.questions.length) track("quiz_result", { type: travellerOf(next), lang });
  };

  const catalogHref = (tr: Traveller) => {
    const c = TRAVELLER_CATEGORIES[tr]
      .map((slug) => categories.data?.find((x) => x.slug === slug))
      .find(Boolean);
    const base = localePath(lang, "/tours");
    return c ? `${base}?category=${c.id}` : base;
  };

  // Only with the answers given: never on the server.
  const way = type ? shareWay() : null;

  const shareResult = async (tr: Traveller) => {
    const r = t.types[tr];
    const url = `https://tourricon.com${localePath(lang, "/quiz")}`;
    const words = t.shareText.replace("{type}", r.name);
    if (way === "link") {
      track("quiz_share", { type: tr, how: "link" });
      // Telegram first: inside its web version navigator.share is there, but refuses.
      const telegram = `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(words)}`;
      if (!miniAppOpenLink(telegram))
        await navigator.share?.({ text: words, url }).catch(() => undefined);
      return;
    }
    setBusy(true);
    try {
      const headline = `${t.result.replace("{type}", r.name)} ${r.emoji}`;
      const blob = await drawQuizImage({
        headline,
        text: r.text,
        places: r.places,
        footer: t.footer,
        ramSrc: RAM,
      });
      const file = new File([blob], `tourricon-${tr}.png`, { type: "image/png" });
      if (way === "picture") {
        track("quiz_share", { type: tr, how: "share" });
        await navigator.share({ files: [file], text: `${words} ${url}` }).catch(() => undefined);
      } else {
        track("quiz_share", { type: tr, how: "download" });
        saveFile(file, file.name);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="container-page py-10 md:py-16">
      {/* On a phone the ram's button steps aside: it would cover the answers and «Скачать». */}
      <div ref={kochkorAvoid} className="mx-auto max-w-[640px]">
        {answers === null ? (
          <section className="flex flex-col items-center text-center" data-testid="quiz-intro">
            <img src={RAM} alt="" width={240} height={300} className="h-[240px] w-auto" />
            <h1 className="h2-display mt-4 text-foreground">{t.title}</h1>
            <p className="mt-3 text-[17px] text-muted-foreground">{t.intro}</p>
            <button
              type="button"
              onClick={() => {
                setAnswers([]);
                track("quiz_start", { lang });
              }}
              className="press mt-6 h-12 rounded-[12px] bg-primary px-8 text-[16px] font-semibold text-primary-foreground hover:bg-primary/90"
            >
              {t.start}
            </button>
          </section>
        ) : !done ? (
          <section data-testid="quiz-question">
            <p className="text-[14px] font-semibold text-primary">
              {t.progress.replace("{n}", String(step + 1))}
            </p>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-secondary">
              <div
                className="h-full rounded-full bg-primary transition-[width] duration-300"
                style={{ width: `${(step / t.questions.length) * 100}%` }}
              />
            </div>
            <h1 className="h3-display mt-6 text-foreground">{t.questions[step]!.q}</h1>
            <div className="mt-5 grid gap-3">
              {ANSWER_ORDER[step]!.map((a) => (
                <button
                  key={a}
                  type="button"
                  onClick={() => answer(a)}
                  className="press rounded-[14px] border border-border bg-card px-5 py-4 text-left text-[16px] font-semibold text-foreground shadow-[var(--shadow-card)] hover:border-primary/50 hover:bg-primary/5"
                >
                  {t.questions[step]!.answers[a]}
                </button>
              ))}
            </div>
          </section>
        ) : type ? (
          <section
            className="flex flex-col items-center text-center"
            data-testid="quiz-result"
            data-type={type}
          >
            <img src={RAM} alt="" width={200} height={250} className="h-[200px] w-auto" />
            <p className="mt-2 text-[56px] leading-none" aria-hidden>
              {t.types[type].emoji}
            </p>
            <h1 className="h2-display mt-3 text-foreground">
              {t.result.replace("{type}", t.types[type].name)}
            </h1>
            <p className="mt-3 text-[17px] text-muted-foreground">{t.types[type].text}</p>
            <p className="mt-4 text-[15px] text-foreground">
              <span className="font-semibold">{t.places}:</span> {t.types[type].places}
            </p>
            <div className="mt-6 flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
              <Link
                to={catalogHref(type) as never}
                className="press inline-flex h-12 items-center justify-center rounded-[12px] bg-primary px-6 text-[15px] font-semibold text-primary-foreground hover:bg-primary/90"
                data-testid="quiz-pick"
              >
                {t.pick}
              </Link>
              <button
                type="button"
                disabled={busy}
                onClick={() => void shareResult(type)}
                className={cn(
                  "press inline-flex h-12 items-center justify-center gap-2 rounded-[12px] border border-primary px-6 text-[15px] font-semibold text-primary hover:bg-primary/5 disabled:opacity-60",
                )}
              >
                {way === "save" ? (
                  <Download className="h-4 w-4" aria-hidden />
                ) : (
                  <Share2 className="h-4 w-4" aria-hidden />
                )}
                {way === "save" ? t.download : way === "link" ? texts.xpShare.share : t.share}
              </button>
            </div>
            <button
              type="button"
              onClick={() => setAnswers([])}
              className="mt-4 inline-flex min-h-10 items-center gap-1.5 text-[15px] font-semibold text-muted-foreground hover:text-foreground"
            >
              <RotateCcw className="h-4 w-4" aria-hidden />
              {t.again}
            </button>
          </section>
        ) : null}
      </div>
    </div>
  );
}
