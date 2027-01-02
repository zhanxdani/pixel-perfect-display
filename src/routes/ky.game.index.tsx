import { createFileRoute } from "@tanstack/react-router";
import { GamePage } from "@/components/game/GamePage";
import { gameHead, loadGamePage } from "@/lib/game";

// «Галоп по джайлоо» (docs/game.md): the 3D game, behind the switch «game».
export const Route = createFileRoute("/ky/game/")({
  loader: ({ context }) => loadGamePage(context.queryClient),
  head: ({ loaderData }) => gameHead("ky", loaderData),
  component: GamePage,
});
