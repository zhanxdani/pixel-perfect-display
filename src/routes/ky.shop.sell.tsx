import { createFileRoute, redirect } from "@tanstack/react-router";

// A shop does not apply by itself any more (docs/shop.md, «Как магазин появляется»):
// it writes to us and the staff make it. The old address of «Стать продавцом»
// leads to the contacts.
export const Route = createFileRoute("/ky/shop/sell")({
  beforeLoad: () => {
    throw redirect({ to: "/ky/about", hash: "contacts", statusCode: 301 });
  },
});
