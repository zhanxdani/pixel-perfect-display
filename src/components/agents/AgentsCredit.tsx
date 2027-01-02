import { useRouterState } from "@tanstack/react-router";
import { Play } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import { AGENTS_VIDEO, AUTHOR_GITHUB } from "@/components/agents/media";
import { useOwnPart } from "@/hooks/use-page-part";
import { useT } from "@/i18n";
import { loadOptional } from "@/lib/staleBuild";

type PlayerProps = {
  onClose: () => void;
  fullscreen: boolean;
  returnFocus: () => void;
};

const loadPlayer = () => import("@/components/agents/AgentsVideoDialog").then((m) => m.default);
const prefetchPlayer = () => void loadOptional(loadPlayer).catch(() => {});

function Player(props: PlayerProps) {
  const { Part, failed } = useOwnPart(loadPlayer);
  // The chunk did not come (a new build was published, the network dropped):
  // the link does what it would without JavaScript and opens the file itself.
  if (failed) return <OpenTheFile {...props} />;
  if (Part) return <Part {...props} />;
  // Black at once: on a phone the chunk may still be on its way when full screen
  // comes. A <span>: this sits inside the footer's <p>.
  return <span className="fixed left-0 top-0 z-[100] block h-[100dvh] w-full bg-black" />;
}

function OpenTheFile({ onClose }: PlayerProps) {
  useEffect(() => {
    onClose();
    window.location.assign(AGENTS_VIDEO.wide.src);
  }, [onClose]);
  return null;
}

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
  const href = useRouterState({ select: (s) => s.location.href });

  const close = useCallback(() => {
    openRef.current = false;
    setOpen(false);
    if (ownFullscreen.current) exitFullscreen();
    ownFullscreen.current = false;
  }, []);

  // Another page (the back gesture on a phone, a link): the video does not stay over it.
  useEffect(() => {
    if (openRef.current) close();
  }, [href, close]);

  // The footer goes away while the video plays: full screen goes with it.
  useEffect(
    () => () => {
      if (ownFullscreen.current) exitFullscreen();
    },
    [],
  );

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
        onPointerEnter={prefetchPlayer}
        onFocus={prefetchPlayer}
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
        <Player
          onClose={close}
          fullscreen={ownFullscreen.current}
          returnFocus={() => link.current?.focus({ preventScroll: true })}
        />
      ) : null}
    </span>
  );
}
