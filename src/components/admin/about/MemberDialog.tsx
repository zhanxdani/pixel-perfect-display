import { Loader2 } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { dialogButton } from "@/components/admin/AdminUi";
import {
  Field,
  FileSlot,
  fillText,
  input,
  LangFields,
  Toggle,
} from "@/components/admin/about/AboutAdminUi";
import { FormAlert } from "@/components/auth/AuthForm";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import ru from "@/i18n/ru";
import staffTexts from "@/i18n/staffTexts";
import {
  ABOUT_PHOTO_LIMITS,
  EMPTY_MEMBER,
  memberPayload,
  normalizeLinkedin,
  removeAboutFiles,
  uploadAboutPortrait,
  useSaveAboutMember,
  type AboutMemberPayload,
  type AboutMemberRow,
  type MemberGroup,
} from "@/lib/about";
import { MediaFileError } from "@/lib/livingHome";
import { normalizeInstagram, normalizeTelegram, normalizeWebsite } from "@/lib/partners";
import { cn } from "@/lib/utils";

const t = staffTexts.admin.about.team;
const f = t.form;

/** Adding or editing a team member; fresh uploads left unsaved are removed. */
export function MemberDialog({
  value,
  onClose,
}: {
  value: AboutMemberRow | "new" | null;
  onClose: () => void;
}) {
  const [last, setLast] = useState(value);
  useEffect(() => {
    if (value) setLast(value);
  }, [value]);
  const shown = value ?? last;
  const close = useRef<() => void>(onClose);
  return (
    <Dialog open={!!value} onOpenChange={(v) => !v && close.current()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] max-w-[720px] overflow-y-auto rounded-[16px]">
        {shown ? (
          <MemberForm
            key={shown === "new" ? "new" : shown.id}
            member={shown === "new" ? null : shown}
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

function MemberForm({
  member,
  onClose,
  registerClose,
}: {
  member: AboutMemberRow | null;
  onClose: () => void;
  registerClose: (fn: () => void) => void;
}) {
  const save = useSaveAboutMember();
  const [form, setForm] = useState<AboutMemberPayload>(
    member ? memberPayload(member) : EMPTY_MEMBER,
  );
  const [errors, setErrors] = useState<Partial<Record<"name" | "photo", string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const uploaded = useRef<string[]>([]);
  const set = <K extends keyof AboutMemberPayload>(key: K, v: AboutMemberPayload[K]) =>
    setForm((s) => ({ ...s, [key]: v }));

  const cancel = () => {
    if (save.isPending || uploading) return;
    void removeAboutFiles(uploaded.current);
    onClose();
  };
  useEffect(() => {
    registerClose(cancel);
  });

  const pick = async (file: File) => {
    setErrors(({ photo: _photo, ...rest }) => rest);
    setUploading(true);
    try {
      const url = await uploadAboutPortrait(file);
      void removeAboutFiles(uploaded.current.filter((u) => u === form.photo_url));
      uploaded.current = [...uploaded.current.filter((u) => u !== form.photo_url), url];
      set("photo_url", url);
    } catch (e) {
      setErrors((s) => ({
        ...s,
        photo: e instanceof MediaFileError ? e.message : staffTexts.admin.home.uploadFailed,
      }));
    } finally {
      setUploading(false);
    }
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const payload: AboutMemberPayload = {
      ...form,
      name_ru: (form.name_ru ?? "").trim(),
      linkedin_url: normalizeLinkedin(form.linkedin_url ?? "") || null,
      telegram_url: normalizeTelegram(form.telegram_url ?? "") || null,
      instagram_url: normalizeInstagram(form.instagram_url ?? "") || null,
      website_url: normalizeWebsite(form.website_url ?? "") || null,
    };
    setForm(payload);
    const next: typeof errors = {};
    if (!payload.name_ru || payload.name_ru.length > 80) next.name = f.nameRequired;
    if (payload.member_group === "team" && !payload.photo_url) next.photo = f.photoRequired;
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    save.mutate(
      { id: member?.id ?? null, payload, previousPhoto: member?.photo_url ?? null },
      {
        onSuccess: () => {
          void removeAboutFiles(uploaded.current.filter((u) => u !== payload.photo_url));
          uploaded.current = [];
          toast.success(member ? t.saved : t.created);
          onClose();
        },
        onError: (err) => setFormError(errorMessage(err)),
      },
    );
  };

  const busy = save.isPending || uploading;

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle className="text-[20px]">
          {member ? fillText(f.editTitle, { name: member.name_ru }) : f.createTitle}
        </DialogTitle>
        <DialogDescription className="text-[14px]">{staffTexts.admin.about.hint}</DialogDescription>
      </DialogHeader>
      {formError ? <FormAlert>{formError}</FormAlert> : null}

      <div className="grid gap-4 sm:grid-cols-[200px_minmax(0,1fr)]">
        <Field id="member-group" label={f.group}>
          <select
            id="member-group"
            value={form.member_group}
            onChange={(e) => set("member_group", e.target.value as MemberGroup)}
            className={input}
          >
            <option value="team">{t.groups.team}</option>
            <option value="advisor">{t.groups.advisor}</option>
          </select>
        </Field>
        <FileSlot
          label={`${f.photo}${form.member_group === "team" ? " *" : ""}`}
          hint={f.photoHint}
          url={form.photo_url}
          busy={uploading}
          error={errors.photo}
          accept={ABOUT_PHOTO_LIMITS.types.join(",")}
          testId="member-photo-input"
          preview="square"
          onPick={(file) => void pick(file)}
          onRemove={form.member_group === "advisor" ? () => set("photo_url", null) : undefined}
        />
      </div>

      <LangFields
        id="member-name"
        label={`${f.name} *`}
        field="name"
        value={form}
        onChange={(key, v) => {
          set(key, v);
          setErrors(({ name: _name, ...rest }) => rest);
        }}
        maxLength={80}
      />
      {errors.name ? (
        <p role="alert" className="-mt-2 text-[13px] text-destructive">
          {errors.name}
        </p>
      ) : null}
      <LangFields
        id="member-role"
        label={f.role}
        field="role"
        value={form}
        onChange={set}
        maxLength={80}
      />
      <LangFields
        id="member-bio"
        label={f.bio}
        field="bio"
        value={form}
        onChange={set}
        rows={2}
        maxLength={300}
      />
      <LangFields
        id="member-fun"
        label={f.funFact}
        field="fun_fact"
        value={form}
        onChange={set}
        maxLength={140}
      />

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="member-linkedin" label={f.linkedin}>
          <input
            id="member-linkedin"
            value={form.linkedin_url ?? ""}
            placeholder={f.linkedinPlaceholder}
            onChange={(e) => set("linkedin_url", e.target.value)}
            onBlur={(e) => set("linkedin_url", normalizeLinkedin(e.target.value))}
            className={input}
          />
        </Field>
        <Field id="member-telegram" label={f.telegram}>
          <input
            id="member-telegram"
            value={form.telegram_url ?? ""}
            placeholder={f.telegramPlaceholder}
            onChange={(e) => set("telegram_url", e.target.value)}
            onBlur={(e) => set("telegram_url", normalizeTelegram(e.target.value))}
            className={input}
          />
        </Field>
        <Field id="member-instagram" label={f.instagram}>
          <input
            id="member-instagram"
            value={form.instagram_url ?? ""}
            placeholder={f.instagramPlaceholder}
            onChange={(e) => set("instagram_url", e.target.value)}
            onBlur={(e) => set("instagram_url", normalizeInstagram(e.target.value))}
            className={input}
          />
        </Field>
        <Field id="member-website" label={f.website}>
          <input
            id="member-website"
            inputMode="url"
            value={form.website_url ?? ""}
            placeholder={f.websitePlaceholder}
            onChange={(e) => set("website_url", e.target.value)}
            onBlur={(e) => set("website_url", normalizeWebsite(e.target.value))}
            className={input}
          />
        </Field>
      </div>

      <Toggle label={f.active} checked={form.is_active} onChange={(v) => set("is_active", v)} />

      <DialogFooter className="gap-2 sm:gap-2">
        <button
          type="button"
          onClick={cancel}
          disabled={busy}
          className={cn(
            dialogButton,
            "border border-border bg-card text-foreground hover:bg-secondary",
          )}
        >
          {f.cancel}
        </button>
        <button
          type="submit"
          disabled={busy}
          className={cn(dialogButton, "bg-primary text-primary-foreground hover:bg-primary/90")}
        >
          {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          {member ? f.save : f.create}
        </button>
      </DialogFooter>
    </form>
  );
}

import { errorText } from "@/lib/errors";
const errorMessage = (e: unknown) => errorText(e) || ru.auth.errors.generic;
