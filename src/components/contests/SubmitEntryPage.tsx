import { Link } from "@tanstack/react-router";
import { ArrowLeft, Check, ChevronsUpDown, CircleCheck, ImagePlus, Loader2, X } from "lucide-react";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
} from "react";
import { Field, FormAlert, SubmitButton, TextInput } from "@/components/auth/AuthForm";
import { useTabBarHidden } from "@/components/app-shell/useTabBarHidden";
import { AuthLinks, Panel } from "@/components/contests/ContestBits";
import { RulesDialog } from "@/components/contests/ContestPageView";
import { InstagramHandleForm } from "@/components/contests/InstagramHandleForm";
import { ErrorBlock, LoadingBlock } from "@/components/LoadingBlock";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Progress } from "@/components/ui/progress";
import { useLang, useT } from "@/i18n";
import { trackContestSubmitStart, trackContestSubmitSuccess } from "@/lib/analytics";
import { useAuth } from "@/lib/auth";
import {
  CONTEST_PHOTO_MAX_BYTES,
  CONTEST_PHOTO_TYPES,
  contestErrorMessage,
  contestPhotoPath,
  isInstagramPostUrl,
  readImageSize,
  removeContestPhoto,
  removeContestPhotoOnExit,
  submitReasonText,
  uploadContestPhoto,
  useContestLocations,
  useContestPage,
  useSubmitEntry,
} from "@/lib/contests";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import type { ContestDetails } from "@/types/contests";

const TITLE_MAX = 80;
const STORY_MAX = 500;
const textareaClass =
  "w-full resize-y rounded-[12px] border border-input bg-card px-4 py-3 text-[16px] text-foreground transition-colors duration-150 placeholder:text-muted-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20";

type Upload = {
  path: string;
  width: number;
  height: number;
  preview: string;
  /** false while the file is still uploading. */
  done: boolean;
  progress: number;
};

/** /contests/:slug/submit: one page with the photo, its details and the consents. */
export function SubmitEntryPage({ slug }: { slug: string }) {
  // A full-screen form: no tab bar under it (docs/app-shell.md).
  useTabBarHidden();
  const lang = useLang();
  const t = useT().contests;
  const { user, loading } = useAuth();
  const page = useContestPage(slug, lang);
  const [result, setResult] = useState<"pending" | "approved" | null>(null);

  const back = (
    <Link
      to={lang === "en" ? "/en/contests/$slug" : "/contests/$slug"}
      params={{ slug }}
      className="inline-flex min-h-10 items-center gap-1.5 text-[15px] font-semibold text-muted-foreground hover:text-foreground"
    >
      <ArrowLeft className="h-4 w-4" />
      {page.data?.contest.title ?? t.submit.back}
    </Link>
  );

  if (loading || page.isPending) return <LoadingBlock className="container-page section-y" />;
  if (page.isError) {
    return (
      <div className="container-page section-y">
        <ErrorBlock onRetry={() => void page.refetch()} />
      </div>
    );
  }
  if (!page.data) {
    return (
      <div className="container-page section-y">
        <h1 className="h2-display text-foreground">{t.notFound.title}</h1>
        <p className="mt-4 text-[17px] text-muted-foreground">{t.notFound.text}</p>
      </div>
    );
  }

  const { contest: c, me } = page.data;

  if (result) {
    return (
      <div className="container-page max-w-2xl section-y">
        <Panel className="flex flex-col items-start gap-4 p-8">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-success/12 text-success">
            <CircleCheck className="h-6 w-6" />
          </span>
          <h1 className="h2-display text-foreground">
            {result === "pending" ? t.submit.successPending : t.submit.successApproved}
          </h1>
          <p className="text-[16px] text-muted-foreground">
            {result === "pending" ? t.submit.successPendingText : t.submit.successApprovedText}
          </p>
          <Link
            to={lang === "en" ? "/en/contests/$slug" : "/contests/$slug"}
            params={{ slug }}
            hash="contest-gallery"
            className="inline-flex h-12 items-center rounded-[12px] bg-primary px-6 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
          >
            {t.submit.toGallery}
          </Link>
        </Panel>
      </div>
    );
  }

  let body;
  if (!user) {
    body = (
      <Panel className="flex flex-col gap-4">
        <p className="text-[16px] font-semibold text-foreground">{t.submit.login}</p>
        <AuthLinks />
      </Panel>
    );
  } else if (me.submit_reason === "contest_instagram_required") {
    body = (
      <Panel className="flex flex-col gap-3">
        <p className="text-[16px] text-foreground">{t.action.instagramRequired}</p>
        <InstagramHandleForm initial={me.instagram_handle} source="contest" required />
      </Panel>
    );
  } else if (!me.can_submit) {
    body = (
      <Panel className="flex flex-col gap-2">
        <p className="text-[16px] font-semibold text-foreground">{t.submit.cannot}</p>
        {me.submit_reason ? (
          <p className="text-[15px] text-muted-foreground">
            {submitReasonText(me.submit_reason, lang)}
          </p>
        ) : null}
      </Panel>
    );
  } else {
    body = (
      <EntryForm
        contest={c}
        userId={user.id}
        onDone={(status) => {
          setResult(status);
          window.scrollTo({ top: 0 });
        }}
      />
    );
  }

  return (
    <div className="container-page max-w-3xl py-6 md:py-10">
      {back}
      <h1 className="h2-display mt-3 text-foreground">{t.submit.title}</h1>
      <p className="mt-2 text-[16px] text-muted-foreground">{c.title}</p>
      <div className="mt-6">{body}</div>
    </div>
  );
}

function EntryForm({
  contest: c,
  userId,
  onDone,
}: {
  contest: ContestDetails;
  userId: string;
  onDone: (status: "pending" | "approved") => void;
}) {
  const lang = useLang();
  const t = useT().contests.submit;
  const submit = useSubmitEntry();
  const [upload, setUpload] = useState<Upload | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [title, setTitle] = useState("");
  const [story, setStory] = useState("");
  const [locationId, setLocationId] = useState<string | null>(null);
  const [post, setPost] = useState("");
  const [rules, setRules] = useState(false);
  const [license, setLicense] = useState(false);
  const [adult, setAdult] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [errors, setErrors] = useState<{ title?: string; post?: string; consent?: string }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  // The upload not sent yet: removed when the page goes away without submitting.
  const pending = useRef<{ path: string; token: string } | null>(null);
  // The photo on screen: an upload that finishes after it changed is removed.
  const current = useRef<string | null>(null);
  const submitted = useRef(false);
  const started = useRef(false);

  useEffect(() => {
    const onHide = () => {
      if (pending.current && !submitted.current) {
        removeContestPhotoOnExit(pending.current.path, pending.current.token);
        pending.current = null;
      }
    };
    window.addEventListener("pagehide", onHide);
    return () => {
      window.removeEventListener("pagehide", onHide);
      current.current = null;
      if (pending.current && !submitted.current) void removeContestPhoto(pending.current.path);
    };
  }, []);

  const preview = upload?.preview;
  useEffect(() => () => (preview ? URL.revokeObjectURL(preview) : undefined), [preview]);

  const choose = async (file: File | undefined) => {
    if (!file) return;
    setPhotoError(null);
    if (!(CONTEST_PHOTO_TYPES as readonly string[]).includes(file.type))
      return setPhotoError(t.badType);
    if (file.size > CONTEST_PHOTO_MAX_BYTES) return setPhotoError(t.tooBig);
    let size: { width: number; height: number };
    try {
      size = await readImageSize(file);
    } catch {
      return setPhotoError(t.badType);
    }
    if (size.width < c.min_photo_width) {
      return setPhotoError(
        t.tooSmall
          .replace("{width}", String(size.width))
          .replace("{min}", String(c.min_photo_width)),
      );
    }
    if (!started.current) {
      started.current = true;
      trackContestSubmitStart(c.id);
    }
    // A new photo replaces the previous upload.
    if (pending.current) void removeContestPhoto(pending.current.path);
    pending.current = null;
    const path = contestPhotoPath(c.id, userId, file.type);
    current.current = path;
    const next: Upload = {
      path,
      ...size,
      preview: URL.createObjectURL(file),
      done: false,
      progress: 0,
    };
    setUpload(next);
    try {
      const { data } = await supabase.auth.getSession();
      await uploadContestPhoto(file, path, (progress) =>
        setUpload((u) => (u && u.path === path ? { ...u, progress } : u)),
      );
      if (current.current !== path) {
        void removeContestPhoto(path);
        return;
      }
      pending.current = { path, token: data.session?.access_token ?? "" };
      setUpload((u) => (u && u.path === path ? { ...u, done: true, progress: 100 } : u));
    } catch {
      if (current.current !== path) return;
      setUpload(null);
      setPhotoError(t.uploadFailed);
    }
  };

  const removePhoto = () => {
    if (pending.current) void removeContestPhoto(pending.current.path);
    pending.current = null;
    current.current = null;
    setUpload(null);
  };

  const postValid = !post.trim() || isInstagramPostUrl(post);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const next: typeof errors = {};
    if (!title.trim()) next.title = t.titleRequired;
    if ((c.require_instagram_post && !post.trim()) || !postValid) next.post = t.postInvalid;
    if (!rules || !license || (c.require_adult && !adult)) next.consent = t.consentRequired;
    setErrors(next);
    if (!upload?.done) return setPhotoError(t.photoRequired);
    if (Object.keys(next).length > 0) return;
    submit.mutate(
      {
        contestId: c.id,
        path: upload.path,
        width: upload.width,
        height: upload.height,
        title: title.trim(),
        story: story.trim(),
        locationId,
        postUrl: post.trim(),
        acceptRules: rules,
        acceptLicense: license,
        confirmAdult: c.require_adult ? adult : false,
      },
      {
        onSuccess: () => {
          submitted.current = true;
          pending.current = null;
          const status = c.premoderate_entries ? "pending" : "approved";
          trackContestSubmitSuccess(c.id, status);
          onDone(status);
        },
        onError: (err) => setFormError(contestErrorMessage(err, lang)),
      },
    );
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    void choose(e.dataTransfer.files[0]);
  };

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6">
      <Panel className="flex flex-col gap-3">
        <h2 className="h3-display text-foreground">{t.photo}</h2>
        <input
          ref={fileRef}
          type="file"
          accept={CONTEST_PHOTO_TYPES.join(",")}
          className="sr-only"
          id="contest-photo"
          aria-describedby="contest-photo-hint"
          onChange={(e: ChangeEvent<HTMLInputElement>) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            void choose(f);
          }}
        />
        {upload ? (
          <div className="flex flex-col gap-3">
            <div className="relative overflow-hidden rounded-[12px] bg-neutral-950">
              <img
                src={upload.preview}
                alt=""
                className="mx-auto max-h-[420px] w-auto object-contain"
              />
              <button
                type="button"
                onClick={removePhoto}
                aria-label={t.remove}
                className="absolute right-3 top-3 flex h-10 w-10 items-center justify-center rounded-full bg-card/90 text-foreground shadow-md hover:bg-card"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {upload.done ? (
              <p className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-success">
                <Check className="h-4 w-4" />
                {t.uploaded} · {upload.width}×{upload.height}
              </p>
            ) : (
              <div className="flex flex-col gap-1.5" role="status">
                <p className="inline-flex items-center gap-2 text-[14px] text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {t.uploading.replace("{percent}", String(upload.progress))}
                </p>
                <Progress value={upload.progress} className="h-2" />
              </div>
            )}
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="inline-flex h-10 w-fit items-center gap-2 rounded-[12px] border border-border bg-card px-4 text-[15px] font-semibold text-primary hover:bg-secondary"
            >
              <ImagePlus className="h-4 w-4" />
              {t.replace}
            </button>
          </div>
        ) : (
          <label
            htmlFor="contest-photo"
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            className={cn(
              "flex min-h-[220px] cursor-pointer flex-col items-center justify-center gap-3 rounded-[12px] border-2 border-dashed p-6 text-center transition-colors duration-150",
              dragging
                ? "border-primary bg-secondary"
                : "border-border bg-card hover:bg-secondary/50",
            )}
          >
            <span className="flex h-12 w-12 items-center justify-center rounded-[12px] bg-secondary text-primary">
              <ImagePlus className="h-6 w-6" />
            </span>
            <span className="text-[16px] font-semibold text-foreground">{t.drop}</span>
            <span className="inline-flex h-11 items-center rounded-[12px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground">
              {t.choose}
            </span>
          </label>
        )}
        <p id="contest-photo-hint" className="text-[14px] text-muted-foreground">
          {t.photoHint.replace("{width}", String(c.min_photo_width))}
        </p>
        {photoError ? <FormAlert>{photoError}</FormAlert> : null}
      </Panel>

      <Panel className="flex flex-col gap-5">
        <h2 className="h3-display text-foreground">{t.details}</h2>
        <Field id="entry-title" label={t.titleLabel} error={errors.title}>
          <TextInput
            id="entry-title"
            value={title}
            maxLength={TITLE_MAX}
            placeholder={t.titlePlaceholder}
            onChange={(e) => setTitle(e.target.value)}
            aria-invalid={!!errors.title}
          />
          <span className="self-end text-[13px] text-muted-foreground">
            {title.length}/{TITLE_MAX}
          </span>
        </Field>
        <Field id="entry-story" label={t.story} hint={t.storyHint}>
          <textarea
            id="entry-story"
            rows={4}
            maxLength={STORY_MAX}
            value={story}
            onChange={(e) => setStory(e.target.value)}
            className={textareaClass}
          />
          <span className="self-end text-[13px] text-muted-foreground">
            {story.length}/{STORY_MAX}
          </span>
        </Field>
        <LocationPicker value={locationId} onChange={setLocationId} />
        <Field
          id="entry-post"
          label={t.post}
          error={errors.post ?? (!postValid ? t.postInvalid : undefined)}
          hint={c.require_instagram_post ? t.postHintRequired : t.postHintOptional}
        >
          <TextInput
            id="entry-post"
            type="url"
            inputMode="url"
            value={post}
            placeholder="https://www.instagram.com/p/…"
            onChange={(e) => setPost(e.target.value)}
            aria-invalid={!!errors.post || !postValid}
          />
        </Field>
      </Panel>

      <Panel className="flex flex-col gap-4">
        <h2 className="h3-display text-foreground">{t.consents}</h2>
        <Consent id="consent-rules" checked={rules} onChange={setRules}>
          {t.acceptRules}{" "}
          <button
            type="button"
            onClick={() => setShowRules(true)}
            className="font-semibold text-primary underline-offset-2 hover:underline"
          >
            {t.rulesLink}
          </button>
        </Consent>
        <Consent id="consent-license" checked={license} onChange={setLicense}>
          {t.license}
        </Consent>
        {c.require_adult ? (
          <Consent id="consent-adult" checked={adult} onChange={setAdult}>
            {t.adult}
          </Consent>
        ) : null}
        {errors.consent ? <FormAlert>{errors.consent}</FormAlert> : null}
      </Panel>

      {formError ? <FormAlert>{formError}</FormAlert> : null}
      <SubmitButton
        loading={submit.isPending}
        disabled={submit.isPending || (!!upload && !upload.done)}
        className="sm:w-auto sm:self-start sm:px-8"
      >
        {t.send}
      </SubmitButton>
      <RulesDialog rules={c.rules} open={showRules} onClose={() => setShowRules(false)} />
    </form>
  );
}

function Consent({
  id,
  checked,
  onChange,
  children,
}: {
  id: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-start gap-3">
      <Checkbox
        id={id}
        checked={checked}
        onCheckedChange={(v) => onChange(v === true)}
        className="mt-0.5 h-5 w-5 rounded-[6px]"
      />
      <label htmlFor={id} className="text-[15px] leading-snug text-foreground">
        {children}
      </label>
    </div>
  );
}

function LocationPicker({
  value,
  onChange,
}: {
  value: string | null;
  onChange: (id: string | null) => void;
}) {
  const lang = useLang();
  const t = useT().contests.submit;
  const locations = useContestLocations();
  const [open, setOpen] = useState(false);
  const items = useMemo(
    () =>
      (locations.data ?? [])
        .map((l) => ({ id: l.id, name: lang === "en" ? l.name_en || l.name_ru : l.name_ru }))
        .sort((a, b) => a.name.localeCompare(b.name, lang)),
    [locations.data, lang],
  );
  const selected = items.find((l) => l.id === value);
  return (
    <div className="flex flex-col gap-2">
      <span id="entry-location-label" className="text-[15px] font-semibold text-foreground">
        {t.location}
      </span>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          role="combobox"
          aria-expanded={open}
          aria-labelledby="entry-location-label"
          className="flex h-12 w-full items-center justify-between rounded-[12px] border border-input bg-card px-4 text-left text-[16px] text-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20"
        >
          <span className={cn(!selected && "text-muted-foreground")}>
            {selected?.name ?? t.locationPlaceholder}
          </span>
          <ChevronsUpDown className="h-4 w-4 text-muted-foreground" />
        </PopoverTrigger>
        <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
          <Command>
            <CommandInput placeholder={t.locationSearch} />
            <CommandList>
              <CommandEmpty>{t.locationEmpty}</CommandEmpty>
              <CommandGroup>
                <CommandItem
                  value={`— ${t.locationNone}`}
                  onSelect={() => {
                    onChange(null);
                    setOpen(false);
                  }}
                >
                  {t.locationNone}
                </CommandItem>
                {items.map((l) => (
                  <CommandItem
                    key={l.id}
                    value={l.name}
                    onSelect={() => {
                      onChange(l.id);
                      setOpen(false);
                    }}
                  >
                    <Check
                      className={cn("h-4 w-4", value === l.id ? "opacity-100" : "opacity-0")}
                    />
                    {l.name}
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  );
}
