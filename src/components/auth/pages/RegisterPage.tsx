/** Sign-up page (/register, /en/register). */
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { Compass, MailCheck, MapPinned } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import {
  AuthLayout,
  Field,
  FormAlert,
  FormCard,
  PasswordInput,
  SubmitButton,
  TextInput,
  authErrorMessage,
  isEmail,
} from "@/components/auth/AuthForm";
import { GoogleButton } from "@/components/auth/GoogleButton";
import { TelegramButton } from "@/components/auth/TelegramButton";
import { WhatsAppButton } from "@/components/auth/WhatsAppSignIn";
import { ResendConfirmationButton } from "@/components/auth/ResendConfirmationButton";
import { Checkbox } from "@/components/ui/checkbox";
import { supabase } from "@/integrations/supabase/client";
import { localePath, routeTo, useLang, useT, type Dict } from "@/i18n";
import { cabinetPath, emailRedirectUrl, useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";

export type SignupRole = "tourist" | "organizer";

const rolesFor = (
  dict: Dict,
): { value: SignupRole; icon: typeof Compass; title: string; text: string }[] => [
  { value: "tourist", icon: Compass, ...dict.auth.register.tourist },
  { value: "organizer", icon: MapPinned, ...dict.auth.register.organizer },
];

type Errors = Partial<Record<"name" | "email" | "password" | "terms", string>>;

export function RegisterPage() {
  const dict = useT();
  const lang = useLang();
  const roles = rolesFor(dict);
  const search = useSearch({ strict: false }) as { role?: SignupRole; redirect?: string };
  const navigate = useNavigate();
  const { user, profile, loading: authLoading } = useAuth();

  const [role, setRole] = useState<SignupRole>(search.role ?? "tourist");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [terms, setTerms] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  // Signing in with WhatsApp: its form decides where to go (the profile form for a new account).
  const [viaWhatsApp, setViaWhatsApp] = useState(false);

  useEffect(() => {
    if (search.role) setRole(search.role);
  }, [search.role]);

  // Already signed in — nothing to register.
  useEffect(() => {
    if (!authLoading && user && profile && !sentTo && !viaWhatsApp) {
      if (search.redirect) void navigate({ href: search.redirect, replace: true });
      else if (role === "organizer" && !profile.organizer_id)
        void navigate({ to: "/organizer/onboarding", replace: true });
      else void navigate({ to: cabinetPath(profile, lang), replace: true });
    }
  }, [authLoading, user, profile, sentTo, search.redirect, navigate, role, lang, viaWhatsApp]);

  const validate = (): Errors => {
    const next: Errors = {};
    if (!name.trim()) next.name = dict.auth.errors.nameRequired;
    if (!isEmail(email)) next.email = dict.auth.errors.emailInvalid;
    if (password.length < 8) next.password = dict.auth.errors.passwordShort;
    if (!terms) next.terms = dict.auth.errors.termsRequired;
    return next;
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const next = validate();
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    setSubmitting(true);
    const cleanEmail = email.trim();
    const { data, error } = await supabase.auth.signUp({
      email: cleanEmail,
      password,
      options: {
        // The confirmation link signs the user in on /login, which then
        // returns them to the page they came from.
        emailRedirectTo: emailRedirectUrl(
          search.redirect
            ? `${localePath(lang, "/login")}?redirect=${encodeURIComponent(search.redirect)}`
            : localePath(lang, "/login"),
        ),
        // The database trigger reads this and only accepts tourist/organizer.
        data: { initial_mode: role, name: name.trim() },
      },
    });
    setSubmitting(false);

    if (error) {
      setFormError(authErrorMessage(error, dict));
      return;
    }
    // With email confirmation on, Supabase returns a user with no identities
    // when the address is already taken (to avoid leaking account existence).
    if (data.user && data.user.identities && data.user.identities.length === 0) {
      setFormError(dict.auth.errors.userExists);
      return;
    }
    // Email confirmation disabled: the user is already signed in and the
    // effect above moves them to their cabinet once the profile loads.
    if (data.session) return;
    setSentTo(cleanEmail);
  };

  if (sentTo) return <CheckEmail email={sentTo} redirect={search.redirect} />;

  return (
    <AuthLayout title={dict.auth.register.title} subtitle={dict.auth.register.subtitle} wide>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-8">
        <fieldset>
          <legend className="mb-3 text-[15px] font-semibold text-foreground">
            {dict.auth.register.roleLegend}
          </legend>
          <div role="radiogroup" className="grid gap-4 sm:grid-cols-2">
            {roles.map(({ value, icon: Icon, title, text }) => {
              const selected = role === value;
              return (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setRole(value)}
                  className={cn(
                    "flex min-h-[148px] flex-col items-start gap-4 rounded-[16px] border bg-card p-6 text-left shadow-[var(--shadow-card)] transition-all duration-150 hover:shadow-[var(--shadow-card-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    selected ? "border-primary ring-1 ring-primary" : "border-border",
                  )}
                >
                  <span
                    className={cn(
                      "flex h-11 w-11 items-center justify-center rounded-[12px] transition-colors duration-150",
                      selected ? "bg-primary text-primary-foreground" : "bg-secondary text-primary",
                    )}
                  >
                    <Icon className="h-5 w-5" />
                  </span>
                  <span>
                    <span className="block text-[18px] font-bold text-foreground">{title}</span>
                    <span className="mt-1 block text-[15px] text-muted-foreground">{text}</span>
                  </span>
                </button>
              );
            })}
          </div>
          <p className="mt-3 text-[14px] text-muted-foreground">{dict.auth.register.roleHint}</p>
        </fieldset>

        <FormCard className="flex flex-col gap-5">
          <TelegramButton
            label={dict.auth.telegram.register}
            mode={role}
            redirect={search.redirect}
          />
          <WhatsAppButton
            label={dict.auth.whatsapp.register}
            mode={role}
            redirect={search.redirect}
            onSigningIn={setViaWhatsApp}
          />
          <GoogleButton
            label={dict.auth.google.register}
            mode={role}
            redirect={search.redirect}
            note={<GoogleTermsNote />}
          />
          {formError ? <FormAlert>{formError}</FormAlert> : null}

          <Field id="name" label={dict.auth.fields.name} error={errors.name}>
            <TextInput
              id="name"
              autoComplete="name"
              placeholder={dict.auth.fields.namePlaceholder}
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={120}
              aria-invalid={!!errors.name}
            />
          </Field>

          <Field id="email" label={dict.auth.fields.email} error={errors.email}>
            <TextInput
              id="email"
              type="email"
              autoComplete="email"
              inputMode="email"
              placeholder={dict.auth.fields.emailPlaceholder}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-invalid={!!errors.email}
            />
          </Field>

          <Field
            id="password"
            label={dict.auth.fields.password}
            error={errors.password}
            hint={dict.auth.fields.passwordHint}
          >
            <PasswordInput
              id="password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              minLength={8}
              aria-invalid={!!errors.password}
            />
          </Field>

          <div className="flex flex-col gap-2">
            <div className="flex items-start gap-3">
              <Checkbox
                id="terms"
                checked={terms}
                onCheckedChange={(v) => setTerms(v === true)}
                aria-invalid={!!errors.terms}
                className="mt-[3px] h-5 w-5 rounded-[6px]"
              />
              <label htmlFor="terms" className="text-[15px] leading-relaxed text-foreground">
                {dict.auth.register.termsPrefix}
                <Link
                  to={routeTo(lang, "/terms")}
                  target="_blank"
                  className="font-semibold text-primary hover:underline"
                >
                  {dict.auth.register.termsLink}
                </Link>
                {dict.auth.register.termsAnd}
                <Link
                  to={routeTo(lang, "/privacy")}
                  target="_blank"
                  className="font-semibold text-primary hover:underline"
                >
                  {dict.auth.register.privacyLink}
                </Link>
              </label>
            </div>
            {errors.terms ? <p className="text-[14px] text-destructive">{errors.terms}</p> : null}
          </div>

          <SubmitButton loading={submitting}>{dict.auth.register.submit}</SubmitButton>

          <p className="text-center text-[15px] text-muted-foreground">
            {dict.auth.register.haveAccount}{" "}
            <Link
              to={routeTo(lang, "/login")}
              search={search.redirect ? { redirect: search.redirect } : {}}
              className="font-semibold text-primary hover:underline"
            >
              {dict.auth.register.loginLink}
            </Link>
          </p>
        </FormCard>
      </form>
    </AuthLayout>
  );
}

function CheckEmail({ email, redirect }: { email: string; redirect?: string | undefined }) {
  const dict = useT();
  const lang = useLang();
  const [before, after] = dict.auth.checkEmail.text.split("{email}");
  return (
    <AuthLayout title={dict.auth.checkEmail.title}>
      <FormCard className="flex flex-col gap-5">
        <span className="flex h-12 w-12 items-center justify-center rounded-[12px] bg-secondary text-primary">
          <MailCheck className="h-6 w-6" />
        </span>
        <p className="text-[17px] text-foreground">
          {before}
          <span className="font-semibold">{email}</span>
          {after}
        </p>
        <p className="text-[15px] text-muted-foreground">{dict.auth.checkEmail.hint}</p>
        <div className="text-[15px]">
          <ResendConfirmationButton email={email} initialCooldown={60} />
        </div>
        <Link
          to={routeTo(lang, "/login")}
          search={redirect ? { redirect } : {}}
          className="inline-flex h-12 items-center justify-center rounded-[12px] border border-border bg-card px-5 text-[15px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary"
        >
          {dict.auth.checkEmail.toLogin}
        </Link>
      </FormCard>
    </AuthLayout>
  );
}

/** «Продолжая с Google, вы принимаете …» with links to both documents. */
function GoogleTermsNote() {
  const lang = useLang();
  const g = useT().auth.google;
  const [beforeTerms, rest = ""] = g.termsNote.split("{terms}");
  const [between, after] = rest.split("{privacy}");
  const link = "font-semibold text-primary hover:underline";
  return (
    <>
      {beforeTerms}
      <Link to={routeTo(lang, "/terms")} target="_blank" className={link}>
        {g.terms}
      </Link>
      {between}
      <Link to={routeTo(lang, "/privacy")} target="_blank" className={link}>
        {g.privacy}
      </Link>
      {after}
    </>
  );
}
