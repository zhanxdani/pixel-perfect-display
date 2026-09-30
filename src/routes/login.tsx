import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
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
import { ResendConfirmationButton } from "@/components/auth/ResendConfirmationButton";
import { supabase } from "@/integrations/supabase/client";
import ru from "@/i18n/ru";
import { cabinetPath, safeRedirect, useAuth } from "@/lib/auth";
import { clearOAuthIntent, readOAuthIntent, type OAuthIntent } from "@/lib/oauth";
import { seo } from "@/lib/seo";

export const Route = createFileRoute("/login")({
  validateSearch: (search: Record<string, unknown>): { redirect?: string } => {
    const redirect = safeRedirect(search["redirect"]);
    return redirect ? { redirect } : {};
  },
  head: () => ({
    meta: seo({
      title: "Войти — Tourricon",
      description: ru.pages.login.description,
      path: "/login",
    }),
  }),
  component: LoginPage,
});

type Errors = Partial<Record<"email" | "password", string>>;

function LoginPage() {
  const { redirect } = Route.useSearch();
  const navigate = useNavigate();
  const { user, profile, loading: authLoading } = useAuth();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Opened from the signup confirmation link (captured before the client
  // strips the auth params from the URL).
  const [fromConfirm] = useState(
    () => typeof window !== "undefined" && /type=signup|[?&#]code=/.test(window.location.href),
  );

  // Back from Google: what the user chose before leaving, and whether Google
  // returned an error (e.g. the user cancelled). Read once on the first
  // render, before the client strips the parameters from the URL.
  const [oauth] = useState<{ intent: OAuthIntent | null; error: boolean }>(() => {
    if (typeof window === "undefined") return { intent: null, error: false };
    const intent = readOAuthIntent();
    return { intent, error: !!intent && /[?&#]error=/.test(window.location.href) };
  });
  useEffect(() => {
    clearOAuthIntent();
    if (oauth.error) setFormError(ru.auth.google.cancelled);
  }, [oauth.error]);

  // Signed in (right now, earlier, or via the email confirmation link) —
  // go back where the user came from, or to their cabinet.
  useEffect(() => {
    if (authLoading || !user) return;
    if (redirect) {
      void navigate({ href: redirect, replace: true });
    } else if (oauth.intent && profile) {
      // Signed up with Google choosing «Хочу проводить туры»: set up the organizer profile.
      const wantsOrganizer = oauth.intent.mode === "organizer" && !profile.organizer_id;
      void navigate({
        to: wantsOrganizer ? "/organizer/onboarding" : cabinetPath(profile),
        replace: true,
      });
    } else if (fromConfirm && profile) {
      const wantsOrganizer = user.user_metadata?.["initial_mode"] === "organizer";
      void navigate({
        to: wantsOrganizer && !profile.organizer_id ? "/organizer/onboarding" : "/",
        replace: true,
      });
    } else if (profile) {
      void navigate({ to: cabinetPath(profile), replace: true });
    } else {
      void navigate({ to: "/", replace: true });
    }
  }, [authLoading, user, profile, redirect, navigate, fromConfirm, oauth.intent]);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setUnconfirmed(false);
    const next: Errors = {};
    if (!isEmail(email)) next.email = ru.auth.errors.emailInvalid;
    if (!password) next.password = ru.auth.errors.passwordRequired;
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    setSubmitting(true);
    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    setSubmitting(false);
    if (error) {
      setFormError(authErrorMessage(error));
      setUnconfirmed(error.code === "email_not_confirmed");
    }
  };

  return (
    <AuthLayout title={ru.auth.login.title} subtitle={ru.auth.login.subtitle}>
      <FormCard>
        <GoogleButton label={ru.auth.google.login} redirect={redirect} className="mb-5" />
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

          <Field id="email" label={ru.auth.fields.email} error={errors.email}>
            <TextInput
              id="email"
              type="email"
              autoComplete="email"
              inputMode="email"
              placeholder={ru.auth.fields.emailPlaceholder}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-invalid={!!errors.email}
            />
          </Field>

          <div className="flex flex-col gap-2">
            <Field id="password" label={ru.auth.fields.password} error={errors.password}>
              <PasswordInput
                id="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                aria-invalid={!!errors.password}
              />
            </Field>
            <Link
              to="/forgot-password"
              className="inline-flex min-h-10 items-center self-end text-[14px] font-semibold text-primary hover:underline"
            >
              {ru.auth.login.forgot}
            </Link>
          </div>

          <SubmitButton loading={submitting}>{ru.auth.login.submit}</SubmitButton>

          <p className="text-center text-[15px] text-muted-foreground">
            {ru.auth.login.noAccount}{" "}
            <Link
              to="/register"
              search={redirect ? { redirect } : {}}
              className="font-semibold text-primary hover:underline"
            >
              {ru.auth.login.registerLink}
            </Link>
          </p>
        </form>
      </FormCard>
    </AuthLayout>
  );
}
