// OpenID Connect with Telegram (docs/telegram.md): PKCE, the ID token's
// signature and claims. WebCrypto only, so the same file runs on Supabase
// (Deno) and in the e2e stand-in (Node): no npm dependency.

export type Jwk = JsonWebKey & { kid?: string; alg?: string };

export type IdTokenClaims = {
  iss: string;
  aud: string | string[];
  sub: string;
  iat: number;
  exp: number;
  nonce?: string;
  /** The Telegram user id (the `profile` scope); `sub` is a separate 19-digit OIDC subject. */
  id?: number | string;
  name?: string;
  given_name?: string;
  family_name?: string;
  preferred_username?: string;
  picture?: string;
  phone_number?: string;
  phone_number_verified?: boolean;
};

const enc = new TextEncoder();

export const base64url = (bytes: Uint8Array) => {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

export const fromBase64url = (s: string) => {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4);
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
};

export const randomToken = (bytes = 32) => base64url(crypto.getRandomValues(new Uint8Array(bytes)));

/** PKCE: the verifier the token request carries and the S256 challenge the authorize URL carries. */
export async function pkce() {
  const verifier = randomToken(32);
  const digest = await crypto.subtle.digest("SHA-256", enc.encode(verifier));
  return { verifier, challenge: base64url(new Uint8Array(digest)) };
}

/** Constant-time comparison of two strings (state, nonce, secrets). */
export function timingSafeEqual(a: string, b: string) {
  const x = enc.encode(a);
  const y = enc.encode(b);
  if (x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i]! ^ y[i]!;
  return diff === 0;
}

const ALGS: Record<
  string,
  {
    importParams: AlgorithmIdentifier | RsaHashedImportParams | EcKeyImportParams;
    verifyParams: AlgorithmIdentifier | EcdsaParams;
  }
> = {
  RS256: {
    importParams: { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    verifyParams: { name: "RSASSA-PKCS1-v1_5" },
  },
  ES256: {
    importParams: { name: "ECDSA", namedCurve: "P-256" },
    verifyParams: { name: "ECDSA", hash: "SHA-256" },
  },
};

// A plain field, not a parameter property: Node's type stripping (the e2e stand-in) has no support for those.
export class OidcError extends Error {
  code: string;
  constructor(code: string, message?: string) {
    super(message ?? code);
    this.code = code;
  }
}

/**
 * Verifies a JWS (compact) with one of the JWKS keys and checks the standard
 * claims: issuer, audience, expiry, nonce. Returns the claims.
 */
export async function verifyIdToken(
  token: string,
  keys: Jwk[],
  expect: { issuer: string; audience: string; nonce: string; now?: number },
): Promise<IdTokenClaims> {
  const parts = token.split(".");
  if (parts.length !== 3) throw new OidcError("token_malformed");
  const [h, p, s] = parts as [string, string, string];
  let header: { alg?: string; kid?: string };
  let claims: IdTokenClaims;
  try {
    header = JSON.parse(new TextDecoder().decode(fromBase64url(h)));
    claims = JSON.parse(new TextDecoder().decode(fromBase64url(p)));
  } catch {
    throw new OidcError("token_malformed");
  }
  const alg = header.alg ?? "";
  const spec = ALGS[alg];
  if (!spec) throw new OidcError("token_alg", `unsupported alg ${alg}`);
  const candidates = keys.filter(
    (k) => (!header.kid || k.kid === header.kid) && (!k.alg || k.alg === alg),
  );
  if (!candidates.length) throw new OidcError("token_key", "no key for the token");
  const data = enc.encode(`${h}.${p}`);
  const signature = fromBase64url(s);
  let ok = false;
  for (const jwk of candidates) {
    try {
      const { kid: _kid, alg: _alg, ...material } = jwk;
      const key = await crypto.subtle.importKey("jwk", material, spec.importParams, false, [
        "verify",
      ]);
      ok = await crypto.subtle.verify(spec.verifyParams, key, signature, data);
    } catch {
      ok = false;
    }
    if (ok) break;
  }
  if (!ok) throw new OidcError("token_signature");

  const now = expect.now ?? Math.floor(Date.now() / 1000);
  if (claims.iss !== expect.issuer)
    throw new OidcError("token_issuer", `iss=${String(claims.iss)}`);
  const aud = (Array.isArray(claims.aud) ? claims.aud : [claims.aud]).map((a) => String(a));
  if (!aud.includes(expect.audience)) throw new OidcError("token_audience", `aud=${aud.join(",")}`);
  if (typeof claims.exp !== "number" || claims.exp < now - 60) {
    throw new OidcError("token_expired", `exp=${String(claims.exp)} now=${now}`);
  }
  if (!claims.nonce || !timingSafeEqual(String(claims.nonce), expect.nonce)) {
    throw new OidcError("token_nonce");
  }
  if (!claims.sub) throw new OidcError("token_subject");
  return claims;
}
