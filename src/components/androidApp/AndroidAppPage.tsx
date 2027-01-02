import { Link } from "@tanstack/react-router";
import { ArrowRight, Check, Download, Smartphone } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { ErrorBlock } from "@/components/LoadingBlock";
import { NotFoundPage } from "@/components/NotFoundPage";
import { useOwnPart } from "@/hooks/use-page-part";
import { formatDateIn, localePath, routeTo, useLang, useT } from "@/i18n";
import { track } from "@/lib/analytics";
import {
  androidVersion,
  megabytes,
  releaseUrl,
  useAndroidRelease,
  type AndroidRelease,
  type AndroidReleaseAnswer,
} from "@/lib/androidApp";
import { isIosApp } from "@/lib/iosApp";
import { siteOrigin } from "@/lib/seo";
import { useFlag } from "@/lib/siteFlags";
import { cn } from "@/lib/utils";

const loadQrCode = () => import("@/components/QrCode").then((m) => m.QrCode);

/** The app's own screens, drawn by its tests in the three languages (SitePicturesTest.kt). */
const SCREENS = ["tours", "ticket", "battle", "passport"] as const;
type ScreenName = (typeof SCREENS)[number];

/** Where the page is open: known in the browser only. */
type Place = "browser" | "iphone" | "app";

function usePlace(): Place {
  const [place, setPlace] = useState<Place>("browser");
  useEffect(() => {
    if (isIosApp()) setPlace("app");
    else if (/\biP(hone|ad|od)\b/.test(navigator.userAgent)) setPlace("iphone");
  }, []);
  return place;
}

/**
 * «Tourricon для Android» (docs/android-app.md, «Страница /app»): /app,
 * /en/app, /ky/app — the app's file with its version, how to install it from
 * the site and what is inside. A computer gets a QR code of this page, the app
 * itself no button. Behind the rollout flag «android_app»; «Скоро» until the
 * first version is in the storage.
 */
export function AndroidAppPage({ initial }: { initial: AndroidReleaseAnswer | null }) {
  const lang = useLang();
  const t = useT().androidApp;
  const on = useFlag("android_app");
  const place = usePlace();
  const answer = useAndroidRelease(initial, on);
  const release = answer.data?.release;

  if (!on) return <NotFoundPage />;
  const notes = release?.notes[lang] ?? [];

  return (
    <>
      <section className="relative isolate overflow-hidden bg-secondary">
        <Mountains />
        <div className="container-page grid items-center gap-12 pb-16 pt-12 md:pb-20 md:pt-16 lg:grid-cols-[minmax(0,1fr)_minmax(0,480px)] lg:gap-16">
          <div>
            <h1 className="h1-display text-foreground">{t.title}</h1>
            <p className="mt-5 max-w-xl text-[18px] text-foreground/80">{t.lead}</p>
            <div className="mt-8 max-w-xl">
              {place === "app" ? (
                <Notice title={t.insideTitle}>{t.inside}</Notice>
              ) : release ? (
                <DownloadBlock release={release} />
              ) : release === null ? (
                <Notice title={t.soonTitle}>
                  {t.soon}
                  <Link
                    to={routeTo(lang, "/tours")}
                    className="mt-3 flex items-center gap-1.5 font-semibold text-primary hover:underline"
                  >
                    {t.soonTours}
                    <ArrowRight className="h-4 w-4" aria-hidden />
                  </Link>
                </Notice>
              ) : answer.isError ? (
                <ErrorBlock onRetry={() => void answer.refetch()} />
              ) : (
                <div className="h-[92px] animate-pulse rounded-[16px] bg-card/60" aria-hidden />
              )}
              {place === "iphone" ? <Notice title={t.iphoneTitle}>{t.iphone}</Notice> : null}
            </div>
          </div>
          <div className="relative mx-auto flex w-full max-w-[420px] items-start justify-center pb-2 lg:max-w-none">
            <Phone
              name="tours"
              className="w-[46%] translate-x-[14%] translate-y-6 -rotate-6"
              eager
            />
            <Phone name="ticket" className="z-10 w-[50%] -translate-x-[6%] rotate-3" eager />
          </div>
        </div>
      </section>

      {release && place === "browser" ? <QrBlock /> : null}

      <section className="container-page section-y">
        <h2 className="h2-display text-foreground">{t.screensTitle}</h2>
        <ul className="-mx-4 mt-10 flex snap-x gap-5 overflow-x-auto px-4 pb-4 [scrollbar-width:none] md:mx-0 md:grid md:grid-cols-4 md:overflow-visible md:px-0 md:pb-0">
          {SCREENS.map((name) => (
            <li key={name} className="w-[232px] shrink-0 snap-center md:w-auto">
              <Phone name={name} />
              <h3 className="mt-5 text-[18px] font-bold leading-snug text-foreground">
                {t.screens[name].title}
              </h3>
              <p className="mt-2 text-[15px] text-muted-foreground">{t.screens[name].text}</p>
            </li>
          ))}
        </ul>
      </section>

      {place === "app" ? null : (
        <section className="border-y border-border bg-card" aria-labelledby="install-steps">
          <div className="container-page section-y">
            <h2 id="install-steps" className="h2-display text-foreground">
              {t.stepsTitle}
            </h2>
            <ol className="mt-10 grid gap-10 md:grid-cols-3 md:gap-6">
              {t.steps.map((step, i) => (
                <li key={step.title}>
                  <StepPicture step={i} label={step.picture} file={release?.file} />
                  <h3 className="mt-5 flex items-baseline gap-2 text-[20px] font-bold text-foreground">
                    <span className="text-primary">{i + 1}.</span>
                    {step.title}
                  </h3>
                  <p className="mt-2 max-w-sm text-[15px] text-muted-foreground">{step.text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>
      )}

      {release && notes.length ? (
        <section className="container-page pt-16 md:pt-24" aria-labelledby="whats-new">
          <h2 id="whats-new" className="h2-display text-foreground">
            {t.newTitle.replace("{version}", release.versionName)}
          </h2>
          <ul className="mt-6 flex max-w-3xl flex-col gap-3 text-[17px] text-foreground">
            {notes.map((note) => (
              <li key={note} className="flex gap-3">
                <Check className="mt-1 h-5 w-5 shrink-0 text-primary" aria-hidden />
                {note}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {place === "app" ? null : (
        <section className="container-page section-y">
          <div className="grid gap-8 lg:grid-cols-[320px_minmax(0,1fr)] lg:gap-16">
            <h2 className="h2-display text-foreground">{t.faqTitle}</h2>
            <div className="min-w-0">
              <Accordion type="single" collapsible className="w-full">
                {t.faq.map((f, i) => (
                  <AccordionItem key={f.q} value={`q${i}`} className="border-border">
                    <AccordionTrigger className="py-5 text-left text-[17px] font-semibold text-foreground hover:no-underline">
                      {f.q}
                    </AccordionTrigger>
                    <AccordionContent className="pb-5 text-[15px] leading-relaxed text-muted-foreground">
                      {f.a}
                    </AccordionContent>
                  </AccordionItem>
                ))}
              </Accordion>
              {release ? (
                <p className="mt-6 text-[13px] text-muted-foreground">
                  {t.sum}: <code className="break-all">{release.sha256}</code>
                </p>
              ) : null}
            </div>
          </div>
        </section>
      )}
    </>
  );
}

function DownloadBlock({ release }: { release: AndroidRelease }) {
  const lang = useLang();
  const t = useT().androidApp;
  return (
    <>
      <a
        href={releaseUrl(release)}
        download
        onClick={() => track("android_app_download", { version: release.versionName })}
        className="inline-flex min-h-14 w-full items-center justify-center gap-3 rounded-[16px] bg-primary px-6 py-3 text-[17px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90 sm:w-auto"
      >
        <Download className="h-5 w-5 shrink-0" aria-hidden />
        {t.download}
        <span className="font-normal opacity-85">
          {t.size.replace("{size}", megabytes(lang, release.size))}
        </span>
      </a>
      <p className="mt-3 text-[15px] text-foreground/75">
        {[
          t.free,
          t.requires.replace("{android}", androidVersion(release.minSdk)),
          t.version
            .replace("{version}", release.versionName)
            .replace("{date}", formatDateIn(lang, release.date)),
        ].join(" · ")}
      </p>
    </>
  );
}

function Notice({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mt-4 rounded-[16px] border border-border bg-card p-5 shadow-[var(--shadow-card)] first:mt-0">
      <h2 className="text-[17px] font-bold text-foreground">{title}</h2>
      <div className="mt-1.5 text-[15px] text-muted-foreground">{children}</div>
    </div>
  );
}

/** On a computer: this page's address for the phone's camera. */
function QrBlock() {
  // Drawn in the browser, and only where it is seen: a phone cannot point its camera at itself.
  const [wide, setWide] = useState(false);
  useEffect(() => {
    setWide(window.matchMedia("(width >= 1024px)").matches);
  }, []);
  return wide ? <QrCard /> : null;
}

function QrCard() {
  const lang = useLang();
  const t = useT().androidApp;
  const { Part: QrCode, failed } = useOwnPart(loadQrCode);
  // It is about the code: without one there is nothing to point a camera at.
  if (failed) return null;
  return (
    <section className="container-page pt-16" aria-labelledby="app-qr">
      <div className="flex items-center gap-8 rounded-[20px] border border-border bg-card p-6 shadow-[var(--shadow-card)]">
        {QrCode ? (
          <QrCode
            value={`${siteOrigin()}${localePath(lang, "/app")}`}
            label={t.qrLabel}
            size={132}
            testId="app-qr"
          />
        ) : (
          <div className="h-[132px] w-[132px]" />
        )}
        <div>
          <h2 id="app-qr" className="h3-display flex items-center gap-2 text-foreground">
            <Smartphone className="h-5 w-5 text-primary" aria-hidden />
            {t.qrTitle}
          </h2>
          <p className="mt-2 text-[16px] text-muted-foreground">{t.qr}</p>
        </div>
      </div>
    </section>
  );
}

/** A screen of the app in the page's language, in a plain phone. */
function Phone({
  name,
  className,
  eager,
}: {
  name: ScreenName;
  className?: string;
  eager?: boolean;
}) {
  const lang = useLang();
  const t = useT().androidApp;
  return (
    <div
      className={cn(
        "overflow-hidden rounded-[28px] border-[5px] border-[#1c2325] bg-[#1c2325] shadow-[0_18px_40px_-12px_rgb(0_0_0/0.35)]",
        className,
      )}
    >
      <img
        src={`/media/app/${name}-${lang}.webp`}
        alt={t.screens[name].alt}
        width={588}
        height={1248}
        loading={eager ? "eager" : "lazy"}
        decoding="async"
        className="block h-auto w-full rounded-[23px]"
      />
    </div>
  );
}

/** The ridges of the app's ticket, along the bottom of the first screen. */
function Mountains() {
  return (
    <svg
      viewBox="0 0 1440 320"
      preserveAspectRatio="xMidYMax slice"
      className="pointer-events-none absolute inset-x-0 bottom-0 -z-10 h-[46%] w-full text-primary"
      aria-hidden
    >
      <path
        fill="currentColor"
        opacity="0.14"
        d="M0 190 120 118l70 44 130-104 96 76 74-50 128 96 92-62 110 74 124-116 104 92 82-46 106 70 104-66 200 122v172H0z"
      />
      <path
        fill="currentColor"
        opacity="0.22"
        d="M0 240 150 172l96 48 118-78 132 86 104-52 140 74 122-92 126 82 98-44 134 66 120-70 100 48v180H0z"
      />
      <path
        fill="currentColor"
        opacity="0.32"
        d="M0 286c150-52 270-38 410-14s250 26 420-14 300-34 610 10v52H0z"
      />
    </svg>
  );
}

/** What the phone shows at each step, simplified: every maker draws it a little differently. */
function StepPicture({
  step,
  label,
  file,
}: {
  step: number;
  label: string;
  file: string | undefined;
}) {
  return (
    <div
      className="flex h-[168px] items-end justify-center overflow-hidden rounded-[16px] bg-secondary px-6"
      aria-hidden
    >
      <div className="flex h-[136px] w-full max-w-[250px] flex-col justify-end rounded-t-[20px] border-x-[5px] border-t-[5px] border-[#1c2325] bg-background p-3">
        {step === 0 ? (
          <div className="mb-auto flex items-center gap-2 rounded-[12px] border border-border bg-card p-2.5">
            <Download className="h-5 w-5 shrink-0 text-primary" />
            <span className="min-w-0 flex-1 truncate text-[12px] text-muted-foreground">
              {file ?? "tourricon.apk"}
            </span>
            <span className="text-[12px] font-bold text-primary">{label}</span>
          </div>
        ) : step === 1 ? (
          <div className="mb-auto flex items-center gap-2 rounded-[12px] border border-border bg-card p-2.5">
            <span className="min-w-0 flex-1 text-[12px] font-semibold leading-tight text-foreground">
              {label}
            </span>
            <span className="flex h-5 w-9 shrink-0 justify-end rounded-full bg-primary p-0.5">
              <span className="h-4 w-4 rounded-full bg-primary-foreground" />
            </span>
          </div>
        ) : (
          <div className="mb-auto rounded-[12px] border border-border bg-card p-2.5">
            <div className="flex items-center gap-2">
              <img
                src="/icons/icon-192.png"
                alt=""
                width={28}
                height={28}
                className="rounded-[8px]"
              />
              <span className="text-[13px] font-bold text-foreground">Tourricon</span>
            </div>
            <div className="mt-2 text-right text-[12px] font-bold text-primary">{label}</div>
          </div>
        )}
      </div>
    </div>
  );
}
