import { Check, Download, Link2, MessageCircle, Send, Share2, X } from "lucide-react";
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
} from "@/components/ui/drawer";
import { useT } from "@/i18n";
import { trackXpShare, type XpShareChannel } from "@/lib/analytics";
import { isMiniApp, miniAppOpenLink } from "@/lib/tma";
import { cn } from "@/lib/utils";

/**
 * The «Поделиться» window of experience and the battle (docs/xp-share.md):
 * «Поделиться» through the Web Share API — with the picture, when the browser
 * can share files — «Скачать» the picture, «Копировать ссылку», Telegram and
 * WhatsApp. Every way sends the analytics event xp_share with `type` and
 * `channel`. On a phone it is a bottom drawer, from 768 px a dialog.
 *
 * `files` makes the pictures (src/lib/xpImage.ts); it is called once each
 * time the window opens (not when it changes while open), so that
 * «Поделиться» runs straight from the tap — Safari shares only within the
 * tap's own moment. All the files are shared; the first picture is shown
 * and downloaded.
 */
export function ShareSheet({
  open,
  onOpenChange,
  title,
  text,
  url,
  files,
  analytics,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  text: string;
  url: string;
  files?: (() => Promise<File[]>) | undefined;
  analytics: { type: string };
}) {
  const mobile = usePhone();
  const t = useT().xpShare;
  const body = <ShareBody text={text} url={url} files={files} analytics={analytics} open={open} />;

  // Not known yet (the server, the first render): nothing, rather than the dialog for a moment.
  if (mobile === null) return null;
  if (mobile) {
    return (
      <Drawer open={open} onOpenChange={onOpenChange} shouldScaleBackground={false}>
        <DrawerContent className="max-h-[94dvh] rounded-t-[24px] border-0 bg-card">
          <DrawerClose
            aria-label={t.close}
            className="press absolute right-2 top-2 inline-flex h-11 w-11 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <X className="h-5 w-5" />
          </DrawerClose>
          <div className="overflow-y-auto overscroll-contain px-5 pb-[calc(1.25rem+var(--safe-bottom))] pt-3">
            <DrawerTitle className="h3-display pr-10 text-foreground">{title}</DrawerTitle>
            <DrawerDescription className="mt-1 text-[15px] text-muted-foreground">
              {text}
            </DrawerDescription>
            {body}
          </div>
        </DrawerContent>
      </Drawer>
    );
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[460px] rounded-[20px] bg-card">
        <div>
          <DialogTitle className="h3-display pr-8 text-foreground">{title}</DialogTitle>
          <DialogDescription className="mt-1 text-[15px] text-muted-foreground">
            {text}
          </DialogDescription>
          {body}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Phone width (below 768 px) — null until the browser has said. */
function usePhone(): boolean | null {
  const [phone, setPhone] = useState<boolean | null>(null);
  useEffect(() => {
    const mql = window.matchMedia("(max-width: 767px)");
    const update = () => setPhone(mql.matches);
    update();
    mql.addEventListener("change", update);
    return () => mql.removeEventListener("change", update);
  }, []);
  return phone;
}

type Prepared =
  | { status: "none" }
  | { status: "loading" }
  | { status: "ready"; files: File[]; preview: string | null }
  | { status: "failed" };

function ShareBody({
  open,
  text,
  url,
  files,
  analytics,
}: {
  open: boolean;
  text: string;
  url: string;
  files?: (() => Promise<File[]>) | undefined;
  analytics: { type: string };
}) {
  const t = useT().xpShare;
  const [prepared, setPrepared] = useState<Prepared>({ status: files ? "loading" : "none" });
  const [webShare, setWebShare] = useState(false);
  const [copy, setCopy] = useState<"idle" | "done" | "failed">("idle");
  const [shareFailed, setShareFailed] = useState(false);
  const [miniApp, setMiniApp] = useState(false);
  const linkRef = useRef<HTMLInputElement>(null);
  const makeFiles = useRef(files);
  makeFiles.current = files;
  const hasFiles = !!files;

  // Only in the browser: on the server there is no navigator.
  useEffect(() => {
    setWebShare(typeof navigator.share === "function");
    // A blob download does nothing inside Telegram's WebView: no «Скачать» there.
    setMiniApp(isMiniApp());
  }, []);

  // The pictures are made once per opening (StrictMode's second run reuses the
  // same job) and made again on the next opening.
  const job = useRef<Promise<File[]> | null>(null);
  useEffect(() => {
    const make = makeFiles.current;
    if (!open) job.current = null;
    if (!open || !make) return;
    let alive = true;
    let preview: string | null = null;
    if (!job.current) {
      job.current = make();
      setPrepared({ status: "loading" });
      setShareFailed(false);
    }
    job.current
      .then((list) => {
        if (!alive) return;
        const image = list.find((f) => f.type.startsWith("image/"));
        preview = image ? URL.createObjectURL(image) : null;
        setPrepared({ status: "ready", files: list, preview });
      })
      .catch(() => alive && setPrepared({ status: "failed" }));
    return () => {
      alive = false;
      if (preview) URL.revokeObjectURL(preview);
    };
  }, [open, hasFiles]);

  useEffect(() => {
    if (copy !== "done") return;
    const id = setTimeout(() => setCopy("idle"), 2500);
    return () => clearTimeout(id);
  }, [copy]);

  const sent = (channel: XpShareChannel) => trackXpShare(analytics.type, channel);
  const ready = prepared.status === "ready" ? prepared.files : [];
  const waiting = prepared.status === "loading";

  const share = async () => {
    const withFiles =
      ready.length > 0 &&
      typeof navigator.canShare === "function" &&
      navigator.canShare({ files: ready });
    // With a picture the link goes into the text: some apps take only the files and the text.
    const data: ShareData = withFiles ? { files: ready, text: `${text} ${url}` } : { text, url };
    setShareFailed(false);
    try {
      await navigator.share(data);
      sent("share");
    } catch (e) {
      // Closed without sharing: nothing to say. Anything else: point to the other ways.
      if (!(e instanceof DOMException && e.name === "AbortError")) setShareFailed(true);
    }
  };

  // The picture shown in the preview, one file: browsers block a burst of downloads.
  const picture = ready.find((f) => f.type.startsWith("image/")) ?? ready[0];
  const download = () => {
    if (!picture) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(picture);
    a.download = picture.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    sent("download");
  };

  const copyLink = async () => {
    let ok = false;
    try {
      await navigator.clipboard.writeText(url);
      ok = true;
    } catch {
      // No clipboard API or no permission: the old way, from the field with the link.
      const input = linkRef.current;
      if (input) {
        input.select();
        try {
          ok = document.execCommand("copy");
        } catch {
          ok = false;
        }
      }
    }
    setCopy(ok ? "done" : "failed");
    if (ok) sent("copy");
  };

  const telegram = `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`;
  const whatsapp = `https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`;
  const external = (channel: XpShareChannel, href: string) => (e: MouseEvent) => {
    sent(channel);
    // In the Telegram Mini App: t.me in Telegram itself, WhatsApp in the phone's browser.
    if (miniAppOpenLink(href)) e.preventDefault();
  };

  const canDownload = hasFiles && prepared.status !== "failed" && !miniApp;

  return (
    <div className="mt-4 flex flex-col gap-4">
      {hasFiles ? (
        <div className="flex min-h-[120px] items-center justify-center overflow-hidden rounded-[14px] bg-secondary">
          {prepared.status === "ready" && prepared.preview ? (
            <img
              src={prepared.preview}
              alt={t.preview}
              className="max-h-[38dvh] w-auto max-w-full object-contain"
            />
          ) : (
            <p className="p-4 text-center text-[14px] text-muted-foreground" aria-live="polite">
              {prepared.status === "failed" ? t.imageFailed : t.preparing}
            </p>
          )}
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-2">
        {webShare ? (
          <ActionButton
            onClick={() => void share()}
            disabled={waiting}
            icon={<Share2 className="h-5 w-5" />}
            primary
            className="col-span-2"
          >
            {t.share}
          </ActionButton>
        ) : null}
        {canDownload ? (
          <ActionButton
            onClick={download}
            disabled={ready.length === 0}
            icon={<Download className="h-5 w-5" />}
          >
            {t.download}
          </ActionButton>
        ) : null}
        <ActionButton
          onClick={() => void copyLink()}
          icon={copy === "done" ? <Check className="h-5 w-5" /> : <Link2 className="h-5 w-5" />}
          className={canDownload ? undefined : "col-span-2"}
        >
          {copy === "done" ? t.copied : t.copy}
        </ActionButton>
        <ActionLink
          href={telegram}
          onClick={external("telegram", telegram)}
          icon={<Send className="h-5 w-5" />}
        >
          {t.telegram}
        </ActionLink>
        <ActionLink
          href={whatsapp}
          onClick={external("whatsapp", whatsapp)}
          icon={<MessageCircle className="h-5 w-5" />}
        >
          {t.whatsapp}
        </ActionLink>
      </div>

      <input
        ref={linkRef}
        readOnly
        value={url}
        aria-label={t.link}
        onFocus={(e) => e.currentTarget.select()}
        className="h-11 w-full rounded-[12px] border border-border bg-background px-3 text-[14px] text-muted-foreground"
      />
      {copy === "failed" ? (
        <p role="alert" className="text-[14px] text-destructive">
          {t.copyFailed}
        </p>
      ) : null}
      {shareFailed ? (
        <p role="alert" className="text-[14px] text-destructive">
          {t.shareFailed}
        </p>
      ) : null}
      {/* For screen readers: the copied link is said aloud, not only shown on the button. */}
      <p className="sr-only" aria-live="polite">
        {copy === "done" ? t.copied : ""}
      </p>
    </div>
  );
}

const actionClass =
  "press inline-flex h-12 items-center justify-center gap-2 rounded-[12px] px-4 text-[15px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:pointer-events-none disabled:opacity-50";
const secondaryClass = "border border-border bg-background text-foreground hover:bg-secondary";

function ActionButton({
  onClick,
  disabled,
  icon,
  primary,
  className,
  children,
}: {
  onClick: () => void;
  disabled?: boolean;
  icon: ReactNode;
  primary?: boolean;
  className?: string | undefined;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        actionClass,
        primary ? "bg-primary text-primary-foreground hover:bg-primary/90" : secondaryClass,
        className,
      )}
    >
      {icon}
      {children}
    </button>
  );
}

function ActionLink({
  href,
  onClick,
  icon,
  children,
}: {
  href: string;
  onClick: (e: MouseEvent) => void;
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      onClick={onClick}
      className={cn(actionClass, secondaryClass)}
    >
      {icon}
      {children}
    </a>
  );
}
