import { createFileRoute } from "@tanstack/react-router";
import { DeleteAccountPage } from "@/components/pages/DeleteAccountPage";
import { staticHead } from "@/lib/pageSeo";

// «Удаление аккаунта» (docs/android-app.md): the steps Google Play links to.
export const Route = createFileRoute("/en/delete-account")({
  head: () => staticHead("en", "deleteAccount", "/delete-account"),
  component: DeleteAccountPage,
});
