import { createFileRoute } from "@tanstack/react-router";
import { Check, Sparkles } from "lucide-react";
import ru from "@/i18n/ru";

export const Route = createFileRoute("/organizer/_cabinet/plan")({
  head: () => ({
    meta: [
      { title: `${ru.cabinet.organizer.plan.title} — Tourricon` },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: PlanPage,
});

const t = ru.cabinet.organizer.plan;

function PlanPage() {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="h2-display text-foreground">{t.title}</h1>
      <div className="max-w-[560px] rounded-[20px] border border-primary/30 bg-card p-6 shadow-[var(--shadow-card)] ring-1 ring-primary/10 md:p-8">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <span className="flex h-12 w-12 items-center justify-center rounded-[12px] bg-primary text-primary-foreground">
            <Sparkles className="h-6 w-6" />
          </span>
          <span className="chip">{t.badge}</span>
        </div>
        <h2 className="mt-5 h3-display text-foreground">{t.name}</h2>
        <p className="mt-1 text-[32px] font-bold leading-tight text-foreground">0 сом</p>
        <p className="mt-3 text-[15px] text-muted-foreground">{t.text}</p>
        <ul className="mt-6 flex flex-col gap-3">
          {t.features.map((f) => (
            <li key={f} className="flex items-start gap-3 text-[15px] text-foreground">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-secondary text-primary">
                <Check className="h-3.5 w-3.5" />
              </span>
              {f}
            </li>
          ))}
        </ul>
        <p className="mt-6 border-t border-border pt-4 text-[14px] text-muted-foreground">
          {t.note}
        </p>
      </div>
    </div>
  );
}
