import { createFileRoute } from "@tanstack/react-router";
import { GoogleReturnPage } from "@/components/auth/pages/GoogleReturnPage";
import { noindex } from "@/lib/seo";

// Back from Google (src/lib/oauth.ts): the ID token arrives in the fragment.
export const Route = createFileRoute("/auth/google")({
  head: () => ({ meta: [{ title: "Google — Tourricon" }, noindex()] }),
  component: GoogleReturnPage,
});
