import { createFileRoute } from "@tanstack/react-router";
import { shortLink } from "@/lib/shortLinks";

// tourricon.app/i: the QR code on the business card for investors (docs/investors.md).
export const Route = createFileRoute("/i")({
  server: { handlers: { GET: shortLink("investors") } },
});
