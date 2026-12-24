import { Link } from "@tanstack/react-router";
import { ExternalLink } from "lucide-react";
import { useState, type FormEvent } from "react";
import { AdminPageHeader } from "@/components/admin/AdminUi";
import { FormAlert, SubmitButton } from "@/components/auth/AuthForm";
import en from "@/i18n/en";
import ru from "@/i18n/ru";
import staffTexts from "@/i18n/staffTexts";
import { errorText } from "@/lib/errors";
import { useSaveHomeHero, type AdminHero, type HeroDraft } from "@/lib/hero";

const t = staffTexts.admin.hero;

const inputClass =
  "h-11 lg:h-10 w-full rounded-[10px] border border-input bg-card px-3 text-[14px] text-foreground transition-colors duration-150 placeholder:text-muted-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20";

/**
 * The home hero's title and subtitle. The background and the categories
 * under the search are edited in «Главная страница» (/admin/home).
 */
export function HeroEditor({ data }: { data: AdminHero }) {
  const save = useSaveHomeHero();
  const [draft, setDraft] = useState<HeroDraft>(data.draft);
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const set = (key: keyof HeroDraft, value: string) => {
    setDraft((d) => ({ ...d, [key]: value }));
    setNotice(null);
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate(
      { draft, saved: data },
      {
        onSuccess: () => setNotice({ tone: "success", text: t.saved }),
        onError: (err) =>
          setNotice({ tone: "error", text: errorText(err) || ru.auth.errors.generic }),
      },
    );
  };

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6">
      <AdminPageHeader title={t.title}>
        <Link
          to="/"
          target="_blank"
          className="inline-flex min-h-10 items-center gap-1.5 text-[14px] font-semibold text-primary hover:underline"
        >
          {t.openSite}
          <ExternalLink className="h-4 w-4" />
        </Link>
      </AdminPageHeader>

      <p className="rounded-[12px] border border-border bg-secondary px-4 py-3 text-[14px] text-foreground">
        {t.moved}{" "}
        <Link to="/admin/home" className="font-semibold text-primary hover:underline">
          {t.movedLink}
        </Link>
      </p>

      <section className="flex flex-col gap-4 rounded-[16px] border border-border bg-card p-4 shadow-[var(--shadow-card)] md:p-5">
        <div>
          <h2 className="text-[18px] font-bold text-foreground">{t.texts}</h2>
          <p className="mt-1 text-[14px] text-muted-foreground">{t.textsHint}</p>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <Input
            id="hero-title-ru"
            label={t.titleRu}
            value={draft.title_ru}
            placeholder={ru.home.title}
            maxLength={120}
            onChange={(v) => set("title_ru", v)}
          />
          <Input
            id="hero-title-en"
            label={t.titleEn}
            value={draft.title_en}
            placeholder={en.home.title}
            maxLength={120}
            onChange={(v) => set("title_en", v)}
          />
          <Input
            id="hero-subtitle-ru"
            label={t.subtitleRu}
            value={draft.subtitle_ru}
            placeholder={ru.home.subtitle}
            maxLength={300}
            onChange={(v) => set("subtitle_ru", v)}
          />
          <Input
            id="hero-subtitle-en"
            label={t.subtitleEn}
            value={draft.subtitle_en}
            placeholder={en.home.subtitle}
            maxLength={300}
            onChange={(v) => set("subtitle_en", v)}
          />
        </div>
      </section>

      <div className="flex flex-col gap-3">
        {notice ? <FormAlert tone={notice.tone}>{notice.text}</FormAlert> : null}
        <SubmitButton
          loading={save.isPending}
          disabled={save.isPending}
          className="sm:w-auto sm:self-start sm:px-8"
        >
          {t.save}
        </SubmitButton>
      </div>
    </form>
  );
}

function Input({
  id,
  label,
  value,
  onChange,
  ...props
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  maxLength?: number;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[13px] font-semibold text-foreground">
        {label}
      </label>
      <input
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={inputClass}
        {...props}
      />
    </div>
  );
}
