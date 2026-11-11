import { useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { miniAppTakeEntry } from "@/lib/tma";

/**
 * The home page inside Telegram (docs/telegram-mini-app.md): Telegram opens
 * it in Russian for everybody, and a launch with a start parameter or of a
 * person who reads another language goes on from here. Called by the page
 * itself, not by the root: the page is alive by then, and the router changes
 * nothing under a page React is still taking over from the server.
 */
export function useMiniAppEntry() {
  const navigate = useNavigate();
  useEffect(() => {
    const to = miniAppTakeEntry();
    if (to) void navigate({ href: to, replace: true });
  }, [navigate]);
}
