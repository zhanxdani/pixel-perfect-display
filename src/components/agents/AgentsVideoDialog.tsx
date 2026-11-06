import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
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
  const video = useRef<HTMLVideoElement>(null);
  const resumeAt = useRef(0);
  const [tall, setTall] = useState(() => isPortrait(fullscreen));

  useEffect(() => {
    const mql = window.matchMedia(PORTRAIT_QUERY);
    const update = () => {
      // A second turn before the new file has its metadata keeps the first moment.
      const v = video.current;
      if (v && v.readyState >= HTMLMediaElement.HAVE_METADATA) resumeAt.current = v.currentTime;
      setTall(isPortrait(fullscreen && !!document.fullscreenElement));
    };
    mql.addEventListener("change", update);
    return () => mql.removeEventListener("change", update);
  }, [fullscreen]);

  const media = tall ? AGENTS_VIDEO.tall : AGENTS_VIDEO.wide;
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
          <video
            key={media.src}
            ref={video}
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
            className="h-full w-full object-contain"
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
