import { createFileRoute } from "@tanstack/react-router";
import { AndroidAppPage } from "@/components/androidApp/AndroidAppPage";
import { androidAppHead, loadAndroidAppPage } from "@/lib/androidApp";

// «Tourricon для Android» (docs/android-app.md): the app's file and how to install it, behind the flag «android_app».
export const Route = createFileRoute("/en/app")({
  loader: ({ context }) => loadAndroidAppPage("en", context.queryClient),
  head: ({ loaderData }) => androidAppHead("en", loaderData),
  component: AndroidApp,
});

function AndroidApp() {
  return <AndroidAppPage initial={Route.useLoaderData().answer} />;
}
