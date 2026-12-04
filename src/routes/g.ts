import { createFileRoute } from "@tanstack/react-router";
import { shortLink } from "@/lib/shortLinks";

// tourricon.com/g: the QR code on the business card for tour organizers (docs/investors.md).
export const Route = createFileRoute("/g")({
  server: { handlers: { GET: shortLink("organizers") } },
});
