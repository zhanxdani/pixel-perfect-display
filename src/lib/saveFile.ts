import { isIosApp } from "@/lib/iosApp";
import { isMiniApp } from "@/lib/tma";

/**
 * Whether a file made on the page (a picture, a CSV) can be saved here. Not in
 * the apps nor in the Telegram Mini App: their web views open no blob: address,
 * and the button would do nothing (health audit HA-0114). In the browser only:
 * the server does not know.
 */
export const canSaveFiles = () => typeof window !== "undefined" && !isIosApp() && !isMiniApp();

/** Saves a file made on the page; where it cannot be saved, nothing happens — ask canSaveFiles first. */
export function saveFile(file: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(file);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
