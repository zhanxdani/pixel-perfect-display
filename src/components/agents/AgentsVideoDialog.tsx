import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { HideTabBar } from "@/components/app-shell/HideTabBar";
import { AGENTS_VIDEO, PORTRAIT_QUERY } from "@/components/agents/media";
import { useT } from "@/i18n";

/**
 * The video of the agents building the site on a black screen over the page
 * (docs/agents-demo.md). Portrait (phones): the 9:16 reel; landscape
 * (laptops): the 16:9 cut. Turning the phone swaps the cut at the same
 * moment. Loaded on the first click on «AI-Agents» (AgentsCredit), which
 * also takes care of the browser's full screen.
 */
/**
 * Portrait or landscape. In our own full screen the window is still being
 * resized when the player mounts (a narrow laptop window turns landscape a
 * moment later), so the screen decides there; otherwise the window.
 */
function isPortrait(fullscreen: boolean) {
  if (fullscreen) {
    const type = window.screen.orientation?.type;
    if (type) return type.startsWith("portrait");
    return window.screen.height > window.screen.width;
  }
  return window.matchMedia(PORTRAIT_QUERY).matches;
}

export default function AgentsVideoDialog({
  onClose,
  fullscreen,
  returnFocus,
}: {
  onClose: () => void;
  /** The page asked for full screen for the video (AgentsCredit). */
  fullscreen: boolean;
  /** Back to «AI-Agents»: the click itself may leave focus nowhere (full screen). */
  returnFocus: () => void;
}) {
  const t = useT().footer.credit;
  const video = useRef<HTMLVideoElement | null>(null);
  const resumeAt = useRef(0);
  const [tall, setTall] = useState(() => isPortrait(fullscreen));
  // When this <video> goes away (closed, or the other cut), stop the download it
  // started. Checked after the commit: in development StrictMode detaches and
  // re-attaches refs once, and that element stays on the page with its src.
  const videoRef = useCallback((el: HTMLVideoElement | null) => {
    video.current = el;
    if (!el) return;
    return () => {
      if (video.current === el) video.current = null;
      queueMicrotask(() => {
        if (el.isConnected) return;
        el.removeAttribute("src");
        el.load();
      });
    };
  }, []);
  /** The file that did not load (missing, not decodable): its cut shows a message instead. */
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  useEffect(() => {
    const mql = window.matchMedia(PORTRAIT_QUERY);
    // Our full screen as last reported. Leaving it (Esc), Chromium reports the
    // window's new orientation before fullscreenchange, and the player closes
    // on that event: swapping the cut then would only download the other file.
    const inFullscreen = { current: !!document.fullscreenElement };
    const onFullscreen = () => {
      inFullscreen.current = !!document.fullscreenElement;
    };
    const update = () => {
      if (fullscreen && inFullscreen.current && !document.fullscreenElement) return;
      // A second turn before the new file has its metadata keeps the first moment.
      const v = video.current;
      if (v && v.readyState >= HTMLMediaElement.HAVE_METADATA) resumeAt.current = v.currentTime;
      setTall(isPortrait(fullscreen && !!document.fullscreenElement));
    };
    document.addEventListener("fullscreenchange", onFullscreen);
    mql.addEventListener("change", update);
    return () => {
      document.removeEventListener("fullscreenchange", onFullscreen);
      mql.removeEventListener("change", update);
    };
  }, [fullscreen]);

  const media = tall ? AGENTS_VIDEO.tall : AGENTS_VIDEO.wide;
  const failed = failedSrc === media.src;
  // 100dvh: the part of the screen the browser's bars leave (iPhone).
  const screen = "fixed left-0 top-0 z-[100] h-[100dvh] w-full bg-black";
  return (
    <DialogPrimitive.Root open onOpenChange={(open) => !open && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className={screen} />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            returnFocus();
          }}
          className={`${screen} flex items-center justify-center outline-none`}
          data-testid="agents-video"
          data-cut={tall ? "tall" : "wide"}
        >
          <HideTabBar />
          <DialogPrimitive.Title className="sr-only">{t.agentsHint}</DialogPrimitive.Title>
          {failed ? (
            <p className="px-6 text-center text-[17px] text-white/80">{t.unavailable}</p>
          ) : null}
          <video
            key={media.src}
            ref={videoRef}
            src={media.src}
            poster={media.poster}
            autoPlay
            muted
            loop
            playsInline
            controls
            preload="auto"
            onLoadedMetadata={(e) => {
              if (resumeAt.current > 0) e.currentTarget.currentTime = resumeAt.current;
            }}
            onError={() => setFailedSrc(media.src)}
            className={failed ? "hidden" : "h-full w-full object-contain"}
          />
          <DialogPrimitive.Close
            aria-label={t.close}
            className="absolute right-[max(12px,env(safe-area-inset-right))] top-[max(12px,env(safe-area-inset-top))] flex h-11 w-11 cursor-pointer items-center justify-center rounded-full bg-white/15 text-white backdrop-blur-md transition-colors duration-150 hover:bg-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <X className="h-5 w-5" aria-hidden />
          </DialogPrimitive.Close>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
