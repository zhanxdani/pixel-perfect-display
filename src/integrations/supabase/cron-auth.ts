/**
 * For a server route a scheduler calls: `Authorization: Bearer <CRON_SECRET>`.
 * CRON_SECRET_PREVIOUS is accepted too, so the secret can be rotated without a
 * gap. The LOVABLE_* names are the same variables on the old hosting: read
 * until the site has moved (docs/deploy.md, «Переменные»).
 */
export async function authenticateCronRequest(request: Request): Promise<Response | null> {
  const currentSecret = process.env["CRON_SECRET"] || process.env["LOVABLE_CRON_SECRET"];
  const previousSecret =
    process.env["CRON_SECRET_PREVIOUS"] || process.env["LOVABLE_CRON_SECRET_PREVIOUS"];

  if (!currentSecret) {
    return new Response("Server configuration error", { status: 500 });
  }

  const match = /^Bearer ([^\s,]+)$/.exec(request.headers.get("authorization") ?? "");
  const token = match?.[1];
  if (!token) {
    return new Response("Unauthorized", { status: 401 });
  }

  const { createHash, timingSafeEqual } = await import("node:crypto");
  const digest = (value: string) => createHash("sha256").update(value, "utf8").digest();
  const providedDigest = digest(token);
  const currentMatches = timingSafeEqual(providedDigest, digest(currentSecret));
  const previousMatches = timingSafeEqual(providedDigest, digest(previousSecret ?? currentSecret));

  if (!currentMatches && !previousMatches) {
    return new Response("Unauthorized", { status: 401 });
  }

  return null;
}
