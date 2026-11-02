/** Back from Telegram: /auth/telegram, /en/auth/telegram, /ky/auth/telegram (docs/telegram.md). */
import { Link, useNavigate } from "@tanstack/react-router";
import { AlertTriangle, Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { AuthLayout, FormCard } from "@/components/auth/AuthForm";
import { accountPath } from "@/components/account/paths";
import { routeTo, useLang, useT } from "@/i18n";
import { cabinetPath, isProfileComplete, useAuth } from "@/lib/auth";
import { finishTelegramSignIn, readTelegramReturn, type TelegramReturn } from "@/lib/telegram";

type Stage = "working" | "error";

export function TelegramReturnPage() {
  const dict = useT();
  const lang = useLang();
  const t = dict.auth.telegram;
  const navigate = useNavigate();
  const { loading, user, profile } = useAuth();
  // Read once, before anything strips the fragment.
  const [ret] = useState<TelegramReturn | null>(() =>
    typeof window === "undefined" ? null : readTelegramReturn(window.location.hash),
  );
  const [stage, setStage] = useState<Stage>("working");
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const verified = useRef(false);
  const sent = useRef(false);

  // 1. The fragment: an error, a finished link, or a token hash to exchange.
  useEffect(() => {
    if (!ret || verified.current) return;
    verified.current = true;
    if (typeof window !== "undefined" && window.location.hash) {
      history.replaceState(null, "", window.location.pathname + window.location.search);
    }
    if (ret.error) {
      setError(errorText(ret.error, t));
      setCode(ret.error);
      setStage("error");
      return;
    }
    if (ret.linked) {
      toast.success(t.profile.linkedToast);
      void navigate({ to: accountPath(lang, "profile"), replace: true });
      return;
    }
    if (!ret.tokenHash) {
      setError(t.errors.generic);
      setStage("error");
      return;
    }
    void finishTelegramSignIn(ret.tokenHash).then((ok) => {
      if (!ok) {
        setError(t.errors.expired);
        setCode("verify");
        setStage("error");
      }
    });
  }, [ret, navigate, lang, t]);

  // 2. Signed in: where to.
  useEffect(() => {
    if (!ret || ret.error || ret.linked || sent.current || loading || !user || !profile) return;
    sent.current = true;
    const next = ret.next;
    const after =
      ret.role === "organizer" && !profile.organizer_id
        ? "/organizer/onboarding"
        : (next ?? cabinetPath(profile, lang));
    if (!isProfileComplete(profile)) {
      void navigate({
        to: accountPath(lang, "complete"),
        search: { next: after },
        replace: true,
      });
      return;
    }
    void navigate({ href: after, replace: true });
  }, [ret, loading, user, profile, navigate, lang]);

  if (stage === "error") {
    return (
      <AuthLayout title={t.errorTitle}>
        <FormCard className="flex flex-col gap-5">
          <span className="flex h-12 w-12 items-center justify-center rounded-[12px] bg-destructive/10 text-destructive">
            <AlertTriangle className="h-6 w-6" />
          </span>
          <p role="alert" className="text-[17px] text-foreground">
            {error}
          </p>
          {code ? (
            <p className="text-[13px] text-muted-foreground">
              {t.errorCode}: <code>{code}</code>
            </p>
          ) : null}
          <Link
            to={routeTo(lang, "/login")}
            className="inline-flex h-12 items-center justify-center rounded-[12px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
          >
            {t.retry}
          </Link>
        </FormCard>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title={t.returning}>
      <FormCard>
        <div className="flex items-center gap-3 text-[15px] text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          {t.returning}
        </div>
      </FormCard>
    </AuthLayout>
  );
}

function errorText(code: string, t: ReturnType<typeof useT>["auth"]["telegram"]) {
  switch (code) {
    case "cancelled":
      return t.cancelled;
    case "expired":
    case "verify":
      return t.errors.expired;
    case "other_account":
      return t.errors.otherAccount;
    case "not_configured":
      return t.notConfigured;
    default:
      return t.errors.generic;
  }
}
