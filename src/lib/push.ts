import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { SiteLang } from "@/i18n";
import { useAuth } from "@/lib/auth";
import { isIosApp } from "@/lib/iosApp";
import { isStandalone } from "@/lib/pwa";
import { rpc } from "@/lib/rpc";
import { isMiniApp } from "@/lib/tma";

/*
 * Browser notifications (docs/push.md): this browser's subscription, the
 * account's categories, «Проверить», and the kick of push-notify after an
 * event. The service worker (public/sw.js) shows what arrives.
 */

/** The public VAPID key (docs/push.md, «Ключи»): without it the browser cannot subscribe. */
const VAPID_PUBLIC_KEY = (import.meta.env["VITE_VAPID_PUBLIC_KEY"] as string | undefined) ?? "";

/**
 * What this browser can do:
 * - `ok` — subscribe (permission not refused);
 * - `denied` — the person refused notifications to the site in the browser;
 * - `ios-install` — iPhone / iPad: only a site added to the home screen gets them;
 * - `telegram` — inside the Telegram Mini App: the bot writes there;
 * - `ios-app` — inside the iOS app: its web view has no Push API, the app's own
 *   notifications are a later stage (docs/ios-app.md);
 * - `unsupported` — no Push API, no service worker, or no key.
 */
export type PushSupport = "ok" | "denied" | "ios-install" | "telegram" | "ios-app" | "unsupported";

const isIos = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

export function pushSupport(): PushSupport {
  if (typeof window === "undefined") return "unsupported";
  if (isMiniApp()) return "telegram";
  if (isIosApp()) return "ios-app";
  // Safari on iOS has the Push API only in a site opened from the home screen.
  if (isIos() && !isStandalone()) return "ios-install";
  if (
    !VAPID_PUBLIC_KEY ||
    !("serviceWorker" in navigator) ||
    !("PushManager" in window) ||
    !("Notification" in window)
  ) {
    return "unsupported";
  }
  return Notification.permission === "denied" ? "denied" : "ok";
}

/** What this browser can do, known only in the browser: null on the server and in the first render. */
export function usePushSupport(): PushSupport | null {
  const [support, setSupport] = useState<PushSupport | null>(null);
  useEffect(() => setSupport(pushSupport()), []);
  return support;
}

/** The service worker's registration, if there is one (public/sw.js, src/lib/pwa.ts). */
async function registration(): Promise<ServiceWorkerRegistration | null> {
  if (!("serviceWorker" in navigator)) return null;
  const now = await navigator.serviceWorker.getRegistration("/");
  if (now?.active) return now;
  // Just registered: wait for it, but not forever (none in development without the switch).
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 5000)),
  ]);
}

/** This browser's subscription, or null. */
export async function currentSubscription(): Promise<PushSubscription | null> {
  if (pushSupport() !== "ok") return null;
  const reg = await registration();
  return (await reg?.pushManager.getSubscription()) ?? null;
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const base64 = (base64url + "=".repeat((4 - (base64url.length % 4)) % 4))
    .replace(/-/g, "+")
    .replace(/_/g, "/");
  const raw = atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

/** Why switching on failed: the person said no, or something else. */
export class PushDenied extends Error {}

export type PushStatus = {
  available: boolean;
  bookings: boolean;
  chat: boolean;
  trips: boolean;
  devices: number;
  this_device: boolean;
};

/**
 * Switches notifications on in this browser: the permission (must be called
 * from a click), the subscription with our key, and the row in the database.
 */
export async function enablePush(lang: SiteLang): Promise<PushStatus> {
  if (pushSupport() !== "ok") throw new PushDenied("not supported");
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new PushDenied(permission);
  const reg = await registration();
  if (!reg) throw new Error("no service worker");
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: keyBytes(VAPID_PUBLIC_KEY),
    }));
  const json = sub.toJSON();
  return rpc<PushStatus>("save_push_subscription", {
    p_endpoint: sub.endpoint,
    p_p256dh: json.keys?.["p256dh"] ?? "",
    p_auth: json.keys?.["auth"] ?? "",
    p_lang: lang,
    p_user_agent: navigator.userAgent.slice(0, 300),
  });
}

/** Switches them off in this browser: the database first, then the browser's subscription. */
export async function disablePush(): Promise<void> {
  const sub = await currentSubscription();
  if (!sub) return;
  await rpc("delete_push_subscription", { p_endpoint: sub.endpoint });
  await sub.unsubscribe().catch(() => false);
}

/**
 * Before signing out: this browser stops notifying the account. Best effort
 * and quick — signing out never waits for it long.
 */
export async function forgetPushOnSignOut(): Promise<void> {
  try {
    await Promise.race([disablePush(), new Promise((r) => setTimeout(r, 1500))]);
  } catch {
    // The subscription stays; the next account signed in here takes it over.
  }
}

const keys = {
  status: (uid: string | null) => ["push-status", uid] as const,
};

/** The account's categories and this browser's state (my_push_status). */
export function usePushStatus(enabled = true) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: keys.status(uid),
    enabled: !!uid && enabled,
    queryFn: async () => {
      const sub = await currentSubscription().catch(() => null);
      return rpc<PushStatus>("my_push_status", { p_endpoint: sub?.endpoint ?? null });
    },
  });
}

/**
 * A change, then the status it answers. `keepDevice`: the answer does not know
 * this browser (set_push_prefs has no endpoint), so «this device» stays as it was.
 */
function usePushMutation<A>(
  fn: (arg: A) => Promise<PushStatus | boolean | void>,
  keepDevice = false,
) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const key = keys.status(user?.id ?? null);
  return useMutation({
    mutationFn: fn,
    onSuccess: (data) => {
      if (data && typeof data === "object") {
        qc.setQueryData<PushStatus>(key, (old) =>
          keepDevice && old ? { ...data, this_device: old.this_device } : data,
        );
      } else void qc.invalidateQueries({ queryKey: key });
    },
  });
}

/** The switch «Получать на этом устройстве». */
export const useSetPushOnThisDevice = (lang: SiteLang) =>
  usePushMutation((on: boolean) => (on ? enablePush(lang) : disablePush()));

/** The categories; a missing one stays as it is. */
export const useSetPushPrefs = () =>
  usePushMutation(
    (p: { bookings?: boolean; chat?: boolean; trips?: boolean }) =>
      rpc<PushStatus>("set_push_prefs", {
        p_bookings: p.bookings ?? null,
        p_chat: p.chat ?? null,
        p_trips: p.trips ?? null,
      }),
    true,
  );

/** «Проверить»: a notification to every browser of the account, sent at once. */
export const useSendTestPush = () =>
  usePushMutation(async () => {
    const queued = await rpc<boolean>("send_test_push");
    kickPushNotifications();
    return queued;
  });

/**
 * Asks push-notify to send now (docs/push.md): the page that caused a
 * notification starts it with the visitor's session; pg_cron picks up the rest
 * within a minute. The database lets one start in 10 seconds and none while
 * the flag is off. Fire and forget.
 */
export function kickPushNotifications() {
  void supabase.functions.invoke("push-notify", { body: {} }).catch(() => {});
}

/* ---------------- «Включить уведомления?» after a booking ---------------- */

const OFFERED = "tourricon:push-offered";

/** The offer is made once per browser. */
export function pushOffered(): boolean {
  try {
    return window.localStorage.getItem(OFFERED) !== null;
  } catch {
    return true; // no storage: do not risk asking on every booking
  }
}

export function markPushOffered() {
  try {
    window.localStorage.setItem(OFFERED, new Date().toISOString());
  } catch {
    // Nothing to keep it in.
  }
}
