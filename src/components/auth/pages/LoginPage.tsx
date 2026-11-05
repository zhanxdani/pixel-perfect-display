/** Sign-in page (/login, /en/login). */
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useEffect, useRef, useState, type FormEvent } from "react";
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
import { supabase } from "@/integrations/supabase/client";
import { routeTo, useLang, useT } from "@/i18n";
import { cabinetPath, useAuth } from "@/lib/auth";
import { startTelegramSignIn } from "@/lib/telegram";

type Errors = Partial<Record<"email" | "password", string>>;

export function LoginPage() {
  const dict = useT();
  const lang = useLang();
  const { redirect, telegram } = useSearch({ strict: false }) as {
    redirect?: string;
    telegram?: boolean;
  };
  const navigate = useNavigate();
  const { user, profile, loading: authLoading } = useAuth();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  // Signing in with WhatsApp: its form decides where to go (the profile form for a new account).
  const [viaWhatsApp, setViaWhatsApp] = useState(false);

  // Opened from the signup confirmation link (captured before the client
  // strips the auth params from the URL).
  const [fromConfirm] = useState(
    () => typeof window !== "undefined" && /type=signup|[?&#]code=/.test(window.location.href),
  );

  // Opened from the bot's link: straight to Telegram, no click needed.
  const telegramStarted = useRef(false);
  useEffect(() => {
    if (!telegram || authLoading || user || telegramStarted.current) return;
    telegramStarted.current = true;
    void startTelegramSignIn({ redirect, lang });
  }, [telegram, authLoading, user, redirect, lang]);

  // Signed in (right now, earlier, or via the email confirmation link) —
  // go back where the user came from, or to their cabinet.
  useEffect(() => {
    if (authLoading || !user || viaWhatsApp) return;
    if (redirect) {
      void navigate({ href: redirect, replace: true });
    } else if (fromConfirm && profile) {
      const wantsOrganizer = user.user_metadata?.["initial_mode"] === "organizer";
      void navigate({
        to: wantsOrganizer && !profile.organizer_id ? "/organizer/onboarding" : routeTo(lang, "/"),
        replace: true,
      });
    } else if (profile) {
      void navigate({ to: cabinetPath(profile, lang), replace: true });
    } else {
      void navigate({ to: routeTo(lang, "/"), replace: true });
    }
  }, [authLoading, user, profile, redirect, navigate, fromConfirm, lang, viaWhatsApp]);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setUnconfirmed(false);
    const next: Errors = {};
    if (!isEmail(email)) next.email = dict.auth.errors.emailInvalid;
    if (!password) next.password = dict.auth.errors.passwordRequired;
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    setSubmitting(true);
    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    setSubmitting(false);
    if (error) {
      setFormError(authErrorMessage(error, dict));
      setUnconfirmed(error.code === "email_not_confirmed");
    }
  };

  return (
    <AuthLayout title={dict.auth.login.title} subtitle={dict.auth.login.subtitle}>
      <FormCard>
        <TelegramButton label={dict.auth.telegram.login} redirect={redirect} className="mb-3" />
        <WhatsAppButton
          label={dict.auth.whatsapp.login}
          redirect={redirect}
          onSigningIn={setViaWhatsApp}
          className="mb-3"
        />
        <GoogleButton label={dict.auth.google.login} redirect={redirect} className="mb-5" />
        <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
          {formError ? (
            <FormAlert>
              <span className="block">{formError}</span>
              {unconfirmed ? (
                <span className="mt-2 block text-[15px]">
                  <ResendConfirmationButton email={email.trim()} />
                </span>
              ) : null}
            </FormAlert>
          ) : null}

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

          <div className="flex flex-col gap-2">
            <Field id="password" label={dict.auth.fields.password} error={errors.password}>
              <PasswordInput
                id="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                aria-invalid={!!errors.password}
              />
            </Field>
            <Link
              to={routeTo(lang, "/forgot-password")}
              className="inline-flex min-h-10 items-center self-end text-[14px] font-semibold text-primary hover:underline"
            >
              {dict.auth.login.forgot}
            </Link>
          </div>

          <SubmitButton loading={submitting}>{dict.auth.login.submit}</SubmitButton>

          <p className="text-center text-[15px] text-muted-foreground">
            {dict.auth.login.noAccount}{" "}
            <Link
              to={routeTo(lang, "/register")}
              search={redirect ? { redirect } : {}}
              className="font-semibold text-primary hover:underline"
            >
              {dict.auth.login.registerLink}
            </Link>
          </p>
        </form>
      </FormCard>
    </AuthLayout>
  );
}
