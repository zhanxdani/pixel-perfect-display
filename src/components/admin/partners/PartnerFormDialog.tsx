import { ImagePlus, Loader2 } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { dialogButton, dialogField, rowButton } from "@/components/admin/AdminUi";
import { FormAlert } from "@/components/auth/AuthForm";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import ru from "@/i18n/ru";
import { errorText } from "@/lib/errors";
import {
  emptyPartnerDraft,
  isPartnerLinkValid,
  LOGO_MAX_BYTES,
  LOGO_TYPES,
  normalizePartnerLink,
  partnerToDraft,
  removePartnerLogos,
  uploadPartnerLogo,
  useSavePartner,
  type Partner,
  type PartnerDraft,
} from "@/lib/partners";
import { cn } from "@/lib/utils";

const t = ru.admin.partners;
const LOGO_MIN_WIDTH = 200;

/** What the dialog edits: a new partner, or one from the list. */
export type PartnerEditor = { partner: Partner | null } | null;

/** «Новый партнёр» / «Партнёр «…»»: name, logo, descriptions, links, shown on the site. */
export function PartnerFormDialog({
  editor,
  onClose,
}: {
  editor: PartnerEditor;
  onClose: () => void;
}) {
  // Keep the last form while the dialog animates closed.
  const [last, setLast] = useState(editor);
  useEffect(() => {
    if (editor) setLast(editor);
  }, [editor]);
  const shown = editor ?? last;
  const close = useRef<() => void>(onClose);

  return (
    <Dialog open={!!editor} onOpenChange={(v) => !v && close.current()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] max-w-[640px] overflow-y-auto rounded-[16px]">
        {shown ? (
          <PartnerForm
            key={shown.partner?.id ?? "new"}
            partner={shown.partner}
            onClose={onClose}
            registerClose={(fn) => {
              close.current = fn;
            }}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

async function checkLogo(file: File): Promise<string | null> {
  if (!(LOGO_TYPES as readonly string[]).includes(file.type)) return t.logoBadType;
  if (file.size > LOGO_MAX_BYTES) return t.logoTooBig;
  const url = URL.createObjectURL(file);
  try {
    const width = await new Promise<number>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img.naturalWidth);
      img.onerror = reject;
      img.src = url;
    });
    return width < LOGO_MIN_WIDTH ? t.logoTooSmall : null;
  } catch {
    return t.logoBadType;
  } finally {
    URL.revokeObjectURL(url);
  }
}

type LinkKind = "website" | "instagram" | "telegram";
const LINK_FIELDS = [
  { kind: "website", field: "website_url", label: t.website, placeholder: t.websitePlaceholder },
  {
    kind: "instagram",
    field: "instagram_url",
    label: t.instagram,
    placeholder: t.instagramPlaceholder,
  },
  {
    kind: "telegram",
    field: "telegram_url",
    label: t.telegram,
    placeholder: t.telegramPlaceholder,
  },
] as const satisfies readonly {
  kind: LinkKind;
  field: keyof PartnerDraft;
  label: string;
  placeholder: string;
}[];

function PartnerForm({
  partner,
  onClose,
  registerClose,
}: {
  partner: Partner | null;
  onClose: () => void;
  registerClose: (fn: () => void) => void;
}) {
  const save = useSavePartner();
  const [draft, setDraft] = useState<PartnerDraft>(() =>
    partner ? partnerToDraft(partner) : emptyPartnerDraft(),
  );
  const [busy, setBusy] = useState(false);
  const [logoError, setLogoError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [badLinks, setBadLinks] = useState<ReadonlySet<LinkKind>>(new Set());
  const uploaded = useRef<string[]>([]);
  const input = useRef<HTMLInputElement>(null);

  const set = <K extends keyof PartnerDraft>(key: K, value: PartnerDraft[K]) => {
    setDraft((d) => ({ ...d, [key]: value }));
    setError(null);
  };

  // Closing without saving: the uploads are not needed.
  const cancel = () => {
    if (save.isPending || busy) return;
    void removePartnerLogos(uploaded.current);
    onClose();
  };
  useEffect(() => {
    registerClose(cancel);
  });

  const pick = async (file: File) => {
    setLogoError(null);
    const problem = await checkLogo(file);
    if (problem) return setLogoError(problem);
    setBusy(true);
    try {
      const url = await uploadPartnerLogo(file);
      uploaded.current.push(url);
      set("logo_url", url);
    } catch {
      setLogoError(t.uploadFailed);
    } finally {
      setBusy(false);
    }
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!draft.name.trim()) return setError(t.nameRequired);
    if (!draft.logo_url) return setError(t.logoRequired);
    const bad = new Set(
      LINK_FIELDS.filter(
        ({ kind, field }) => !isPartnerLinkValid(kind, normalizePartnerLink(kind, draft[field])),
      ).map((f) => f.kind),
    );
    setBadLinks(bad);
    if (bad.size > 0) return setError(t.badLink);
    save.mutate(
      { id: partner?.id ?? null, draft },
      {
        onSuccess: () => {
          // The replaced logo and other uploads nobody uses now.
          void removePartnerLogos(
            [...uploaded.current, partner?.logo_url].filter((u) => u !== draft.logo_url),
          );
          toast.success(t.saved);
          onClose();
        },
        onError: (err) => setError(errorText(err) || ru.auth.errors.generic),
      },
    );
  };

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle className="text-[20px]">
          {partner ? t.editTitle.replace("{name}", partner.name) : t.newTitle}
        </DialogTitle>
        <DialogDescription className="text-[14px]">{t.formHint}</DialogDescription>
      </DialogHeader>
      {error ? <FormAlert>{error}</FormAlert> : null}

      <Field label={t.name} required>
        <input
          value={draft.name}
          maxLength={80}
          aria-required
          onChange={(e) => set("name", e.target.value)}
          className={cn(dialogField, "h-10")}
        />
      </Field>

      <div className="flex flex-col gap-2">
        <span className="text-[14px] font-semibold text-foreground">
          {t.logo}
          <span className="text-destructive"> *</span>
        </span>
        <div className="flex flex-wrap items-center gap-3">
          <span className="relative flex h-20 w-36 shrink-0 items-center justify-center overflow-hidden rounded-[12px] border border-border bg-background p-3">
            {draft.logo_url ? (
              <img src={draft.logo_url} alt="" className="max-h-full max-w-full object-contain" />
            ) : (
              <ImagePlus className="h-6 w-6 text-muted-foreground" />
            )}
            {busy ? (
              <span className="absolute inset-0 flex items-center justify-center bg-background/70">
                <Loader2 className="h-5 w-5 animate-spin" aria-label={t.uploading} />
              </span>
            ) : null}
          </span>
          <input
            ref={input}
            type="file"
            accept={LOGO_TYPES.join(",")}
            className="sr-only"
            tabIndex={-1}
            aria-hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void pick(file);
            }}
          />
          <button
            type="button"
            onClick={() => input.current?.click()}
            disabled={busy || save.isPending}
            className={cn(rowButton, "h-10 px-3 text-primary hover:bg-secondary lg:h-10")}
          >
            <ImagePlus className="h-4 w-4" />
            {draft.logo_url ? t.replaceLogo : t.uploadLogo}
          </button>
        </div>
        <p
          role={logoError ? "alert" : undefined}
          className={cn("text-[13px]", logoError ? "text-destructive" : "text-muted-foreground")}
        >
          {logoError ?? t.logoHint}
        </p>
      </div>

      <Field label={t.descriptionRu}>
        <textarea
          value={draft.description_ru}
          maxLength={3000}
          rows={4}
          onChange={(e) => set("description_ru", e.target.value)}
          className={dialogField}
        />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t.descriptionEn}>
          <textarea
            value={draft.description_en}
            maxLength={3000}
            rows={3}
            onChange={(e) => set("description_en", e.target.value)}
            className={dialogField}
          />
        </Field>
        <Field label={t.descriptionKy}>
          <textarea
            value={draft.description_ky}
            maxLength={3000}
            rows={3}
            onChange={(e) => set("description_ky", e.target.value)}
            className={dialogField}
          />
        </Field>
        <p className="-mt-1 text-[13px] text-muted-foreground sm:col-span-2">{t.descriptionHint}</p>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        {LINK_FIELDS.map(({ kind, field, label, placeholder }) => (
          <Field key={kind} label={label}>
            <input
              value={draft[field]}
              inputMode="url"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              maxLength={300}
              placeholder={placeholder}
              aria-invalid={badLinks.has(kind) || undefined}
              onChange={(e) => {
                set(field, e.target.value);
                setBadLinks((s) => (s.has(kind) ? new Set([...s].filter((k) => k !== kind)) : s));
              }}
              className={cn(dialogField, "h-10", badLinks.has(kind) && "border-destructive")}
            />
          </Field>
        ))}
      </div>

      <Field label={t.slug} hint={t.slugHint}>
        <input
          value={draft.slug}
          maxLength={60}
          autoCapitalize="off"
          spellCheck={false}
          onChange={(e) => set("slug", e.target.value)}
          className={cn(dialogField, "h-10")}
        />
      </Field>

      <label className="flex items-center gap-3 text-[14px] font-semibold text-foreground">
        <Switch checked={draft.is_active} onCheckedChange={(v) => set("is_active", v)} />
        {t.isActive}
      </label>

      <DialogFooter className="gap-2 sm:gap-2">
        <button
          type="button"
          onClick={cancel}
          disabled={save.isPending}
          className={cn(
            dialogButton,
            "border border-border bg-card text-foreground hover:bg-secondary",
          )}
        >
          {t.cancel}
        </button>
        <button
          type="submit"
          disabled={save.isPending || busy}
          className={cn(dialogButton, "bg-primary text-primary-foreground hover:bg-primary/90")}
        >
          {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          {t.save}
        </button>
      </DialogFooter>
    </form>
  );
}

function Field({
  label,
  hint,
  required,
  children,
}: {
  label: string;
  hint?: string;
  required?: boolean;
  children: ReactNode;
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-[14px] font-semibold text-foreground">
        {label}
        {required ? <span className="text-destructive"> *</span> : null}
      </span>
      {children}
      {hint ? <span className="text-[13px] text-muted-foreground">{hint}</span> : null}
    </label>
  );
}
