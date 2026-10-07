/** Password reset request (/forgot-password, /en/forgot-password). */
import { Link } from "@tanstack/react-router";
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
import { localePath, useLang, useT } from "@/i18n";
import { emailRedirectUrl } from "@/lib/auth";

export function ForgotPasswordPage() {
  const dict = useT();
  const lang = useLang();
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!isEmail(email)) {
      setError(dict.auth.errors.emailInvalid);
      return;
    }
    setError(null);
    setSubmitting(true);
    const cleanEmail = email.trim();
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
      redirectTo: emailRedirectUrl(localePath(lang, "/reset-password")),
    });
    setSubmitting(false);
    if (resetError) {
      setFormError(authErrorMessage(resetError, dict));
      return;
    }
    setSentTo(cleanEmail);
  };

  if (sentTo) {
    const [before, after] = dict.auth.forgot.sentText.split("{email}");
    return (
      <AuthLayout title={dict.auth.forgot.sentTitle}>
        <FormCard className="flex flex-col gap-5">
          <span className="flex h-12 w-12 items-center justify-center rounded-[12px] bg-secondary text-primary">
            <MailCheck className="h-6 w-6" />
          </span>
          <p className="text-[17px] text-foreground">
            {before}
            <span className="font-semibold">{sentTo}</span>
            {after}
          </p>
          <p className="text-[15px] text-muted-foreground">{dict.auth.checkEmail.hint}</p>
          <Link
            to={lang === "en" ? "/en/login" : "/login"}
            className="inline-flex h-12 items-center justify-center rounded-[12px] border border-border bg-card px-5 text-[15px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary"
          >
            {dict.auth.forgot.back}
          </Link>
        </FormCard>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title={dict.auth.forgot.title} subtitle={dict.auth.forgot.subtitle}>
      <FormCard>
        <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
          {formError ? <FormAlert>{formError}</FormAlert> : null}
          <Field id="email" label={dict.auth.fields.email} error={error ?? undefined}>
            <TextInput
              id="email"
              type="email"
              autoComplete="email"
              inputMode="email"
              placeholder={dict.auth.fields.emailPlaceholder}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-invalid={!!error}
            />
          </Field>
          <SubmitButton loading={submitting}>{dict.auth.forgot.submit}</SubmitButton>
          <Link
            to={lang === "en" ? "/en/login" : "/login"}
            className="inline-flex min-h-11 items-center justify-center text-[15px] font-semibold text-primary hover:underline"
          >
            {dict.auth.forgot.back}
          </Link>
        </form>
      </FormCard>
    </AuthLayout>
  );
}
