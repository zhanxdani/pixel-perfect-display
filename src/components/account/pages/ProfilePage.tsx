import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { Camera, Loader2, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { AvatarCropDialog } from "@/components/account/AvatarCropDialog";
import { accountPath } from "@/components/account/paths";
import { SectionTitle } from "@/components/account/EmptyState";
import {
  Field,
  FormAlert,
  FormCard,
  PasswordInput,
  SubmitButton,
  TextInput,
  authErrorMessage,
} from "@/components/auth/AuthForm";
import { InstagramHandleForm } from "@/components/contests/InstagramHandleForm";
import { PushSection } from "@/components/account/PushSection";
import { TelegramSection } from "@/components/account/TelegramSection";
import { WhatsAppSection } from "@/components/account/WhatsAppSection";
import { XpNotifySection } from "@/components/xp/XpNotifySection";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { isRelayEmail, useAuth } from "@/lib/auth";
import { contestErrorMessage, useMyInstagram, useSetContestNewsOptIn } from "@/lib/contests";
import { errorCode, errorText } from "@/lib/errors";
import { isPhone } from "@/lib/phone";
import { routeTo, useLang, useT } from "@/i18n";
import { dbErrorMessage } from "@/i18n/errors";

const AVATAR_BUCKET = "avatars";
const AVATAR_TYPES = ["image/jpeg", "image/png", "image/webp"];
const AVATAR_MAX_BYTES = 5 * 1024 * 1024;

type Notice = { tone: "success" | "error"; text: string } | null;

/** «Профиль» / Profile: /account/profile and /en/account/profile. */
export function ProfilePage() {
  const t = useT().cabinet.account.profile;
  return (
    <div className="flex flex-col gap-6">
      <SectionTitle>{t.title}</SectionTitle>
      <PhotoSection />
      <InfoSection />
      <TelegramSection social />
      <PushSection />
      <XpNotifySection />
      <WhatsAppSection />
      <ContestsSection />
      <PasswordSection />
      <DangerSection />
    </div>
  );
}

function SectionHeading({ children }: { children: string }) {
  return <h2 className="h3-display text-foreground">{children}</h2>;
}

/** Contests: the Instagram handle and the news opt-in; hidden until the profiles columns exist. */
function ContestsSection() {
  const dict = useT();
  const settings = useMyInstagram();
  if (!settings.data) return null;
  return (
    <FormCard className="flex flex-col gap-5">
      <SectionHeading>{dict.contests.profile.title}</SectionHeading>
      <InstagramHandleForm initial={settings.data.handle} source="profile" />
      {settings.data.newsOptIn !== null ? (
        <ContestNewsField value={settings.data.newsOptIn} />
      ) : null}
    </FormCard>
  );
}

function ContestNewsField({ value }: { value: boolean }) {
  const lang = useLang();
  const dict = useT();
  const save = useSetContestNewsOptIn();
  const [checked, setChecked] = useState(value);
  const [notice, setNotice] = useState<Notice>(null);
  useEffect(() => setChecked(value), [value]);
  const tn = dict.contests.profile;

  const toggle = (next: boolean) => {
    setChecked(next);
    setNotice(null);
    save.mutate(next, {
      onSuccess: () => setNotice({ tone: "success", text: next ? tn.newsOn : tn.newsOff }),
      onError: (e) => {
        setChecked(!next);
        setNotice({ tone: "error", text: contestErrorMessage(e, lang) });
      },
    });
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-start gap-3">
        <Checkbox
          id="contest-news"
          checked={checked}
          disabled={save.isPending}
          onCheckedChange={(v) => toggle(v === true)}
          aria-describedby="contest-news-hint"
          className="mt-0.5 h-5 w-5 rounded-[6px]"
        />
        <label
          htmlFor="contest-news"
          className="text-[15px] font-semibold leading-snug text-foreground"
        >
          {tn.news}
        </label>
      </div>
      <p id="contest-news-hint" className="pl-8 text-[14px] text-muted-foreground">
        {tn.newsHint}
      </p>
      {notice ? <FormAlert tone={notice.tone}>{notice.text}</FormAlert> : null}
    </div>
  );
}

async function removeUserAvatars(userId: string, keep?: string) {
  const { data } = await supabase.storage.from(AVATAR_BUCKET).list(userId, { limit: 100 });
  const paths = (data ?? []).map((f) => `${userId}/${f.name}`).filter((p) => p !== keep);
  if (paths.length > 0) await supabase.storage.from(AVATAR_BUCKET).remove(paths);
}

/**
 * Deletes the account for good; returns the error when it stays. The photo's
 * files go first: Storage lets only an active user remove them, and after the
 * deletion there is none. When the account stays (an open request, an admin,
 * no connection), they are put back where the profile looks for them. Every
 * file of the folder is kept, not only the one this tab shows: the photo could
 * have been changed on another device.
 */
async function deleteAccount(userId: string): Promise<unknown> {
  const bucket = supabase.storage.from(AVATAR_BUCKET);
  const { data: files, error: listError } = await bucket.list(userId, { limit: 100 });
  if (listError) return listError;
  const kept: { path: string; file: Blob }[] = [];
  for (const { name } of files) {
    const path = `${userId}/${name}`;
    const { data, error } = await bucket.download(path);
    if (error) return error;
    kept.push({ path, file: data });
  }

  const removed = kept.length > 0 ? await bucket.remove(kept.map((k) => k.path)) : null;
  const error = removed?.error ?? (await supabase.rpc("delete_own_account")).error;
  if (error) {
    for (const { path, file } of kept) {
      await bucket.upload(path, file, {
        contentType: file.type,
        cacheControl: "31536000",
        upsert: false,
      });
    }
  }
  return error;
}

/* ---------------- Photo ---------------- */

function PhotoSection() {
  const dict = useT();
  const t = dict.cabinet.account.profile;
  const { user, profile, refreshProfile } = useAuth();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [removing, setRemoving] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);

  if (!user) return null;
  const name = profile?.name || user.email || "";
  const initials =
    name
      .replace(/@.*/, "")
      .split(/[\s._-]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]!.toUpperCase())
      .join("") || "?";

  const onPick = (e: ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    e.target.value = "";
    if (!picked) return;
    setNotice(null);
    if (!AVATAR_TYPES.includes(picked.type)) {
      setNotice({ tone: "error", text: t.photo.badType });
      return;
    }
    if (picked.size > AVATAR_MAX_BYTES) {
      setNotice({ tone: "error", text: t.photo.tooBig });
      return;
    }
    setFile(picked);
  };

  const upload = async (blob: Blob) => {
    const ext = blob.type === "image/webp" ? "webp" : "jpg";
    const path = `${user.id}/${Date.now()}.${ext}`;
    const { error: uploadError } = await supabase.storage
      .from(AVATAR_BUCKET)
      .upload(path, blob, { contentType: blob.type, cacheControl: "31536000", upsert: false });
    if (uploadError) {
      setFile(null);
      setNotice({ tone: "error", text: dict.auth.errors.generic });
      return;
    }
    const { data } = supabase.storage.from(AVATAR_BUCKET).getPublicUrl(path);
    const { error: updateError } = await supabase
      .from("profiles")
      .update({ avatar_url: data.publicUrl })
      .eq("id", user.id);
    if (updateError) {
      await supabase.storage.from(AVATAR_BUCKET).remove([path]);
      setFile(null);
      setNotice({ tone: "error", text: dict.auth.errors.generic });
      return;
    }
    await removeUserAvatars(user.id, path);
    await refreshProfile();
    setFile(null);
    setNotice({ tone: "success", text: t.photo.uploaded });
  };

  const remove = async () => {
    setRemoving(true);
    setNotice(null);
    const { error } = await supabase
      .from("profiles")
      .update({ avatar_url: null })
      .eq("id", user.id);
    if (!error) await removeUserAvatars(user.id);
    await refreshProfile();
    setRemoving(false);
    setNotice(
      error
        ? { tone: "error", text: dict.auth.errors.generic }
        : { tone: "success", text: t.photo.removed },
    );
  };

  return (
    <FormCard id="photo" className="flex scroll-mt-24 flex-col gap-5">
      <SectionHeading>{t.photo.title}</SectionHeading>
      {notice ? <FormAlert tone={notice.tone}>{notice.text}</FormAlert> : null}
      <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
        <Avatar className="h-24 w-24 border border-border">
          {profile?.avatar_url ? (
            <AvatarImage src={profile.avatar_url} alt={name} className="object-cover" />
          ) : null}
          <AvatarFallback className="bg-secondary text-[28px] font-semibold text-primary">
            {initials}
          </AvatarFallback>
        </Avatar>
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="inline-flex h-11 items-center gap-2 rounded-[12px] bg-primary px-4 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
            >
              <Camera className="h-4 w-4" />
              {profile?.avatar_url ? t.photo.change : t.photo.upload}
            </button>
            {profile?.avatar_url ? (
              <button
                type="button"
                onClick={remove}
                disabled={removing}
                className="inline-flex h-11 items-center gap-2 rounded-[12px] border border-border bg-card px-4 text-[15px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary disabled:opacity-60"
              >
                {removing ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Trash2 className="h-4 w-4" />
                )}
                {t.photo.remove}
              </button>
            ) : null}
          </div>
          <p className="text-[14px] text-muted-foreground">{t.photo.hint}</p>
        </div>
        <input
          ref={inputRef}
          type="file"
          accept={AVATAR_TYPES.join(",")}
          onChange={onPick}
          className="hidden"
        />
      </div>
      <AvatarCropDialog file={file} onCancel={() => setFile(null)} onConfirm={upload} />
    </FormCard>
  );
}

/* ---------------- Name, phone, email ---------------- */

function InfoSection() {
  const dict = useT();
  const lang = useLang();
  const t = dict.cabinet.account.profile;
  const { user, profile, refreshProfile } = useAuth();
  const [name, setName] = useState(profile?.name ?? "");
  const [phone, setPhone] = useState(profile?.phone ?? "");
  const [errors, setErrors] = useState<{ name?: string; phone?: string }>({});
  const [notice, setNotice] = useState<Notice>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setName(profile?.name ?? "");
    setPhone(profile?.phone ?? "");
  }, [profile?.name, profile?.phone]);

  if (!user) return null;

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setNotice(null);
    const cleanName = name.trim();
    const cleanPhone = phone.trim();
    const next: typeof errors = {};
    if (!cleanName) next.name = dict.auth.errors.nameRequired;
    if (cleanPhone && !isPhone(cleanPhone)) next.phone = t.info.phoneInvalid;
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    setSaving(true);
    const { error } = await supabase
      .from("profiles")
      .update({ name: cleanName, phone: cleanPhone || null })
      .eq("id", user.id);
    setSaving(false);
    if (error) {
      setNotice({ tone: "error", text: dict.auth.errors.generic });
      return;
    }
    await refreshProfile();
    setNotice({ tone: "success", text: t.info.saved });
  };

  return (
    <FormCard id="info" className="scroll-mt-24">
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
        <SectionHeading>{t.info.title}</SectionHeading>
        {notice ? <FormAlert tone={notice.tone}>{notice.text}</FormAlert> : null}
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[15px] text-muted-foreground">
          {profile?.username ? (
            <span>
              {t.info.username}:{" "}
              <span className="font-semibold text-foreground">@{profile.username}</span>
            </span>
          ) : null}
          <Link
            to={accountPath(lang, "complete")}
            search={{ next: accountPath(lang, "profile") }}
            className="font-semibold text-primary hover:underline"
          >
            {t.info.editNames}
          </Link>
        </p>
        <Field id="profile-name" label={dict.auth.fields.name} error={errors.name}>
          <TextInput
            id="profile-name"
            autoComplete="name"
            value={name}
            maxLength={120}
            onChange={(e) => setName(e.target.value)}
            aria-invalid={!!errors.name}
          />
        </Field>
        <Field id="profile-phone" label={t.info.phone} error={errors.phone}>
          <TextInput
            id="profile-phone"
            type="tel"
            autoComplete="tel"
            inputMode="tel"
            placeholder={t.info.phonePlaceholder}
            value={phone}
            maxLength={24}
            onChange={(e) => setPhone(e.target.value)}
            aria-invalid={!!errors.phone}
          />
        </Field>
        <Field
          id="profile-email"
          label={dict.auth.fields.email}
          hint={isRelayEmail(user.email) ? t.info.emailRelayHint : t.info.emailHint}
        >
          <TextInput
            id="profile-email"
            type="email"
            value={user.email ?? ""}
            readOnly
            className="bg-muted text-muted-foreground"
          />
        </Field>
        <SubmitButton loading={saving} className="sm:w-auto sm:self-start">
          {t.info.save}
        </SubmitButton>
      </form>
    </FormCard>
  );
}

/* ---------------- Password ---------------- */

function PasswordSection() {
  const dict = useT();
  const t = dict.cabinet.account.profile;
  const { user } = useAuth();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [repeat, setRepeat] = useState("");
  const [errors, setErrors] = useState<{ current?: string; next?: string; repeat?: string }>({});
  const [notice, setNotice] = useState<Notice>(null);
  const [saving, setSaving] = useState(false);

  if (!user?.email) return null;
  const email = user.email;

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setNotice(null);
    const errs: typeof errors = {};
    if (!current) errs.current = dict.auth.errors.passwordRequired;
    if (next.length < 8) errs.next = dict.auth.errors.passwordShort;
    else if (next === current) errs.next = t.password.sameAsOld;
    if (repeat !== next) errs.repeat = t.password.mismatch;
    setErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSaving(true);
    // Confirm the current password before changing it.
    const { error: signInError } = await supabase.auth.signInWithPassword({
      email,
      password: current,
    });
    if (signInError) {
      setSaving(false);
      if (signInError.code === "invalid_credentials") {
        setErrors({ current: t.password.wrongCurrent });
      } else {
        setNotice({ tone: "error", text: authErrorMessage(signInError) });
      }
      return;
    }
    const { error } = await supabase.auth.updateUser({ password: next });
    setSaving(false);
    if (error) {
      setNotice({ tone: "error", text: authErrorMessage(error) });
      return;
    }
    setCurrent("");
    setNext("");
    setRepeat("");
    setNotice({ tone: "success", text: t.password.changed });
  };

  return (
    <FormCard id="password" className="scroll-mt-24">
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
        <SectionHeading>{t.password.title}</SectionHeading>
        {notice ? <FormAlert tone={notice.tone}>{notice.text}</FormAlert> : null}
        {/* Lets password managers attach the credentials to the right account. */}
        <input type="text" autoComplete="username" value={email} readOnly hidden />
        <Field id="pw-current" label={t.password.current} error={errors.current}>
          <PasswordInput
            id="pw-current"
            autoComplete="current-password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
            aria-invalid={!!errors.current}
          />
        </Field>
        <Field
          id="pw-next"
          label={t.password.next}
          error={errors.next}
          hint={dict.auth.fields.passwordHint}
        >
          <PasswordInput
            id="pw-next"
            autoComplete="new-password"
            value={next}
            onChange={(e) => setNext(e.target.value)}
            aria-invalid={!!errors.next}
          />
        </Field>
        <Field id="pw-repeat" label={t.password.repeat} error={errors.repeat}>
          <PasswordInput
            id="pw-repeat"
            autoComplete="new-password"
            value={repeat}
            onChange={(e) => setRepeat(e.target.value)}
            aria-invalid={!!errors.repeat}
          />
        </Field>
        <SubmitButton loading={saving} className="sm:w-auto sm:self-start">
          {t.password.submit}
        </SubmitButton>
      </form>
    </FormCard>
  );
}

/* ---------------- Delete account ---------------- */

/**
 * /account/profile#<id> for the last card of the page: the sections above
 * load their data and grow after the router has scrolled, so the card is
 * kept in view while the page settles (2 s, or until the person scrolls).
 */
function useFollowAnchor(id: string) {
  const hash = useRouterState({ select: (s) => s.location.hash });
  useEffect(() => {
    if (hash.replace(/^#/, "") !== id) return;
    const show = () => document.getElementById(id)?.scrollIntoView({ block: "center" });
    const resized = new ResizeObserver(show);
    resized.observe(document.body);
    const stop = () => resized.disconnect();
    const timer = window.setTimeout(stop, 2000);
    window.addEventListener("wheel", stop, { once: true, passive: true });
    window.addEventListener("touchstart", stop, { once: true, passive: true });
    show();
    return () => {
      stop();
      window.clearTimeout(timer);
      window.removeEventListener("wheel", stop);
      window.removeEventListener("touchstart", stop);
    };
  }, [hash, id]);
}

function DangerSection() {
  const lang = useLang();
  const dict = useT();
  const t = dict.cabinet.account.profile;
  const { user } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [word, setWord] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useFollowAnchor("delete-account");

  if (!user) return null;
  const confirmed = word.trim().toLowerCase() === t.danger.confirmWord;

  const onDelete = async () => {
    if (!confirmed) return;
    setDeleting(true);
    setError(null);
    const failure = await deleteAccount(user.id);
    if (failure) {
      setDeleting(false);
      // Open requests of any kind, an admin: the reason, not a generic text. In
      // Russian a reason without a text here is said by the database itself.
      setError(
        dbErrorMessage(
          failure,
          lang,
          {
            organizer_open_bookings: t.danger.openBookings,
            admin: t.danger.adminBlocked,
            host_open_home_requests: t.danger.homeHostRequests,
            home_open_requests: t.danger.homeGuestRequests,
          },
          lang === "ru" && errorCode(failure) ? errorText(failure) : dict.auth.errors.generic,
        ),
      );
      return;
    }
    // Leave the guarded page first so the guard doesn't bounce to /login,
    // then drop the local session (the user no longer exists on the server).
    await navigate({ to: routeTo(lang, "/"), replace: true });
    await supabase.auth.signOut({ scope: "local" });
  };

  return (
    // #delete-account: the public «Удаление аккаунта» page links straight here.
    <FormCard
      id="delete-account"
      className="flex scroll-mt-24 flex-col gap-4 border-destructive/30"
    >
      <SectionHeading>{t.danger.title}</SectionHeading>
      <p className="text-[15px] text-muted-foreground">{t.danger.text}</p>
      <button
        type="button"
        onClick={() => {
          setWord("");
          setError(null);
          setOpen(true);
        }}
        className="inline-flex h-11 items-center justify-center gap-2 self-start rounded-[12px] border border-destructive/40 bg-card px-4 text-[15px] font-semibold text-destructive transition-colors duration-150 hover:bg-destructive/5"
      >
        <Trash2 className="h-4 w-4" />
        {t.danger.button}
      </button>

      <Dialog open={open} onOpenChange={(v) => !deleting && setOpen(v)}>
        <DialogContent className="max-w-[440px] rounded-[16px]">
          <DialogHeader>
            <DialogTitle className="text-[20px]">{t.danger.confirmTitle}</DialogTitle>
            <DialogDescription className="text-[15px]">{t.danger.confirmText}</DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void onDelete();
            }}
            className="flex flex-col gap-5"
          >
            {error ? <FormAlert>{error}</FormAlert> : null}
            <Field id="delete-confirm" label={t.danger.confirmLabel}>
              <TextInput
                id="delete-confirm"
                autoComplete="off"
                placeholder={t.danger.confirmWord}
                value={word}
                onChange={(e) => setWord(e.target.value)}
              />
            </Field>
            <DialogFooter className="gap-2 sm:gap-2">
              <button
                type="button"
                onClick={() => setOpen(false)}
                disabled={deleting}
                className="inline-flex h-11 items-center justify-center rounded-[12px] border border-border bg-card px-5 text-[15px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary disabled:opacity-60"
              >
                {t.danger.cancel}
              </button>
              <button
                type="submit"
                disabled={!confirmed || deleting}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-[12px] bg-destructive px-5 text-[15px] font-semibold text-destructive-foreground transition-colors duration-150 hover:bg-destructive/90 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                {t.danger.confirm}
              </button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </FormCard>
  );
}
