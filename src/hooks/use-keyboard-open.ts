import { useEffect, useState } from "react";

/**
 * Whether the on-screen keyboard is up: the visual viewport got much
 * shorter than the window while a text field has the focus. Bars pinned to
 * the bottom hide meanwhile instead of riding up over the form. false on
 * desktops and where visualViewport is unknown.
 */
export function useKeyboardOpen(threshold = 120) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const check = () => {
      const el = document.activeElement;
      const typing =
        !!el &&
        (el.tagName === "INPUT" ||
          el.tagName === "TEXTAREA" ||
          (el as HTMLElement).isContentEditable);
      setOpen(typing && window.innerHeight - vv.height > threshold);
    };
    vv.addEventListener("resize", check);
    document.addEventListener("focusin", check);
    document.addEventListener("focusout", () => setTimeout(check, 50));
    check();
    return () => {
      vv.removeEventListener("resize", check);
      document.removeEventListener("focusin", check);
    };
  }, [threshold]);
  return open;
}
