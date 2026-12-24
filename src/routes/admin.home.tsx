import { createFileRoute, Link } from "@tanstack/react-router";
import { Clapperboard, ExternalLink, ImagePlus, Pencil } from "lucide-react";
import { useId, useRef, useState, type ChangeEvent } from "react";
import { AdminPageHeader, dialogButton, rowButton } from "@/components/admin/AdminUi";
import { HeroFrames } from "@/components/admin/home/HeroFrames";
import { HeroMediaForm } from "@/components/admin/home/HeroMediaForm";
import { HeroMediaHistory } from "@/components/admin/home/HeroMediaHistory";
import { ErrorBlock, LoadingBlock } from "@/components/LoadingBlock";
import staffTexts from "@/i18n/staffTexts";
import { MEDIA_LIMITS, readableLink, useAdminHeroMedia } from "@/lib/livingHome";
import { cn } from "@/lib/utils";
import type { AdminHeroMedia, HeroMediaKind } from "@/types/living";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/admin/home")({
  head: () => ({ meta: [noindex()] }),
  component: AdminHomePage,
});

const t = staffTexts.admin.home;

type Editor = {
  key: number;
  initial: AdminHeroMedia | null;
  kind: HeroMediaKind;
  file: File | null;
};

/** The home page background — a photo or a video — and its history (docs/living-home.md). */
function AdminHomePage() {
  const media = useAdminHeroMedia();
  const [editor, setEditor] = useState<Editor | null>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const videoInput = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLDivElement>(null);

  const open = (next: Omit<Editor, "key">) => {
    setEditor({ ...next, key: Date.now() });
    requestAnimationFrame(() =>
      formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
    );
  };
  const onFile = (kind: HeroMediaKind) => (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) open({ initial: null, kind, file });
  };

  const active = media.data?.find((m) => m.is_active) ?? null;

  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader title={t.title}>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/"
            target="_blank"
            className="inline-flex min-h-10 items-center gap-1.5 px-2 text-[14px] font-semibold text-primary hover:underline"
          >
            {t.openSite}
            <ExternalLink className="h-4 w-4" />
          </Link>
          <button
            type="button"
            onClick={() => photoInput.current?.click()}
            disabled={!!editor}
            className={cn(
              dialogButton,
              "border border-border bg-card text-primary hover:bg-secondary",
            )}
          >
            <ImagePlus className="h-4 w-4" />
            {t.uploadPhoto}
          </button>
          <button
            type="button"
            onClick={() => videoInput.current?.click()}
            disabled={!!editor}
            className={cn(dialogButton, "bg-primary text-primary-foreground hover:bg-primary/90")}
          >
            <Clapperboard className="h-4 w-4" />
            {t.uploadVideo}
          </button>
          <input
            ref={photoInput}
            type="file"
            accept={MEDIA_LIMITS.imageTypes.join(",")}
            onChange={onFile("image")}
            name="hero-photo"
            tabIndex={-1}
            aria-hidden
            className="sr-only"
          />
          <input
            ref={videoInput}
            type="file"
            accept="video/mp4"
            onChange={onFile("video")}
            name="hero-video"
            tabIndex={-1}
            aria-hidden
            className="sr-only"
          />
        </div>
      </AdminPageHeader>

      {media.isPending ? (
        <LoadingBlock />
      ) : media.isError ? (
        <ErrorBlock onRetry={() => void media.refetch()} />
      ) : (
        <>
          <div ref={formRef} className="scroll-mt-24">
            {editor ? (
              <HeroMediaForm
                key={editor.key}
                initial={editor.initial}
                kind={editor.kind}
                file={editor.file}
                onClose={() => setEditor(null)}
              />
            ) : (
              <CurrentHero
                media={active}
                onEdit={() => active && open({ initial: active, kind: active.kind, file: null })}
              />
            )}
          </div>
          <HeroMediaHistory
            rows={media.data}
            editingId={editor?.initial?.id ?? null}
            onEdit={(row) => open({ initial: row, kind: row.kind, file: null })}
          />
        </>
      )}
    </div>
  );
}

function CurrentHero({ media, onEdit }: { media: AdminHeroMedia | null; onEdit: () => void }) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className="flex flex-col gap-4 rounded-[16px] border border-border bg-card p-4 shadow-[var(--shadow-card)] md:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id={id} className="text-[18px] font-bold text-foreground">
            {t.current}
          </h2>
          <p className="mt-1 text-[14px] text-muted-foreground">
            {media ? t.currentHint : t.noActive}
          </p>
        </div>
        {media ? (
          <button
            type="button"
            onClick={onEdit}
            className={cn(rowButton, "h-11 px-3 text-primary hover:bg-secondary lg:h-10")}
          >
            <Pencil className="h-3.5 w-3.5" />
            {t.edit}
          </button>
        ) : null}
      </div>
      {media ? (
        <div className="flex flex-col gap-5">
          <HeroFrames
            media={{
              kind: media.kind,
              image: media.kind === "video" ? media.poster_url : media.image_url,
              video: media.video_mp4_url,
              mobileImage: media.mobile_image_url,
              alt: media.alt_ru ?? "",
              place: media.place_label_ru ?? "",
              focalX: media.focal_x,
              focalY: media.focal_y,
            }}
          />
          <dl className="grid gap-x-6 gap-y-3 border-t border-border pt-4 text-[14px] sm:grid-cols-2 lg:grid-cols-3">
            <Info label={t.altRu} value={media.alt_ru} />
            <Info label={t.altEn} value={media.alt_en} />
            <Info label={t.placeRu} value={media.place_label_ru} />
            <Info label={t.placeEn} value={media.place_label_en} />
            <Info label={t.placeHref} value={media.place_href && readableLink(media.place_href)} />
            <Info label={t.focal} value={`${media.focal_x}% × ${media.focal_y}%`} />
          </dl>
        </div>
      ) : null}
    </section>
  );
}

function Info({ label, value }: { label: string; value: string | null }) {
  return (
    <div>
      <dt className="text-[13px] font-semibold text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 break-words text-foreground">{value || "—"}</dd>
    </div>
  );
}
