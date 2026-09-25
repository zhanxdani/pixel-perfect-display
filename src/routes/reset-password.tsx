import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import {
  AuthLayout,
  Field,
  FormAlert,
  FormCard,
  PasswordInput,
  SubmitButton,
  authErrorMessage,
} from "@/components/auth/AuthForm";
import { supabase } from "@/integrations/supabase/client";
import ru from "@/i18n/ru";
import { cabinetPath, useAuth } from "@/lib/auth";

export const Route = createFileRoute("/reset-password")({
  head: () => ({
    meta: [
      { title: "Новый пароль — Tourricon" },
      { name: "description", content: ru.auth.reset.subtitle },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ResetPasswordPage,
});

/** How long to wait for the recovery link's session to be picked up from the URL. */
const LINK_GRACE_MS = 1500;

function ResetPasswordPage() {
  const navigate = useNavigate();
  const { user, profile, loading } = useAuth();
  const [graceOver, setGraceOver] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setGraceOver(true), LINK_GRACE_MS);
    return () => clearTimeout(t);
  }, []);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (password.length < 8) {
      setError(ru.auth.errors.passwordShort);
      return;
    }
    setError(null);
    setSubmitting(true);
    const { error: updateError } = await supabase.auth.updateUser({ password });
    setSubmitting(false);
    if (updateError) {
      setFormError(authErrorMessage(updateError));
      return;
    }
    setDone(true);
    setTimeout(() => {
      void navigate({ to: profile ? cabinetPath[profile.role] : "/", replace: true });
    }, 1200);
  };

  if (!user) {
    if (loading || !graceOver) {
      return (
        <AuthLayout title={ru.auth.reset.title}>
          <div className="flex items-center gap-3 text-[15px] text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            {ru.auth.guard.checking}
          </div>
        </AuthLayout>
      );
    }
    return (
      <AuthLayout title={ru.auth.reset.invalidTitle} subtitle={ru.auth.reset.invalidText}>
        <Link
          to="/forgot-password"
          className="inline-flex h-12 items-center justify-center rounded-[12px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
        >
          {ru.auth.reset.requestNew}
        </Link>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title={ru.auth.reset.title} subtitle={ru.auth.reset.subtitle}>
      <FormCard>
        <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
          {formError ? <FormAlert>{formError}</FormAlert> : null}
          {done ? <FormAlert tone="success">{ru.auth.reset.done}</FormAlert> : null}
          <Field
            id="password"
            label={ru.auth.fields.newPassword}
            error={error ?? undefined}
            hint={ru.auth.fields.passwordHint}
          >
            <PasswordInput
              id="password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              minLength={8}
              aria-invalid={!!error}
            />
          </Field>
          <SubmitButton loading={submitting} disabled={done}>
            {ru.auth.reset.submit}
          </SubmitButton>
        </form>
      </FormCard>
    </AuthLayout>
  );
}
