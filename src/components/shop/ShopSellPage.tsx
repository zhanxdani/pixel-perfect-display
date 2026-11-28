import { Link } from "@tanstack/react-router";
import { CircleCheck, Clock, FileText, Loader2, Store, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Field, FormAlert, SubmitButton, TextInput } from "@/components/auth/AuthForm";
import { AuthLinks, Panel } from "@/components/contests/ContestBits";
import { LoadingBlock } from "@/components/LoadingBlock";
import { Checkbox } from "@/components/ui/checkbox";
import { formatDate, routeTo, useLang, useT } from "@/i18n";
import { useAuth } from "@/lib/auth";
import { shopErrorMessage, type ShopSellerKind } from "@/lib/shop";
import {
  removeSellerDocument,
  removeSellerDocumentOnExit,
  SELLER_ABOUT_MAX,
  SELLER_ABOUT_MIN,
  SELLER_DOCUMENT,
  sellerDocumentPath,
  sellerDocumentProblem,
  uploadSellerDocument,
  useMyShopState,
  useSubmitSellerApplication,
} from "@/lib/shopCabinet";
import { useSiteFlags } from "@/lib/siteFlags";
import { cn } from "@/lib/utils";

/*
 * /shop/sell, /en/shop/sell, /ky/shop/sell — «Стать продавцом» (docs/shop.md,
 * «Как магазин появляется»): a shop or a rental asks for its own cabinet, the
 * team approves it. The form with a photo of a document (personal data: a
 * private bucket, only the staff open it); signing in is needed, the shop
 * belongs to the account. An application that waits, was rejected (with the
 * reason) or approved shows its state here. Rent switched off for the site:
 * no «Прокат» to choose, the application is a shop's.
 */

const FORM_ID = "seller-form";
const textareaClass =
  "w-full resize-y rounded-[12px] border border-input bg-card px-4 py-3 text-[16px] text-foreground transition-colors duration-150 placeholder:text-muted-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 aria-[invalid=true]:border-destructive";
const KINDS: readonly ShopSellerKind[] = ["rental", "shop", "both"];

export function ShopSellPage() {
  const lang = useLang();
  const t = useT().shop.sell;
  // Rent off on the whole site: the page does not promise it (docs/shop.md, «Прокат выключен»).
  const rentOn = useSiteFlags().shop_rent;
  const { user, loading } = useAuth();
  const state = useMyShopState();
  const seller = state.data?.seller ?? null;
  const application = state.data?.application ?? null;

  return (
    <>
      <section className="container-page pt-6 md:pt-10">
        <div className="rounded-[24px] border border-border bg-secondary p-6 shadow-[var(--shadow-card)] sm:p-8 md:p-12">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-primary text-primary-foreground">
            <Store className="h-6 w-6" aria-hidden />
          </span>
          <h1 className="h1-display mt-5 text-foreground">{t.title}</h1>
          <p className="mt-4 max-w-2xl text-[17px] leading-relaxed text-foreground md:text-[19px]">
            {rentOn ? t.lead : t.leadNoRent}
          </p>
          <p className="mt-3 max-w-2xl text-[15px] text-muted-foreground">
            {rentOn ? t.who : t.whoNoRent}
          </p>
        </div>
      </section>

      <section className="container-page section-y">
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
          <div id={FORM_ID} className="scroll-mt-28">
            {loading || (user && state.isPending) ? (
              <LoadingBlock />
            ) : !user ? (
              <Panel className="p-5 md:p-8">
                <h2 className="text-[24px] font-bold leading-tight text-foreground">
                  {t.guestTitle}
                </h2>
                <p className="mt-2 text-[16px] text-muted-foreground">{t.guestText}</p>
                <AuthLinks className="mt-5" />
              </Panel>
            ) : seller ? (
              <Panel className="p-5 md:p-8">
                <div data-testid="seller-approved">
                  <CircleCheck className="h-9 w-9 text-success" aria-hidden />
                  <h2 className="mt-3 text-[24px] font-bold leading-tight text-foreground">
                    {t.approved.title}
                  </h2>
                  <p className="mt-2 text-[16px] text-muted-foreground">
                    {t.approved.text.replace("{name}", seller.name)}
                  </p>
                  <Link
                    to="/shop-cabinet"
                    className="mt-5 inline-flex h-12 items-center justify-center rounded-full bg-primary px-6 text-[16px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
                  >
                    {t.approved.open}
                  </Link>
                </div>
              </Panel>
            ) : application?.status === "new" ? (
              <Panel className="p-5 md:p-8">
                <div data-testid="seller-pending">
                  <Clock className="h-9 w-9 text-primary" aria-hidden />
                  <h2 className="mt-3 text-[24px] font-bold leading-tight text-foreground">
                    {t.pending.title}
                  </h2>
                  <p className="mt-2 text-[16px] text-muted-foreground">
                    {t.pending.text.replace("{name}", application.name)}
                  </p>
                  <p className="mt-3 text-[14px] text-muted-foreground">
                    {t.pending.sentAt.replace(
                      "{date}",
                      formatDate(lang, new Date(application.created_at), {
                        day: "numeric",
                        month: "long",
                      }),
                    )}
                  </p>
                </div>
              </Panel>
            ) : (
              <>
                {application?.status === "rejected" ? (
                  <div
                    data-testid="seller-rejected"
                    className="mb-5 rounded-[14px] border border-destructive/30 bg-destructive/5 p-4 md:p-5"
                  >
                    <p className="text-[16px] font-semibold text-foreground">{t.rejected.title}</p>
                    {application.reject_reason ? (
                      <p className="mt-1 text-[15px] text-foreground">
                        {t.rejected.reason.replace("{reason}", application.reject_reason)}
                      </p>
                    ) : null}
                    <p className="mt-1 text-[15px] text-muted-foreground">{t.rejected.again}</p>
                  </div>
                ) : null}
                <ApplicationForm />
              </>
            )}
          </div>

          <aside className="lg:sticky lg:top-28">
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
          </aside>
        </div>
      </section>
    </>
  );
}

type Form = {
  name: string;
  kind: ShopSellerKind;
  city: string;
  address: string;
  hours: string;
  whatsapp: string;
  about: string;
};
type Errors = { [K in keyof Form | "document" | "consent"]?: string | undefined };
type Doc = { name: string; path: string; progress: number; state: "uploading" | "done" | "failed" };

const EMPTY: Form = {
  name: "",
  kind: "rental",
  city: "",
  address: "",
  hours: "",
  whatsapp: "",
  about: "",
};

function ApplicationForm() {
  const lang = useLang();
  const t = useT().shop.sell.form;
  const { user, session } = useAuth();
  const submit = useSubmitSellerApplication();
  const rentOn = useSiteFlags().shop_rent;
  const [form, setForm] = useState<Form>(EMPTY);
  const [consent, setConsent] = useState(false);
  const [doc, setDoc] = useState<Doc | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  /** The upload under way: a file replaced or removed meanwhile is deleted when it lands. */
  const current = useRef<string | null>(null);

  // A document uploaded but not sent is removed when the page closes.
  const unsent = useRef<string | null>(null);
  unsent.current = doc && doc.state !== "failed" ? doc.path : null;
  const token = useRef<string | null>(null);
  token.current = session?.access_token ?? null;
  useEffect(() => {
    const onHide = () => {
      if (token.current && unsent.current)
        removeSellerDocumentOnExit(unsent.current, token.current);
    };
    window.addEventListener("pagehide", onHide);
    return () => {
      window.removeEventListener("pagehide", onHide);
      if (unsent.current) void removeSellerDocument(unsent.current);
    };
  }, []);

  const set =
    <K extends keyof Form>(key: K) =>
    (value: Form[K]) => {
      setForm((f) => ({ ...f, [key]: value }));
      setErrors((e) => ({ ...e, [key]: undefined }));
    };

  const dropDocument = () => {
    if (doc?.state === "done") void removeSellerDocument(doc.path);
    current.current = null;
    setDoc(null);
  };

  const pick = (file: File) => {
    if (!user) return;
    const problem = sellerDocumentProblem(file);
    if (problem) {
      setErrors((e) => ({ ...e, document: problem === "type" ? t.documentType : t.documentSize }));
      return;
    }
    setErrors((e) => ({ ...e, document: undefined }));
    dropDocument();
    const path = sellerDocumentPath(user.id, file.name);
    current.current = path;
    setDoc({ name: file.name, path, progress: 0, state: "uploading" });
    const update = (patch: Partial<Doc>) =>
      setDoc((d) => (d && d.path === path ? { ...d, ...patch } : d));
    uploadSellerDocument(file, path, (progress) => update({ progress }))
      .then(() => {
        if (current.current === path) update({ state: "done", progress: 100 });
        else void removeSellerDocument(path);
      })
      .catch(() => {
        if (current.current === path) update({ state: "failed" });
      });
  };

  const validate = (): Errors => {
    const e: Errors = {};
    for (const key of ["name", "city", "address", "hours"] as const) {
      if (!form[key].trim()) e[key] = t.required;
    }
    const digits = form.whatsapp.replace(/\D/g, "");
    if (!digits) e.whatsapp = t.required;
    else if (digits.length < 9 || digits.length > 15) e.whatsapp = t.invalidWhatsapp;
    const about = form.about.trim();
    if (!about) e.about = t.required;
    else if (about.length < SELLER_ABOUT_MIN) e.about = t.shortAbout;
    if (!doc || doc.state === "failed") e.document = t.documentRequired;
    if (!consent) e.consent = t.consentRequired;
    return e;
  };

  const uploading = doc?.state === "uploading";

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setServerError(null);
    const found = validate();
    setErrors(found);
    const first = Object.keys(found)[0];
    if (first) {
      document.getElementById(`seller-${first}`)?.focus();
      return;
    }
    if (!doc || uploading) return;
    submit.mutate(
      {
        name: form.name.trim(),
        kind: rentOn ? form.kind : "shop",
        city: form.city.trim(),
        address: form.address.trim(),
        hours: form.hours.trim(),
        whatsapp: form.whatsapp.trim(),
        about: form.about.trim(),
        document: doc.path,
        consent: true,
        lang,
      },
      {
        onSuccess: () => {
          // The application carries the file now: it must not be removed.
          unsent.current = null;
          current.current = null;
          setDoc(null);
          document.getElementById(FORM_ID)?.scrollIntoView({ block: "start" });
        },
        onError: (err) => setServerError(shopErrorMessage(err, lang)),
      },
    );
  };

  const errorProps = (key: keyof Errors) =>
    errors[key] ? { "aria-invalid": true as const, "aria-describedby": `seller-${key}-error` } : {};

  return (
    <Panel className="p-5 md:p-8">
      <h2 className="text-[24px] font-bold leading-tight text-foreground md:text-[28px]">
        {t.title}
      </h2>
      <form noValidate onSubmit={onSubmit} className="mt-6 flex flex-col gap-6">
        <Field id="seller-name" label={t.name} error={errors.name}>
          <TextInput
            id="seller-name"
            value={form.name}
            maxLength={80}
            autoComplete="organization"
            placeholder={t.namePlaceholder}
            onChange={(e) => set("name")(e.target.value)}
            {...errorProps("name")}
          />
        </Field>

        {rentOn ? (
          <fieldset>
            <legend className="text-[15px] font-semibold text-foreground">{t.kind}</legend>
            <div className="mt-3 flex flex-wrap gap-2">
              {KINDS.map((kind) => (
                <label key={kind} className="relative cursor-pointer">
                  <input
                    type="radio"
                    name="seller-kind"
                    value={kind}
                    checked={form.kind === kind}
                    onChange={() => set("kind")(kind)}
                    className="peer sr-only"
                  />
                  <span className="inline-flex h-11 items-center rounded-full border border-border bg-card px-5 text-[15px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary peer-checked:border-primary peer-checked:bg-primary peer-checked:text-primary-foreground peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-primary">
                    {t.kinds[kind]}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        ) : null}

        <div className="grid gap-5 sm:grid-cols-2">
          <Field id="seller-city" label={t.city} error={errors.city}>
            <TextInput
              id="seller-city"
              value={form.city}
              maxLength={80}
              autoComplete="address-level2"
              placeholder={t.cityPlaceholder}
              onChange={(e) => set("city")(e.target.value)}
              {...errorProps("city")}
            />
          </Field>
          <Field id="seller-address" label={t.address} error={errors.address}>
            <TextInput
              id="seller-address"
              value={form.address}
              maxLength={200}
              autoComplete="street-address"
              placeholder={t.addressPlaceholder}
              onChange={(e) => set("address")(e.target.value)}
              {...errorProps("address")}
            />
          </Field>
          <Field id="seller-hours" label={t.hours} error={errors.hours}>
            <TextInput
              id="seller-hours"
              value={form.hours}
              maxLength={200}
              placeholder={t.hoursPlaceholder}
              onChange={(e) => set("hours")(e.target.value)}
              {...errorProps("hours")}
            />
          </Field>
          <Field
            id="seller-whatsapp"
            label={t.whatsapp}
            error={errors.whatsapp}
            hint={t.whatsappHint}
          >
            <TextInput
              id="seller-whatsapp"
              type="tel"
              inputMode="tel"
              value={form.whatsapp}
              maxLength={40}
              autoComplete="tel"
              placeholder="+996 555 123 456"
              onChange={(e) => set("whatsapp")(e.target.value)}
              {...errorProps("whatsapp")}
            />
          </Field>
        </div>

        <Field id="seller-about" label={t.about} error={errors.about}>
          <textarea
            id="seller-about"
            rows={4}
            value={form.about}
            maxLength={SELLER_ABOUT_MAX}
            placeholder={t.aboutPlaceholder}
            className={textareaClass}
            onChange={(e) => set("about")(e.target.value)}
            {...errorProps("about")}
          />
          <span className="self-end text-[13px] tabular-nums text-muted-foreground">
            {t.count
              .replace("{n}", String(form.about.length))
              .replace("{max}", String(SELLER_ABOUT_MAX))}
          </span>
        </Field>

        <div className="flex flex-col gap-2">
          <span id="seller-document-label" className="text-[15px] font-semibold text-foreground">
            {t.document}
          </span>
          {doc ? (
            <div
              data-testid="seller-document"
              className="flex items-center gap-3 rounded-[12px] border border-border bg-background px-4 py-3"
            >
              {doc.state === "uploading" ? (
                <Loader2 className="h-5 w-5 shrink-0 animate-spin text-primary" />
              ) : (
                <FileText
                  className={cn(
                    "h-5 w-5 shrink-0",
                    doc.state === "failed" ? "text-destructive" : "text-primary",
                  )}
                />
              )}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-medium text-foreground">
                  {doc.name}
                </span>
                {doc.state === "uploading" ? (
                  <span className="block text-[13px] text-muted-foreground">
                    {t.documentUploading.replace("{n}", String(doc.progress))}
                  </span>
                ) : doc.state === "failed" ? (
                  <span className="block text-[13px] text-destructive">{t.documentFailed}</span>
                ) : null}
              </span>
              <button
                type="button"
                onClick={dropDocument}
                aria-label={t.documentRemove.replace("{name}", doc.name)}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors duration-150 hover:bg-secondary hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          ) : null}
          <div>
            <button
              type="button"
              id="seller-document"
              onClick={() => input.current?.click()}
              aria-describedby={errors.document ? "seller-document-error" : undefined}
              className="inline-flex h-11 items-center gap-2 rounded-[12px] border border-border bg-card px-5 text-[15px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary"
            >
              <FileText className="h-4 w-4" />
              {doc ? t.documentReplace : t.documentPick}
            </button>
            <input
              ref={input}
              type="file"
              accept={SELLER_DOCUMENT.accept}
              className="sr-only"
              tabIndex={-1}
              aria-labelledby="seller-document-label"
              data-testid="seller-document-input"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) pick(file);
              }}
            />
          </div>
          {errors.document ? (
            <p id="seller-document-error" className="text-[14px] text-destructive">
              {errors.document}
            </p>
          ) : (
            <p className="text-[14px] text-muted-foreground">{t.documentHint}</p>
          )}
        </div>

        <div className="flex flex-col gap-2">
          <div className="flex items-start gap-3">
            <Checkbox
              id="seller-consent"
              checked={consent}
              onCheckedChange={(v) => {
                setConsent(v === true);
                setErrors((e) => ({ ...e, consent: undefined }));
              }}
              className="mt-0.5 h-5 w-5"
              {...errorProps("consent")}
            />
            <label htmlFor="seller-consent" className="text-[15px] text-foreground">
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
            <p id="seller-consent-error" className="text-[14px] text-destructive">
              {errors.consent}
            </p>
          ) : null}
        </div>

        {serverError ? <FormAlert>{serverError}</FormAlert> : null}

        <div className="flex flex-col gap-2">
          <SubmitButton
            loading={submit.isPending}
            disabled={uploading}
            className="h-14 rounded-full text-[17px] sm:w-auto sm:self-start sm:px-10"
          >
            {t.submit}
          </SubmitButton>
          {uploading ? (
            <p className="text-[14px] text-muted-foreground">{t.uploadingWait}</p>
          ) : null}
        </div>
      </form>
    </Panel>
  );
}
