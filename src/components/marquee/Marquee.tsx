import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { usePageIdle } from "@/hooks/use-page-idle";
import { useReducedMotion } from "@/hooks/use-reduced-motion";
import { useSwipeLock } from "@/hooks/use-swipe-lock";
import { cn } from "@/lib/utils";

/*
 * A row that moves by itself in an endless loop (docs/living-home.md, «Marquee»).
 *
 * The items are rendered twice; inside a copy they repeat until one copy is
 * wider than the row. The track moves with one transform, 0 → -50% (left) or
 * -50% → 0 (right), linear and endless, at `speed` px/s. Width changes keep
 * the position: the animation goes on from the same point of its loop.
 *
 * It stops while the mouse is over it, while it holds keyboard focus, for 3 s
 * after a touch, off screen, on a hidden tab and when `paused`. It can be
 * dragged with a finger or the mouse (and scrolled sideways with a touchpad)
 * at any time, paused too: the drag moves the loop and lets it coast; a link
 * under a drag does not open. With prefers-reduced-motion it does not move:
 * one copy in a list that scrolls sideways. Only the first set of items is for keyboards and screen readers;
 * the repeats are aria-hidden and renderItem gets `hidden` to drop them from
 * the tab order (tabIndex -1).
 */

export type MarqueeItemContext = {
  /** A repeat: aria-hidden; links and buttons in it need tabIndex={-1}. */
  hidden: boolean;
  /** Position in `items`. */
  index: number;
};

export type MarqueeProps<T> = {
  items: readonly T[];
  getKey: (item: T) => string;
  renderItem: (item: T, ctx: MarqueeItemContext) => ReactNode;
  direction?: "left" | "right";
  /** Pixels per second. */
  speed?: number;
  /** Pixels between items. */
  gap?: number;
  ariaLabel: string;
  /** Stops the row from outside (a pause button, a selected item). */
  paused?: boolean;
  /** Never moves: the reduced-motion list (one copy, scrolls sideways) on every device. */
  still?: boolean;
  /** An item got keyboard focus (e.g. to preload what it opens). */
  onItemFocus?: (item: T) => void;
  className?: string;
};

const TOUCH_HOLD_MS = 3000;
const NEW_ITEM_MS = 450;
/** Movement before a press becomes a drag (a smaller one is a click), px. */
const DRAG_PX = 6;
/** Coasting after a drag: the speed keeps this share every 16 ms; it stops below COAST_MIN px/ms. */
const COAST_FRICTION = 0.94;
const COAST_MIN = 0.02;

type Drag = {
  pointerId: number;
  startX: number;
  startY: number;
  lastX: number;
  moved: boolean;
  /** Recent positions, for the speed at release. */
  samples: { t: number; x: number }[];
};

const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

export function Marquee<T>({
  items,
  getKey,
  renderItem,
  direction = "left",
  speed = 40,
  gap = 12,
  ariaLabel,
  paused = false,
  still = false,
  onItemFocus,
  className,
}: MarqueeProps<T>) {
  const reduced = useReducedMotion() || still;
  // One plain copy for the server and hydration; the loop once the page is idle.
  const started = usePageIdle();
  // The moving loop; before it starts (and with reduced motion) one copy.
  const moving = started && !reduced;
  const rootRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const copyRef = useRef<HTMLDivElement>(null);
  const animRef = useRef<Animation | null>(null);
  const [reps, setReps] = useState(1);

  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [touched, setTouched] = useState(false);
  const [inView, setInView] = useState(true);
  const [pageVisible, setPageVisible] = useState(true);
  const touchTimer = useRef<number | undefined>(undefined);
  const drag = useRef<Drag | null>(null);
  const [dragging, setDragging] = useState(false);
  /** A drag ended over a link: its click must not open it. */
  const swallowClick = useRef(false);
  const coastFrame = useRef<number | undefined>(undefined);
  // A sideways drag on a phone never scrolls the page (iOS).
  useSwipeLock(rootRef, moving);

  const running = !paused && !hovered && !focused && !touched && inView && pageVisible;
  const runningRef = useRef(running);
  runningRef.current = running;

  /* ---- new items fade in ---- */
  const keys = items.map(getKey);
  const keysSig = keys.join("\u0000");
  const known = useRef<Set<string> | null>(null);
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  useIsoLayoutEffect(() => {
    const before = known.current;
    known.current = new Set(keys);
    if (!before) return;
    const added = keys.filter((k) => !before.has(k));
    if (added.length === 0) return;
    setFresh(new Set(added));
    const id = window.setTimeout(() => setFresh(new Set()), NEW_ITEM_MS);
    return () => window.clearTimeout(id);
    // keysSig stands for keys.
  }, [keysSig]);

  /* ---- measuring and the animation ---- */
  // A new direction or the static list: start over. A layout effect declared
  // before the one below, so the old animation is gone before it measures.
  useIsoLayoutEffect(
    () => () => {
      animRef.current?.cancel();
      animRef.current = null;
    },
    [moving, direction],
  );

  useIsoLayoutEffect(() => {
    const root = rootRef.current;
    const track = trackRef.current;
    const copy = copyRef.current;
    if (!moving || !root || !track || !copy || items.length === 0) return;

    const measure = () => {
      const rowWidth = root.clientWidth;
      const copyWidth = copy.getBoundingClientRect().width;
      if (!rowWidth || !copyWidth) return;
      // One copy must be wider than the row, or a gap shows at the loop point.
      const need = Math.max(1, Math.ceil(rowWidth / (copyWidth / reps)));
      if (need !== reps) {
        setReps(need);
        return;
      }
      const duration = (copyWidth / Math.max(1, speed)) * 1000;
      const anim = animRef.current;
      if (!anim) {
        const frames =
          direction === "left"
            ? [{ transform: "translate3d(0, 0, 0)" }, { transform: "translate3d(-50%, 0, 0)" }]
            : [{ transform: "translate3d(-50%, 0, 0)" }, { transform: "translate3d(0, 0, 0)" }];
        const created = track.animate(frames, {
          duration,
          iterations: Infinity,
          easing: "linear",
        });
        if (!runningRef.current) created.pause();
        animRef.current = created;
        return;
      }
      // Same point of the loop at the new length: no jump back to the start.
      const progress = anim.effect?.getComputedTiming().progress ?? 0;
      anim.effect?.updateTiming({ duration });
      anim.currentTime = progress * duration;
    };

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(root);
    ro.observe(copy);
    return () => ro.disconnect();
  }, [moving, reps, speed, direction, items.length]);

  useEffect(() => {
    const anim = animRef.current;
    if (!anim) return;
    if (running) anim.play();
    else anim.pause();
  }, [running]);

  /* ---- off screen, hidden tab ---- */
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const io = new IntersectionObserver(([e]) => setInView(!!e?.isIntersecting));
    io.observe(root);
    const onVisibility = () => setPageVisible(document.visibilityState === "visible");
    onVisibility();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      io.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  useEffect(() => () => window.clearTimeout(touchTimer.current), []);

  /* ---- pointer and keyboard ---- */
  // Move too: a mouse that was already over the row when the page appeared sends no enter.
  const onPointerEnter = (e: PointerEvent) => e.pointerType === "mouse" && setHovered(true);
  const onPointerLeave = (e: PointerEvent) => e.pointerType === "mouse" && setHovered(false);
  const onPointerDown = (e: PointerEvent) => {
    dragStart(e);
    if (e.pointerType === "mouse") return;
    window.clearTimeout(touchTimer.current);
    setTouched(true);
  };
  const releaseTouch = (e: PointerEvent) => {
    if (e.pointerType === "mouse") return;
    window.clearTimeout(touchTimer.current);
    touchTimer.current = window.setTimeout(() => setTouched(false), TOUCH_HOLD_MS);
  };
  const onPointerMove = (e: PointerEvent) => {
    onPointerEnter(e);
    dragMove(e);
  };
  const onPointerUp = (e: PointerEvent) => {
    dragEnd(e, false);
    releaseTouch(e);
  };
  const onPointerCancel = (e: PointerEvent) => {
    dragEnd(e, true);
    releaseTouch(e);
  };

  /** Moves the loop by dx pixels: a positive dx moves the items to the right. */
  const shift = useCallback(
    (dx: number) => {
      const anim = animRef.current;
      const copy = copyRef.current;
      if (!anim || !copy || !dx) return;
      const duration = Number(anim.effect?.getComputedTiming().duration) || 0;
      const copyWidth = copy.getBoundingClientRect().width;
      if (!duration || !copyWidth) return;
      // Left: content moves left as time passes, so moving it right goes back in time.
      const dt = ((direction === "left" ? -dx : dx) / copyWidth) * duration;
      const now = Number(anim.currentTime) || 0;
      anim.currentTime = (((now + dt) % duration) + duration) % duration;
    },
    [direction],
  );

  /** Moves the loop so a focused item is fully in view (keyboard users). */
  const reveal = useCallback(
    (el: HTMLElement) => {
      const root = rootRef.current;
      if (!root) return;
      root.scrollLeft = 0;
      const margin = 16;
      const r = root.getBoundingClientRect();
      const b = el.getBoundingClientRect();
      if (b.left < r.left + margin) shift(r.left + margin - b.left);
      else if (b.right > r.right - margin) shift(r.right - margin - b.right);
    },
    [shift],
  );

  /* ---- dragging ---- */
  const stopCoast = () => {
    if (coastFrame.current !== undefined) cancelAnimationFrame(coastFrame.current);
    coastFrame.current = undefined;
  };
  useEffect(() => stopCoast, []);

  /** After a drag the row coasts at the release speed and slows down. */
  const coast = (speed: number) => {
    stopCoast();
    if (Math.abs(speed) < COAST_MIN * 10) return;
    let v = speed;
    let last = performance.now();
    const step = (now: number) => {
      const dt = Math.min(now - last, 48);
      last = now;
      shift(v * dt);
      v *= Math.pow(COAST_FRICTION, dt / 16);
      coastFrame.current = Math.abs(v) > COAST_MIN ? requestAnimationFrame(step) : undefined;
    };
    coastFrame.current = requestAnimationFrame(step);
  };

  const dragStart = (e: PointerEvent) => {
    if (!moving || !e.isPrimary || (e.pointerType === "mouse" && e.button !== 0)) return;
    stopCoast();
    swallowClick.current = false;
    drag.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      moved: false,
      samples: [{ t: e.timeStamp, x: e.clientX }],
    };
  };
  const dragMove = (e: PointerEvent) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.pointerId) return;
    if (!d.moved) {
      const dx = Math.abs(e.clientX - d.startX);
      const dy = Math.abs(e.clientY - d.startY);
      if (dx < DRAG_PX && dy < DRAG_PX) return;
      // Up or down: the page scrolls, the row stays.
      if (dy >= dx) {
        drag.current = null;
        return;
      }
      d.moved = true;
      setDragging(true);
      rootRef.current?.setPointerCapture(e.pointerId);
    }
    shift(e.clientX - d.lastX);
    d.lastX = e.clientX;
    d.samples.push({ t: e.timeStamp, x: e.clientX });
    while (d.samples.length > 2 && e.timeStamp - d.samples[0]!.t > 100) d.samples.shift();
  };
  const dragEnd = (e: PointerEvent, cancelled: boolean) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.pointerId) return;
    drag.current = null;
    if (!d.moved) return;
    setDragging(false);
    if (cancelled) return;
    swallowClick.current = true;
    const first = d.samples[0]!;
    const dt = e.timeStamp - first.t;
    coast(dt > 0 ? (e.clientX - first.x) / dt : 0);
  };
  const onClickCapture = (e: MouseEvent) => {
    if (!swallowClick.current) return;
    swallowClick.current = false;
    e.preventDefault();
    e.stopPropagation();
  };

  /* ---- touchpad: a sideways scroll moves the row ---- */
  useEffect(() => {
    const root = rootRef.current;
    if (!root || !moving) return;
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
      e.preventDefault();
      stopCoast();
      shift(-e.deltaX);
      // It stands still for a moment after, as after a touch.
      window.clearTimeout(touchTimer.current);
      setTouched(true);
      touchTimer.current = window.setTimeout(() => setTouched(false), TOUCH_HOLD_MS);
    };
    root.addEventListener("wheel", onWheel, { passive: false });
    return () => root.removeEventListener("wheel", onWheel);
  }, [moving, shift]);

  const onFocus = (e: FocusEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (moving && target.matches(":focus-visible")) {
      setFocused(true);
      reveal(target);
    }
  };
  const onBlur = (e: FocusEvent<HTMLDivElement>) => {
    if (!rootRef.current?.contains(e.relatedTarget as Node | null)) setFocused(false);
  };

  const renderCopy = (copy: 0 | 1, sets: number) => (
    <div
      ref={copy === 0 ? copyRef : undefined}
      className="marquee-copy"
      aria-hidden={copy === 1 || undefined}
    >
      {Array.from({ length: sets }, (_, set) =>
        items.map((item, index) => {
          const key = keys[index]!;
          const hidden = copy === 1 || set > 0;
          return (
            <div
              key={`${set}:${key}`}
              className="marquee-item"
              data-new={fresh.has(key) || undefined}
              aria-hidden={(copy === 0 && hidden) || undefined}
              onFocus={hidden || !onItemFocus ? undefined : () => onItemFocus(item)}
            >
              {renderItem(item, { hidden, index })}
            </div>
          );
        }),
      )}
    </div>
  );

  return (
    <div
      ref={rootRef}
      role="group"
      aria-label={ariaLabel}
      data-static={reduced || undefined}
      data-running={moving && running ? true : undefined}
      data-draggable={moving || undefined}
      data-dragging={dragging || undefined}
      className={cn("marquee", className)}
      style={{ "--marquee-gap": `${gap}px` } as CSSProperties}
      onPointerEnter={onPointerEnter}
      onPointerMove={onPointerMove}
      onPointerLeave={onPointerLeave}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onClickCapture={onClickCapture}
      // Links and pictures are dragged as the row, not as files.
      onDragStart={(e) => e.preventDefault()}
      onFocus={onFocus}
      onBlur={onBlur}
    >
      <div ref={trackRef} className="marquee-track">
        {moving ? (
          <>
            {renderCopy(0, reps)}
            {renderCopy(1, reps)}
          </>
        ) : (
          renderCopy(0, 1)
        )}
      </div>
    </div>
  );
}
