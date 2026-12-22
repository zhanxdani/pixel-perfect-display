/**
 * «Расскажите о себе» (docs/telegram.md): first name, last name, nickname,
 * photo; phone and «о себе» optional. Shown after the first Telegram sign-in
 * and before a booking or a new tour while the profile is incomplete
 * (/account/complete, /en/…, /ky/…); returns to `next` when saved.
 */
import { useNavigate } from "@tanstack/react-router";
import { Camera, Check, Loader2 } from "lucide-react";
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { toast } from "sonner";
import { AvatarCropDialog } from "@/components/account/AvatarCropDialog";
import { SectionTitle } from "@/components/account/EmptyState";
import { Field, FormAlert, FormCard, SubmitButton, TextInput } from "@/components/auth/AuthForm";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { useLang, useT } from "@/i18n";
import { dbErrorMessage } from "@/i18n/errors";
import { cabinetPath, isProfileComplete, useAuth } from "@/lib/auth";
import { isPhone } from "@/lib/phone";
import { nameInitials } from "@/lib/utils";

const AVATAR_BUCKET = "avatars";
const AVATAR_TYPES = ["image/jpeg", "image/png", "image/webp"];
const AVATAR_MAX_BYTES = 5 * 1024 * 1024;
const USERNAME_RE = /^[a-z0-9_]{5,32}$/;

type Errors = Partial<
  Record<"firstName" | "lastName" | "username" | "phone" | "bio" | "photo", string>
>;
type Availability = "idle" | "checking" | "free" | "taken" | "invalid";

export function ProfileCompletePage({ next }: { next?: string | undefined }) {
  const dict = useT();
  const lang = useLang();
  const t = dict.cabinet.account.profile.complete;
  const navigate = useNavigate();
  const { user, profile, refreshProfile } = useAuth();

  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [username, setUsername] = useState("");
  const [phone, setPhone] = useState("");
  const [bio, setBio] = useState("");
  const [availability, setAvailability] = useState<Availability>("idle");
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const prefilled = useRef(false);

  // Prefill once from what the profile knows (Telegram, Google, an earlier save).
  useEffect(() => {
    if (!profile || prefilled.current) return;
    prefilled.current = true;
    const [first = "", ...rest] = (profile.name ?? "").trim().split(/\s+/);
    setFirstName(profile.first_name ?? first);
    setLastName(profile.last_name ?? rest.join(" "));
    setUsername(profile.username ?? "");
    setPhone(profile.phone ?? "");
    setBio(profile.bio ?? "");
  }, [profile]);

  // The nickname: a live check, debounced.
  useEffect(() => {
    const value = username.trim().replace(/^@/, "").toLowerCase();
    if (!value) {
      setAvailability("idle");
      return;
    }
    if (!USERNAME_RE.test(value)) {
      setAvailability("invalid");
      return;
    }
    setAvailability("checking");
    const timer = setTimeout(() => {
      void supabase.rpc("username_available", { _username: value }).then(({ data, error }) => {
        setAvailability(error ? "idle" : data ? "free" : "taken");
      });
    }, 400);
    return () => clearTimeout(timer);
  }, [username]);

  if (!user) return null;

  const onPick = (e: ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    e.target.value = "";
    if (!picked) return;
    if (!AVATAR_TYPES.includes(picked.type) || picked.size > AVATAR_MAX_BYTES) {
      setErrors((x) => ({ ...x, photo: t.photoHint }));
      return;
    }
    setErrors(({ photo: _photo, ...rest }) => rest);
    setFile(picked);
  };

  const upload = async (blob: Blob) => {
    setUploading(true);
    const ext = blob.type === "image/webp" ? "webp" : "jpg";
    const path = `${user.id}/${Date.now()}.${ext}`;
    const { error: uploadError } = await supabase.storage
      .from(AVATAR_BUCKET)
      .upload(path, blob, { contentType: blob.type, cacheControl: "31536000", upsert: false });
    if (!uploadError) {
      const { data } = supabase.storage.from(AVATAR_BUCKET).getPublicUrl(path);
      const { error } = await supabase
        .from("profiles")
        .update({ avatar_url: data.publicUrl })
        .eq("id", user.id);
      if (error) await supabase.storage.from(AVATAR_BUCKET).remove([path]);
      else {
        const { data: files } = await supabase.storage
          .from(AVATAR_BUCKET)
          .list(user.id, { limit: 100 });
        const old = (files ?? []).map((f) => `${user.id}/${f.name}`).filter((p) => p !== path);
        if (old.length) await supabase.storage.from(AVATAR_BUCKET).remove(old);
        await refreshProfile();
      }
    }
    setUploading(false);
    setFile(null);
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const first = firstName.trim();
    const last = lastName.trim();
    const nick = username.trim().replace(/^@/, "").toLowerCase();
    const problems: Errors = {};
    if (!first) problems.firstName = t.required;
    else if (first.length > 60) problems.firstName = t.firstNameInvalid;
    if (!last) problems.lastName = t.required;
    else if (last.length > 60) problems.lastName = t.lastNameInvalid;
    if (!USERNAME_RE.test(nick)) problems.username = t.usernameInvalid;
    else if (availability === "taken") problems.username = t.usernameTaken;
    if (phone.trim() && !isPhone(phone.trim()))
      problems.phone = dict.cabinet.account.profile.info.phoneInvalid;
    if (bio.trim().length > 500) problems.bio = t.bioInvalid;
    if (!profile?.avatar_url) problems.photo = t.photoRequired;
    setErrors(problems);
    if (Object.keys(problems).length > 0) return;

    setSaving(true);
    const { data, error } = await supabase.rpc("save_my_profile", {
      first_name: first,
      last_name: last,
      username: nick,
      bio: bio.trim(),
      phone: phone.trim(),
    });
    setSaving(false);
    if (error) {
      const hint = (error as { hint?: string }).hint ?? "";
      if (hint === "username_taken") setErrors({ username: t.usernameTaken });
      else if (hint === "username_invalid") setErrors({ username: t.usernameInvalid });
      else setFormError(dbErrorMessage(error, lang, {}, dict.auth.errors.generic));
      return;
    }
    await refreshProfile();
    const completed = !!(data as { completed?: boolean } | null)?.completed;
    if (!completed) {
      setErrors({ photo: t.photoRequired });
      return;
    }
    toast.success(t.saved);
    void navigate({ href: next ?? cabinetPath(profile, lang), replace: true });
  };

  const displayName = `${firstName} ${lastName}`.trim() || profile?.name || "";
  const nickState =
    availability === "checking"
      ? t.usernameChecking
      : availability === "free"
        ? t.usernameFree
        : availability === "taken"
          ? t.usernameTaken
          : null;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <SectionTitle>{t.title}</SectionTitle>
        <p className="mt-2 text-[15px] text-muted-foreground">{t.subtitle}</p>
      </div>
      <FormCard>
        <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
          {formError ? <FormAlert>{formError}</FormAlert> : null}

          <div className="flex flex-col gap-2">
            <span className="text-[15px] font-semibold text-foreground">{t.photo}</span>
            <div className="flex items-center gap-4">
              <Avatar className="h-20 w-20 border border-border">
                {profile?.avatar_url ? (
                  <AvatarImage
                    src={profile.avatar_url}
                    alt={displayName}
                    className="object-cover"
                  />
                ) : null}
                <AvatarFallback className="bg-secondary text-[24px] font-semibold text-primary">
                  {nameInitials(displayName || "?")}
                </AvatarFallback>
              </Avatar>
              <div className="flex flex-col gap-1">
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => inputRef.current?.click()}
                  className="inline-flex h-11 items-center gap-2 rounded-[12px] border border-border bg-card px-4 text-[15px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary disabled:opacity-60"
                >
                  {uploading ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Camera className="h-4 w-4" />
                  )}
                  {profile?.avatar_url
                    ? dict.cabinet.account.profile.photo.change
                    : dict.cabinet.account.profile.photo.upload}
                </button>
                <span className="text-[13px] text-muted-foreground">{t.photoHint}</span>
              </div>
            </div>
            {errors.photo ? (
              <p role="alert" className="text-[14px] text-destructive">
                {errors.photo}
              </p>
            ) : null}
            <input
              ref={inputRef}
              type="file"
              accept={AVATAR_TYPES.join(",")}
              onChange={onPick}
              className="hidden"
            />
          </div>

          <div className="grid gap-5 sm:grid-cols-2">
            <Field id="complete-first" label={t.firstName} error={errors.firstName}>
              <TextInput
                id="complete-first"
                autoComplete="given-name"
                value={firstName}
                maxLength={60}
                onChange={(e) => setFirstName(e.target.value)}
                aria-invalid={!!errors.firstName}
              />
            </Field>
            <Field id="complete-last" label={t.lastName} error={errors.lastName}>
              <TextInput
                id="complete-last"
                autoComplete="family-name"
                value={lastName}
                maxLength={60}
                onChange={(e) => setLastName(e.target.value)}
                aria-invalid={!!errors.lastName}
              />
            </Field>
          </div>

          <Field
            id="complete-username"
            label={t.username}
            error={errors.username}
            hint={t.usernameHint}
          >
            <div className="relative">
              <span className="pointer-events-none absolute inset-y-0 left-4 flex items-center text-[15px] text-muted-foreground">
                @
              </span>
              <TextInput
                id="complete-username"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                value={username}
                maxLength={33}
                onChange={(e) => setUsername(e.target.value)}
                aria-invalid={!!errors.username}
                className="pl-9"
              />
              {nickState ? (
                <span
                  className={`pointer-events-none absolute inset-y-0 right-4 flex items-center gap-1 text-[13px] ${
                    availability === "free"
                      ? "text-success"
                      : availability === "taken"
                        ? "text-destructive"
                        : "text-muted-foreground"
                  }`}
                >
                  {availability === "free" ? <Check className="h-4 w-4" /> : null}
                  {nickState}
                </span>
              ) : null}
            </div>
          </Field>

          <Field id="complete-phone" label={`${t.phone} (${t.phoneOptional})`} error={errors.phone}>
            <TextInput
              id="complete-phone"
              type="tel"
              autoComplete="tel"
              inputMode="tel"
              placeholder={dict.cabinet.account.profile.info.phonePlaceholder}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              aria-invalid={!!errors.phone}
            />
          </Field>

          <Field id="complete-bio" label={`${t.bio} (${t.bioOptional})`} error={errors.bio}>
            <Textarea
              id="complete-bio"
              value={bio}
              maxLength={500}
              rows={3}
              onChange={(e) => setBio(e.target.value)}
              aria-invalid={!!errors.bio}
              className="rounded-[12px] text-[16px]"
            />
          </Field>

          <SubmitButton loading={saving}>{t.submit}</SubmitButton>
        </form>
      </FormCard>
      <AvatarCropDialog file={file} onCancel={() => setFile(null)} onConfirm={upload} />
    </div>
  );
}
