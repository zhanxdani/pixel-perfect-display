import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import {
  BadgeCheck,
  CircleCheck,
  FileText,
  Globe2,
  Handshake,
  Loader2,
  Megaphone,
  Paperclip,
  Users,
  X,
} from "lucide-react";
import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
  type ReactNode,
} from "react";
import { Field, FormAlert, SubmitButton, TextInput } from "@/components/auth/AuthForm";
import { AuthLinks, Panel } from "@/components/contests/ContestBits";
import {
  BECOME_PARTNER_BG,
  BecomePartnerRam,
  LogoPlaceholder,
} from "@/components/partners/BecomePartnerCard";
import { Checkbox } from "@/components/ui/checkbox";
import { routeTo, useLang, useT, type SiteLang } from "@/i18n";
import { isServiceEmail, useAuth } from "@/lib/auth";
import {
  fileSizeText,
  PARTNER_FILE_ACCEPT,
  PARTNER_FILES_MAX,
  PARTNER_MESSAGE_MAX,
  PARTNER_MESSAGE_MIN,
  PARTNER_REQUEST_KINDS,
  partnerFilePath,
  partnerFileProblem,
  partnerRequestError,
  readPartnerDraft,
  removePartnerFiles,
  removePartnerFilesOnExit,
  savePartnerDraft,
  uploadPartnerFile,
  useMyPartnerRequests,
  useSubmitPartnerRequest,
  type MyPartnerRequest,
  type PartnerRequestDraft,
  type PartnerRequestKind,
} from "@/lib/partnerRequests";
import { cn } from "@/lib/utils";

/*
 * /partnership, /en/partnership, /ky/partnership (docs/partners.md, «Стать
 * партнёром»): the «Станьте партнёром» card of the partners row leads here.
 * The hero from the owner's mockup, what partners get, how it works, and the
 * request form: the kind of partnership, contacts, a message, up to five
 * files. A guest fills it in and signs in to send it — what they wrote waits
 * in the session; files are attached once signed in (they go to the person's
 * folder in Storage). A signed-in person sees their requests and statuses.
 */

const FORM_ID = "partnership-form";
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const PHONE = /^\+?[0-9 ()-]+$/;
const WEBSITE = /^(https?:\/\/)?[\p{L}\p{N}-]+(\.[\p{L}\p{N}-]+)+(:\d{1,5})?([/?#]\S*)?$/iu;

const textareaClass =
  "w-full resize-y rounded-[12px] border border-input bg-card px-4 py-3 text-[16px] text-foreground transition-colors duration-150 placeholder:text-muted-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 aria-[invalid=true]:border-destructive";

const LOCALES: Record<SiteLang, string> = { ru: "ru-RU", en: "en-GB", ky: "ky-KG" };
const fill = (s: string, values: Record<string, string | number>) =>
  s.replace(/\{(\w+)\}/g, (_, k: string) => String(values[k] ?? ""));

const EMPTY: PartnerRequestDraft = {
  kind: "placement",
  company: "",
  contact_name: "",
  email: "",
  phone: "",
  website: "",
  message: "",
};

type Errors = { [K in keyof PartnerRequestDraft | "consent"]?: string | undefined };

type FileItem = {
  id: string;
  name: string;
  size: number;
  /** Where it is in Storage; null until the upload is under way. */
  path: string;
  progress: number;
  state: "uploading" | "done" | "failed";
};

export function PartnershipPage() {
  const t = useT().partners.become;
  const { user } = useAuth();
  const [sentTo, setSentTo] = useState<string | null>(null);

  return (
    <>
      <Hero />

      <section className="container-page pt-12 md:pt-16" aria-labelledby="partnership-benefits">
        <h2 id="partnership-benefits" className="h2-display text-foreground">
          {t.benefitsTitle}
        </h2>
        <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {t.benefits.map((b, i) => {
            const Icon = [Megaphone, Globe2, Users, BadgeCheck][i] ?? Handshake;
            return (
              <li
                key={b.title}
                className="rounded-[16px] border border-border bg-card p-5 shadow-[var(--shadow-card)]"
              >
                <span className="flex h-11 w-11 items-center justify-center rounded-full bg-primary/10 text-primary">
                  <Icon className="h-5 w-5" />
                </span>
                <h3 className="mt-4 text-[17px] font-bold text-foreground">{b.title}</h3>
                <p className="mt-1.5 text-[15px] text-muted-foreground">{b.text}</p>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="container-page section-y">
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
          <div id={FORM_ID} className="scroll-mt-28">
            {sentTo ? (
              <Sent email={sentTo} onAgain={() => setSentTo(null)} />
            ) : (
              <RequestForm onSent={setSentTo} />
            )}
          </div>
          <aside className="flex flex-col gap-6 lg:sticky lg:top-28">
            <Panel>
              <h2 className="text-[19px] font-bold text-foreground">{t.stepsTitle}</h2>
              <ol className="mt-4 flex flex-col gap-4">
                {t.steps.map((step, i) => (
                  <li key={step} className="flex gap-3">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary text-[14px] font-bold text-primary-foreground">
                      {i + 1}
                    </span>
                    <span className="pt-0.5 text-[15px] text-foreground">{step}</span>
                  </li>
                ))}
              </ol>
            </Panel>
            {user ? <MyRequests /> : null}
          </aside>
        </div>
      </section>
    </>
  );
}

function Hero() {
  const t = useT().partners.become;
  return (
    <section className="container-page pt-6 md:pt-10">
      <div
        className="relative overflow-hidden rounded-[24px] border border-border shadow-[var(--shadow-card)]"
        style={{ backgroundColor: BECOME_PARTNER_BG }}
      >
        <div className="grid md:grid-cols-[minmax(0,1fr)_minmax(0,380px)] lg:grid-cols-[minmax(0,1fr)_minmax(0,440px)]">
          <div className="relative z-10 flex flex-col gap-6 p-6 pb-0 sm:p-8 sm:pb-0 md:p-10 lg:p-14">
            <div className="flex items-center gap-6">
              <LogoPlaceholder className="hidden h-28 w-28 sm:flex lg:h-36 lg:w-36" />
              <h1 className="h1-display text-[#1d1f1c]">{t.title}</h1>
            </div>
            <p className="max-w-xl text-[17px] leading-relaxed text-[#3c3f3a] md:text-[19px]">
              {t.lead}
            </p>
            <a
              href={`#${FORM_ID}`}
              className="inline-flex h-14 items-center justify-center self-stretch rounded-full bg-primary px-8 text-[17px] font-semibold text-primary-foreground shadow-sm transition-colors duration-150 hover:bg-primary/90 sm:self-start md:mb-2"
            >
              {t.toForm}
            </a>
          </div>
          <div className="relative h-[250px] sm:h-[300px] md:h-auto md:min-h-[440px]">
            <BecomePartnerRam
              eager
              sizes="(min-width: 1024px) 349px, (min-width: 768px) 301px, 238px"
              className="absolute bottom-0 right-0 h-full w-auto max-w-none md:h-[min(100%,520px)]"
            />
          </div>
        </div>
      </div>
    </section>
  );
}

function RequestForm({ onSent }: { onSent: (email: string) => void }) {
  const lang = useLang();
  const t = useT().partners.become.form;
  const { user, profile, session } = useAuth();
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const submit = useSubmitPartnerRequest();
  const [form, setForm] = useState<PartnerRequestDraft>(EMPTY);
  const [consent, setConsent] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [files, setFiles] = useState<FileItem[]>([]);
  const [fileNotes, setFileNotes] = useState<string[]>([]);
  const [dragging, setDragging] = useState(false);
  const restored = useRef(false);
  /** Files removed while still uploading: deleted from Storage once their upload ends. */
  const dropped = useRef(new Set<string>());

  // What a guest wrote before signing in comes back (read after mounting: the
  // server renders the empty form).
  useEffect(() => {
    if (restored.current) return;
    restored.current = true;
    const draft = readPartnerDraft();
    if (draft) setForm((f) => ({ ...f, ...draft }));
  }, []);
  useEffect(() => {
    if (restored.current) savePartnerDraft(form);
  }, [form]);
  // The account's name and email, where the form is still empty.
  useEffect(() => {
    if (!user) return;
    setForm((f) => ({
      ...f,
      contact_name: f.contact_name || profile?.name || "",
      email: f.email || (user.email && !isServiceEmail(user.email) ? user.email : ""),
    }));
  }, [user, profile?.name]);

  // Files uploaded but not sent are removed when the page closes.
  const unsent = useRef<string[]>([]);
  unsent.current = files.filter((f) => f.state !== "failed").map((f) => f.path);
  const token = useRef<string | null>(null);
  token.current = session?.access_token ?? null;
  useEffect(() => {
    const onHide = () => {
      if (token.current && unsent.current.length)
        removePartnerFilesOnExit(unsent.current, token.current);
    };
    window.addEventListener("pagehide", onHide);
    return () => {
      window.removeEventListener("pagehide", onHide);
      if (unsent.current.length) void removePartnerFiles(unsent.current);
    };
  }, []);

  const set =
    <K extends keyof PartnerRequestDraft>(key: K) =>
    (value: PartnerRequestDraft[K]) => {
      setForm((f) => ({ ...f, [key]: value }));
      setErrors((e) => ({ ...e, [key]: undefined }));
    };

  const addFiles = (list: FileList | File[]) => {
    if (!user) return;
    const notes: string[] = [];
    const room = PARTNER_FILES_MAX - files.length;
    const picked = Array.from(list);
    if (picked.length > room) notes.push(t.fileTooMany);
    for (const file of picked.slice(0, Math.max(room, 0))) {
      const problem = partnerFileProblem(file);
      if (problem) {
        notes.push(fill(problem === "type" ? t.fileType : t.fileSize, { name: file.name }));
        continue;
      }
      const item: FileItem = {
        id: crypto.randomUUID(),
        name: file.name,
        size: file.size,
        path: partnerFilePath(user.id, file.name),
        progress: 0,
        state: "uploading",
      };
      setFiles((all) => [...all, item]);
      const update = (patch: Partial<FileItem>) =>
        setFiles((all) => all.map((f) => (f.id === item.id ? { ...f, ...patch } : f)));
      uploadPartnerFile(file, item.path, (progress) => update({ progress }))
        .then(() => {
          if (dropped.current.has(item.id)) void removePartnerFiles([item.path]);
          else update({ state: "done", progress: 100 });
        })
        .catch(() => {
          if (!dropped.current.has(item.id)) update({ state: "failed" });
        });
    }
    setFileNotes(notes);
  };

  const removeFile = (item: FileItem) => {
    setFiles((all) => all.filter((f) => f.id !== item.id));
    if (item.state === "done") void removePartnerFiles([item.path]);
    if (item.state === "uploading") dropped.current.add(item.id);
  };

  const validate = (): Errors => {
    const e: Errors = {};
    if (!form.company.trim()) e.company = t.required;
    if (!form.contact_name.trim()) e.contact_name = t.required;
    if (!form.email.trim()) e.email = t.required;
    else if (!EMAIL.test(form.email.trim())) e.email = t.invalidEmail;
    const phone = form.phone.trim();
    if (phone && (!PHONE.test(phone) || phone.replace(/\D/g, "").length < 6))
      e.phone = t.invalidPhone;
    if (form.website.trim() && !WEBSITE.test(form.website.trim())) e.website = t.invalidWebsite;
    const message = form.message.trim();
    if (!message) e.message = t.required;
    else if (message.length < PARTNER_MESSAGE_MIN) e.message = t.shortMessage;
    if (!consent) e.consent = t.consentRequired;
    return e;
  };

  const uploading = files.some((f) => f.state === "uploading");

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setServerError(null);
    const found = validate();
    setErrors(found);
    const first = Object.keys(found)[0];
    if (first) {
      document.getElementById(`partner-${first}`)?.focus();
      return;
    }
    if (!user) {
      // The draft is saved on every change; back here after signing in.
      void navigate({
        to: routeTo(lang, "/login"),
        search: { redirect: `${pathname}#${FORM_ID}` },
      });
      return;
    }
    if (uploading) return;
    const sent = files.filter((f) => f.state === "done");
    submit.mutate(
      {
        ...form,
        company: form.company.trim(),
        contact_name: form.contact_name.trim(),
        email: form.email.trim(),
        phone: form.phone.trim(),
        website: form.website.trim(),
        message: form.message.trim(),
        consent: true,
        lang,
        files: sent.map((f) => ({ path: f.path, name: f.name })),
      },
      {
        onSuccess: () => {
          // Uploaded files that failed to send stay out of the way.
          const failed = files.filter((f) => f.state === "failed");
          unsent.current = [];
          setFiles([]);
          void removePartnerFiles(failed.map((f) => f.path));
          savePartnerDraft(null);
          const email = form.email.trim();
          setForm({ ...EMPTY, contact_name: form.contact_name, email });
          setConsent(false);
          onSent(email);
          document.getElementById(FORM_ID)?.scrollIntoView({ block: "start" });
        },
        onError: (err) => setServerError(partnerRequestError(err, lang)),
      },
    );
  };

  const errorProps = (key: keyof Errors) =>
    errors[key]
      ? { "aria-invalid": true as const, "aria-describedby": `partner-${key}-error` }
      : {};

  return (
    <Panel className="p-5 md:p-8">
      <h2 className="text-[24px] font-bold leading-tight text-foreground md:text-[28px]">
        {t.title}
      </h2>

      {!user ? (
        <div className="mt-5 rounded-[14px] border border-primary/30 bg-primary/5 p-4 md:p-5">
          <p className="text-[16px] font-semibold text-foreground">{t.signInTitle}</p>
          <p className="mt-1 text-[15px] text-muted-foreground">{t.signInText}</p>
          <AuthLinks className="mt-4" />
        </div>
      ) : null}

      <form noValidate onSubmit={onSubmit} className="mt-6 flex flex-col gap-6">
        <fieldset>
          <legend className="text-[15px] font-semibold text-foreground">{t.kind}</legend>
          <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
            {PARTNER_REQUEST_KINDS.map((kind) => (
              <KindOption
                key={kind}
                kind={kind}
                checked={form.kind === kind}
                onChange={() => set("kind")(kind)}
              />
            ))}
          </div>
        </fieldset>

        <div className="grid gap-5 sm:grid-cols-2">
          <Field id="partner-company" label={t.company} error={errors.company}>
            <TextInput
              id="partner-company"
              value={form.company}
              maxLength={120}
              autoComplete="organization"
              onChange={(e) => set("company")(e.target.value)}
              {...errorProps("company")}
            />
          </Field>
          <Field id="partner-contact_name" label={t.contactName} error={errors.contact_name}>
            <TextInput
              id="partner-contact_name"
              value={form.contact_name}
              maxLength={80}
              autoComplete="name"
              onChange={(e) => set("contact_name")(e.target.value)}
              {...errorProps("contact_name")}
            />
          </Field>
          <Field id="partner-email" label={t.email} error={errors.email}>
            <TextInput
              id="partner-email"
              type="email"
              inputMode="email"
              value={form.email}
              maxLength={254}
              autoComplete="email"
              onChange={(e) => set("email")(e.target.value)}
              {...errorProps("email")}
            />
          </Field>
          <Field id="partner-phone" label={t.phone} error={errors.phone} hint={t.phoneHint}>
            <TextInput
              id="partner-phone"
              type="tel"
              inputMode="tel"
              value={form.phone}
              maxLength={40}
              autoComplete="tel"
              onChange={(e) => set("phone")(e.target.value)}
              {...errorProps("phone")}
            />
          </Field>
        </div>

        <Field id="partner-website" label={t.website} error={errors.website} hint={t.websiteHint}>
          <TextInput
            id="partner-website"
            inputMode="url"
            value={form.website}
            maxLength={300}
            autoComplete="url"
            placeholder="https://"
            onChange={(e) => set("website")(e.target.value)}
            {...errorProps("website")}
          />
        </Field>

        <Field id="partner-message" label={t.message} error={errors.message} hint={t.messageHint}>
          <textarea
            id="partner-message"
            rows={6}
            value={form.message}
            maxLength={PARTNER_MESSAGE_MAX}
            placeholder={t.messagePlaceholder}
            className={textareaClass}
            onChange={(e) => set("message")(e.target.value)}
            {...errorProps("message")}
          />
          <span className="self-end text-[13px] tabular-nums text-muted-foreground">
            {fill(t.count, { n: form.message.length, max: PARTNER_MESSAGE_MAX })}
          </span>
        </Field>

        <FilesField
          files={files}
          notes={fileNotes}
          disabled={!user}
          dragging={dragging}
          setDragging={setDragging}
          onAdd={addFiles}
          onRemove={removeFile}
        />

        <div className="flex flex-col gap-2">
          <div className="flex items-start gap-3">
            <Checkbox
              id="partner-consent"
              checked={consent}
              onCheckedChange={(v) => {
                setConsent(v === true);
                setErrors((e) => ({ ...e, consent: undefined }));
              }}
              className="mt-0.5 h-5 w-5"
              {...errorProps("consent")}
            />
            <label htmlFor="partner-consent" className="text-[15px] text-foreground">
              {t.consent}.{" "}
              <Link
                to={routeTo(lang, "/privacy")}
                target="_blank"
                className="font-semibold text-primary hover:underline"
              >
                {t.privacy}
              </Link>
            </label>
          </div>
          {errors.consent ? (
            <p id="partner-consent-error" className="text-[14px] text-destructive">
              {errors.consent}
            </p>
          ) : null}
        </div>

        {serverError ? <FormAlert>{serverError}</FormAlert> : null}

        <div className="flex flex-col gap-2">
          <SubmitButton
            loading={submit.isPending}
            disabled={!!user && uploading}
            className="h-14 rounded-full text-[17px] sm:w-auto sm:self-start sm:px-10"
          >
            {user ? t.submit : t.submitGuest}
          </SubmitButton>
          {user && uploading ? (
            <p className="text-[14px] text-muted-foreground">{t.uploadingWait}</p>
          ) : null}
        </div>
      </form>
    </Panel>
  );
}

function KindOption({
  kind,
  checked,
  onChange,
}: {
  kind: PartnerRequestKind;
  checked: boolean;
  onChange: () => void;
}) {
  const t = useT().partners.become.form.kinds[kind];
  return (
    <label className="relative block cursor-pointer">
      <input
        type="radio"
        name="partner-kind"
        value={kind}
        checked={checked}
        onChange={onChange}
        className="peer sr-only"
      />
      <span className="flex h-full flex-col rounded-[14px] border border-border bg-card px-4 py-3 transition-colors duration-150 hover:border-primary/50 peer-checked:border-primary peer-checked:bg-primary/5 peer-checked:ring-1 peer-checked:ring-primary peer-focus-visible:ring-2 peer-focus-visible:ring-ring">
        <span className="text-[15px] font-semibold text-foreground">{t.title}</span>
        <span className="mt-0.5 text-[14px] text-muted-foreground">{t.text}</span>
      </span>
    </label>
  );
}

function FilesField({
  files,
  notes,
  disabled,
  dragging,
  setDragging,
  onAdd,
  onRemove,
}: {
  files: FileItem[];
  notes: string[];
  disabled: boolean;
  dragging: boolean;
  setDragging: (v: boolean) => void;
  onAdd: (files: FileList | File[]) => void;
  onRemove: (item: FileItem) => void;
}) {
  const lang = useLang();
  const t = useT().partners.become.form;
  const inputRef = useRef<HTMLInputElement>(null);
  const full = files.length >= PARTNER_FILES_MAX;
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (!disabled && !full && e.dataTransfer.files.length) onAdd(e.dataTransfer.files);
  };
  const onPick = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files?.length) onAdd(e.target.files);
    e.target.value = "";
  };

  return (
    <div className="flex flex-col gap-2">
      <span className="text-[15px] font-semibold text-foreground" id="partner-files-label">
        {t.files}
      </span>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled && !full) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={cn(
          "flex flex-col items-center justify-center gap-2 rounded-[14px] border-2 border-dashed px-4 py-6 text-center transition-colors duration-150",
          dragging ? "border-primary bg-primary/5" : "border-border bg-background",
          disabled && "opacity-70",
        )}
      >
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={PARTNER_FILE_ACCEPT}
          disabled={disabled || full}
          onChange={onPick}
          aria-labelledby="partner-files-label"
          className="sr-only"
          data-testid="partner-files-input"
        />
        <button
          type="button"
          disabled={disabled || full}
          onClick={() => inputRef.current?.click()}
          className="inline-flex h-11 items-center gap-2 rounded-full border border-border bg-card px-5 text-[15px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-60"
        >
          <Paperclip className="h-4 w-4" />
          {t.filesAdd}
        </button>
        <span className="text-[14px] text-muted-foreground">
          {disabled ? t.filesSignIn : t.filesDrop}
        </span>
      </div>
      <p className="text-[14px] text-muted-foreground">{t.filesHint}</p>
      {notes.length ? (
        <ul className="flex flex-col gap-1" role="alert">
          {notes.map((n) => (
            <li key={n} className="text-[14px] text-destructive">
              {n}
            </li>
          ))}
        </ul>
      ) : null}
      {files.length ? (
        <ul className="flex flex-col gap-2" aria-label={t.files}>
          {files.map((f) => (
            <li
              key={f.id}
              className={cn(
                "flex items-center gap-3 rounded-[12px] border bg-card px-3 py-2.5",
                f.state === "failed" ? "border-destructive/40" : "border-border",
              )}
            >
              <FileText className="h-5 w-5 shrink-0 text-primary" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[15px] font-medium text-foreground">{f.name}</p>
                {f.state === "uploading" ? (
                  <div
                    className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted"
                    role="progressbar"
                    aria-label={fill(t.fileUploading, { name: f.name })}
                    aria-valuenow={f.progress}
                    aria-valuemin={0}
                    aria-valuemax={100}
                  >
                    <div
                      className="h-full rounded-full bg-primary transition-[width] duration-150"
                      style={{ width: `${f.progress}%` }}
                    />
                  </div>
                ) : (
                  <p
                    className={cn(
                      "text-[13px]",
                      f.state === "failed" ? "text-destructive" : "text-muted-foreground",
                    )}
                  >
                    {f.state === "failed"
                      ? fill(t.fileFailed, { name: f.name })
                      : fileSizeText(f.size, lang)}
                  </p>
                )}
              </div>
              {f.state === "uploading" ? (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-muted-foreground" />
              ) : null}
              <button
                type="button"
                onClick={() => onRemove(f)}
                aria-label={fill(t.fileRemove, { name: f.name })}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors duration-150 hover:bg-secondary hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function Sent({ email, onAgain }: { email: string; onAgain: () => void }) {
  const t = useT().partners.become.sent;
  return (
    <Panel className="flex flex-col items-start gap-4 p-6 md:p-8">
      <span className="flex h-12 w-12 items-center justify-center rounded-full bg-success/12 text-success">
        <CircleCheck className="h-6 w-6" />
      </span>
      <div role="status" className="flex flex-col gap-4">
        <h2 className="h2-display text-foreground">{t.title}</h2>
        <p className="text-[17px] text-muted-foreground">{fill(t.text, { email })}</p>
      </div>
      <button
        type="button"
        onClick={onAgain}
        className="inline-flex h-11 items-center justify-center rounded-full border border-border bg-card px-5 text-[15px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary"
      >
        {t.again}
      </button>
    </Panel>
  );
}

const STATUS_TONE: Record<MyPartnerRequest["status"], string> = {
  new: "bg-secondary text-foreground",
  in_progress: "bg-warning/15 text-[#8a5a00]",
  accepted: "bg-success/12 text-success",
  declined: "bg-muted text-muted-foreground",
};

function MyRequests() {
  const lang = useLang();
  const d = useT().partners.become;
  const mine = useMyPartnerRequests();
  if (!mine.data?.length) return null;
  return (
    <Panel>
      <h2 className="text-[19px] font-bold text-foreground">{d.mine.title}</h2>
      <ul className="mt-4 flex flex-col divide-y divide-border">
        {mine.data.map((r) => (
          <li key={r.id} className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0">
            <div className="flex items-start justify-between gap-3">
              <span className="min-w-0 truncate text-[15px] font-semibold text-foreground">
                {r.company}
              </span>
              <StatusBadge className={STATUS_TONE[r.status]}>{d.mine.status[r.status]}</StatusBadge>
            </div>
            <span className="text-[14px] text-muted-foreground">
              {d.form.kinds[r.kind].title} ·{" "}
              {new Date(r.created_at).toLocaleDateString(LOCALES[lang], {
                day: "numeric",
                month: "long",
              })}
              {r.files ? ` · ${fill(d.mine.files, { n: r.files })}` : ""}
            </span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function StatusBadge({ className, children }: { className: string; children: ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-[12px] font-semibold",
        className,
      )}
    >
      {children}
    </span>
  );
}
