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
import { ResendConfirmationButton } from "@/components/auth/ResendConfirmationButton";
import { supabase } from "@/integrations/supabase/client";
import ru from "@/i18n/ru";
import { cabinetPath, safeRedirect, useAuth } from "@/lib/auth";

export const Route = createFileRoute("/login")({
  validateSearch: (search: Record<string, unknown>): { redirect?: string } => {
    const redirect = safeRedirect(search["redirect"]);
    return redirect ? { redirect } : {};
  },
  head: () => ({
    meta: [
      { title: "Войти — Tourricon" },
      { name: "description", content: ru.pages.login.description },
      { property: "og:title", content: "Войти — Tourricon" },
      { property: "og:description", content: ru.pages.login.description },
    ],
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

  // Signed in (right now, earlier, or via the email confirmation link) —
  // go back where the user came from, or to their cabinet.
  useEffect(() => {
    if (authLoading || !user) return;
    if (redirect) {
      void navigate({ href: redirect, replace: true });
    } else if (profile) {
      void navigate({ to: cabinetPath[profile.role], replace: true });
    } else {
      void navigate({ to: "/", replace: true });
    }
  }, [authLoading, user, profile, redirect, navigate]);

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
              className="self-end text-[14px] font-semibold text-primary hover:underline"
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
