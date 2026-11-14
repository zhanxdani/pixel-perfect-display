/** Back from Google on the site's own address: /auth/google (src/lib/oauth.ts). */
import { Link, useNavigate } from "@tanstack/react-router";
import { AlertTriangle, Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { AuthLayout, FormCard } from "@/components/auth/AuthForm";
import { oauthTarget } from "@/components/auth/OAuthReturn";
import { dictionary, routeTo, type SiteLang } from "@/i18n";
import { useAuth } from "@/lib/auth";
import {
  clearOAuthIntent,
  finishGoogleSignIn,
  readGoogleReturn,
  readOAuthIntent,
  type OAuthIntent,
} from "@/lib/oauth";

export function GoogleReturnPage() {
  const navigate = useNavigate();
  const { loading, user, profile } = useAuth();
  // The language of the page the sign-in started on; known once the intent is read.
  const [lang, setLang] = useState<SiteLang>("ru");
  const [error, setError] = useState<string | null>(null);
  const intent = useRef<OAuthIntent | null>(null);
  const started = useRef(false);
  const sent = useRef(false);
  const t = dictionary(lang).auth.google;

  // 1. The fragment: a refusal, or an ID token to exchange for a session.
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const ret = readGoogleReturn(window.location.hash);
    // The token does not stay in the address bar or the history.
    if (window.location.hash) history.replaceState(null, "", window.location.pathname);
    const saved = readOAuthIntent();
    intent.current = saved;
    const texts = dictionary(saved?.lang ?? "ru").auth.google;
    if (saved?.lang) setLang(saved.lang);
    const fail = (text: string) => {
      clearOAuthIntent();
      setError(text);
    };
    if (ret.error) {
      fail(ret.error === "access_denied" ? texts.cancelled : texts.failed);
      return;
    }
    // The answer must belong to the sign-in this browser started.
    if (!ret.idToken || !saved?.nonce || !saved.state || ret.state !== saved.state) {
      fail(texts.failed);
      return;
    }
    void finishGoogleSignIn(ret.idToken, saved.nonce).then((ok) => {
      if (!ok) fail(texts.failed);
    });
  }, []);

  // 2. Signed in: where to.
  useEffect(() => {
    if (error || sent.current || loading || !user || !profile || !started.current) return;
    sent.current = true;
    const saved = intent.current;
    clearOAuthIntent();
    void navigate({ href: oauthTarget(saved, profile), replace: true });
  }, [error, loading, user, profile, navigate]);

  if (error) {
    return (
      <AuthLayout title={t.errorTitle}>
        <FormCard className="flex flex-col gap-5">
          <span className="flex h-12 w-12 items-center justify-center rounded-[12px] bg-destructive/10 text-destructive">
            <AlertTriangle className="h-6 w-6" />
          </span>
          <p role="alert" className="text-[17px] text-foreground">
            {error}
          </p>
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
