import { Play } from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import { AGENTS_VIDEO, AUTHOR_GITHUB } from "@/components/agents/media";
import { useT } from "@/i18n";

const loadPlayer = () => import("@/components/agents/AgentsVideoDialog");
const AgentsVideoDialog = lazy(loadPlayer);

const LINK =
  "whitespace-nowrap font-semibold text-foreground underline decoration-border underline-offset-[3px] transition-colors duration-150 hover:text-primary hover:decoration-primary";

/** Leaves full screen; older Safari returns no promise. */
function exitFullscreen() {
  if (!document.fullscreenElement) return;
  document.exitFullscreen()?.catch(() => {});
}

/**
 * «Дирижёр Zhantai Dan и оркестр AI-Agents» after the copyright (SiteFooter,
 * docs/agents-demo.md). The name opens the author's GitHub. «AI-Agents»
 * plays the video of the agents building the site over the whole screen:
 * the reel on phones, the wide cut on laptops, in the browser's full screen
 * where it allows one. With Cmd/Ctrl, or before the page has loaded, the
 * link is the video file itself.
 */
export function AgentsCredit() {
  const t = useT().footer.credit;
  const [open, setOpen] = useState(false);
  const openRef = useRef(false);
  const link = useRef<HTMLAnchorElement>(null);
  /** The page went full screen for the video and leaves it with the video. */
  const ownFullscreen = useRef(false);

  const close = useCallback(() => {
    openRef.current = false;
    setOpen(false);
    if (ownFullscreen.current) exitFullscreen();
    ownFullscreen.current = false;
  }, []);

  // Leaving full screen (Esc, the back gesture) closes the video too.
  useEffect(() => {
    if (!open) return;
    const onChange = () => {
      if (ownFullscreen.current && !document.fullscreenElement) close();
    };
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, [open, close]);

  const play = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    openRef.current = true;
    setOpen(true);
    // Still inside the click: browsers allow full screen only on a gesture.
    // iPhone has no full screen for pages; the player covers the screen anyway.
    const root = document.documentElement;
    if (!document.fullscreenEnabled || document.fullscreenElement) return;
    ownFullscreen.current = true;
    root
      .requestFullscreen({ navigationUI: "hide" })
      .then(() => {
        if (!openRef.current) exitFullscreen(); // closed before the browser got there
      })
      .catch(() => {
        ownFullscreen.current = false;
      });
  };

  return (
    <span data-agents-credit>
      {t.before}
      <a
        href={AUTHOR_GITHUB}
        target="_blank"
        rel="noopener noreferrer"
        title={t.authorHint}
        className={LINK}
      >
        {t.author}
      </a>
      {t.between}
      <a
        ref={link}
        href={AGENTS_VIDEO.wide.src}
        onClick={play}
        onPointerEnter={() => void loadPlayer()}
        onFocus={() => void loadPlayer()}
        aria-haspopup="dialog"
        title={t.agentsHint}
        className={LINK}
        data-testid="agents-video-link"
      >
        {t.agents}
        <Play className="ml-1 inline-block h-3 w-3 -translate-y-px fill-current" aria-hidden />
      </a>
      {t.after}
      {open ? (
        <Suspense fallback={null}>
          <AgentsVideoDialog
            onClose={close}
            returnFocus={() => link.current?.focus({ preventScroll: true })}
          />
        </Suspense>
      ) : null}
    </span>
  );
}
