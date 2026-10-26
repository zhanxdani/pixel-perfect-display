import { useT } from "@/i18n";

export function PlaceholderPage({
  title,
  description,
  eyebrow,
}: {
  title: string;
  description?: string;
  eyebrow?: string;
}) {
  const t = useT();
  return (
    <div className="container-page section-y">
      <div className="max-w-2xl">
        {eyebrow ? <span className="chip mb-6">{eyebrow}</span> : null}
        <h1 className="h1-display text-foreground">{title}</h1>
        {description ? (
          <p className="mt-5 text-[17px] text-muted-foreground">{description}</p>
        ) : null}
        <p className="mt-10 inline-flex rounded-[12px] border border-border bg-card px-4 py-3 text-[15px] font-medium text-muted-foreground">
          {t.common.inDevelopment}
        </p>
      </div>
    </div>
  );
}
