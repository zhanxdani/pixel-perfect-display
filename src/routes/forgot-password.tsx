import { createFileRoute, Link } from "@tanstack/react-router";
import { MailCheck } from "lucide-react";
import { useState, type FormEvent } from "react";
import {
  AuthLayout,
  Field,
  FormAlert,
  FormCard,
  SubmitButton,
  TextInput,
  authErrorMessage,
  isEmail,
} from "@/components/auth/AuthForm";
import { supabase } from "@/integrations/supabase/client";
import ru from "@/i18n/ru";
import { emailRedirectUrl } from "@/lib/auth";

export const Route = createFileRoute("/forgot-password")({
  head: () => ({
    meta: [
      { title: "Восстановление пароля — Tourricon" },
      { name: "description", content: ru.auth.forgot.subtitle },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ForgotPasswordPage,
});

function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!isEmail(email)) {
      setError(ru.auth.errors.emailInvalid);
      return;
    }
    setError(null);
    setSubmitting(true);
    const cleanEmail = email.trim();
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
      redirectTo: emailRedirectUrl("/reset-password"),
    });
    setSubmitting(false);
    if (resetError) {
      setFormError(authErrorMessage(resetError));
      return;
    }
    setSentTo(cleanEmail);
  };

  if (sentTo) {
    const [before, after] = ru.auth.forgot.sentText.split("{email}");
    return (
      <AuthLayout title={ru.auth.forgot.sentTitle}>
        <FormCard className="flex flex-col gap-5">
          <span className="flex h-12 w-12 items-center justify-center rounded-[12px] bg-secondary text-primary">
            <MailCheck className="h-6 w-6" />
          </span>
          <p className="text-[17px] text-foreground">
            {before}
            <span className="font-semibold">{sentTo}</span>
            {after}
          </p>
          <p className="text-[15px] text-muted-foreground">{ru.auth.checkEmail.hint}</p>
          <Link
            to="/login"
            className="inline-flex h-12 items-center justify-center rounded-[12px] border border-border bg-card px-5 text-[15px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary"
          >
            {ru.auth.forgot.back}
          </Link>
        </FormCard>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title={ru.auth.forgot.title} subtitle={ru.auth.forgot.subtitle}>
      <FormCard>
        <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
          {formError ? <FormAlert>{formError}</FormAlert> : null}
          <Field id="email" label={ru.auth.fields.email} error={error ?? undefined}>
            <TextInput
              id="email"
              type="email"
              autoComplete="email"
              inputMode="email"
              placeholder={ru.auth.fields.emailPlaceholder}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-invalid={!!error}
            />
          </Field>
          <SubmitButton loading={submitting}>{ru.auth.forgot.submit}</SubmitButton>
          <Link
            to="/login"
            className="inline-flex min-h-11 items-center justify-center text-[15px] font-semibold text-primary hover:underline"
          >
            {ru.auth.forgot.back}
          </Link>
        </form>
      </FormCard>
    </AuthLayout>
  );
}
