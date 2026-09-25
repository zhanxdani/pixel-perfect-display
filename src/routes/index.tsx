import { createFileRoute, Link } from "@tanstack/react-router";
import heroImage from "@/assets/hero-kyrgyzstan.jpg";
import ru from "@/i18n/ru";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Tourricon — туры по Кыргызстану от местных гидов" },
      { name: "description", content: ru.home.subtitle },
      { property: "og:title", content: "Tourricon — туры по Кыргызстану от местных гидов" },
      { property: "og:description", content: ru.home.subtitle },
    ],
  }),
  component: Index,
});

function Index() {
  return (
    <>
      <section className="relative isolate">
        <img
          src={heroImage}
          alt="Горы Кыргызстана"
          width={1920}
          height={1200}
          className="absolute inset-0 h-full w-full object-cover"
        />
        <div className="absolute inset-0 bg-foreground/45" />
        <div className="container-page relative flex min-h-[560px] flex-col justify-end pb-16 pt-32 md:min-h-[680px] md:pb-24">
          <h1 className="h1-display max-w-3xl text-card">{ru.home.title}</h1>
          <p className="mt-5 max-w-xl text-[17px] text-card/85">{ru.home.subtitle}</p>
          <div className="mt-10">
            <Link
              to="/tours"
              className="inline-flex items-center justify-center rounded-[12px] bg-card px-6 py-3.5 text-[15px] font-semibold text-primary transition-colors duration-150 hover:bg-card/90"
            >
              {ru.home.cta}
            </Link>
          </div>
        </div>
      </section>

      <section className="container-page section-y">
        <h2 className="h2-display text-foreground">{ru.pages.tours.title}</h2>
        <p className="mt-4 max-w-xl text-[17px] text-muted-foreground">{ru.pages.tours.description}</p>
        <p className="mt-10 inline-flex rounded-[12px] border border-border bg-card px-4 py-3 text-[15px] font-medium text-muted-foreground">
          {ru.common.inDevelopment}
        </p>
      </section>
    </>
  );
}
