import { createFileRoute } from "@tanstack/react-router";
import { OtaraPage } from "@/components/game/GamePage";
import { gameHead, loadGamePage } from "@/lib/game";

// «Отара» (docs/game.md): the second 3D game, behind the same switch «game».
export const Route = createFileRoute("/ky/game_/otara")({
  loader: ({ context }) => loadGamePage(context.queryClient),
  head: ({ loaderData }) => gameHead("ky", loaderData, "otara"),
  component: OtaraPage,
});
