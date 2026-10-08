// Contest emails: subject, HTML and plain text in the recipient's language.
// Pure functions over one job from contest_emails_claim() (docs/contests.md, «Письма»).

export type Lang = "ru" | "en";

export type EmailKind =
  | "entry_approved"
  | "entry_rejected"
  | "voting_started"
  | "results"
  | "winner"
  | "contest_announced";

export type EmailJob = {
  id: string;
  kind: EmailKind;
  dedupe_key: string;
  attempts: number;
  to: string;
  name: string | null;
  lang: Lang;
  site_url: string;
  contest: {
    id: string;
    slug: string;
    title: string;
    short_description: string | null;
    prizes: string | null;
    entries_open_at: string | null;
    entries_close_at: string | null;
    voting_open_at: string | null;
    voting_close_at: string | null;
  };
  entry: {
    id: string;
    title: string | null;
    rejection_reason: string | null;
    place: number | null;
    is_audience_award: boolean;
  } | null;
  winners:
    | {
        entry_id: string;
        title: string | null;
        author_name: string | null;
        place: number | null;
        is_audience_award: boolean;
      }[]
    | null;
  unsubscribe_token: string | null;
};

export type RenderedEmail = {
  subject: string;
  html: string;
  text: string;
  /** For news emails: the one-click unsubscribe page. */
  unsubscribeUrl: string | null;
};

const T = {
  ru: {
    hello: (name: string | null) => (name ? `Здравствуйте, ${name}!` : "Здравствуйте!"),
    quote: (s: string) => `«${s}»`,
    untitled: "Без названия",
    footer: "Tourricon — туры по Кыргызстану от местных гидов",
    place: (n: number) => `${n} место`,
    audience: "Приз зрительских симпатий",
    entry_approved: {
      subject: (c: string) => `Ваша работа опубликована — ${c}`,
      lines: (e: string, c: string) => [
        `Ваша работа «${e}» прошла модерацию и опубликована в конкурсе «${c}».`,
        "Поделитесь ссылкой с друзьями — их голоса помогут вам победить.",
      ],
      button: "Посмотреть работу",
    },
    entry_rejected: {
      subject: (c: string) => `Работа не прошла модерацию — ${c}`,
      lines: (e: string, c: string, reason: string | null) => [
        `К сожалению, работа «${e}» не прошла модерацию в конкурсе «${c}».`,
        ...(reason ? [`Причина: ${reason}`] : []),
        "Пока идёт приём работ, вы можете отправить другую фотографию.",
      ],
      button: "Открыть конкурс",
    },
    voting_started: {
      subject: (c: string) => `Голосование началось — ${c}`,
      lines: (e: string, c: string, until: string | null) => [
        `В конкурсе «${c}» началось голосование.`,
        `Позовите друзей голосовать за вашу работу «${e}» — отправьте им ссылку ниже.`,
        ...(until ? [`Голосование продлится до ${until} (время бишкекское).`] : []),
      ],
      button: "Позвать друзей",
    },
    results: {
      subject: (c: string) => `Итоги конкурса «${c}»`,
      intro: (c: string) => `Итоги конкурса «${c}» опубликованы. Победители:`,
      thanks: "Спасибо, что участвовали! До встречи в следующих конкурсах.",
      button: "Смотреть итоги",
    },
    winner: {
      subject: (c: string) => `Вы победили в конкурсе «${c}»!`,
      lines: (e: string, c: string, award: string) => [
        `Поздравляем! Ваша работа «${e}» в конкурсе «${c}»: ${award}.`,
        "Мы свяжемся с вами для вручения приза.",
      ],
      button: "Смотреть итоги",
    },
    contest_announced: {
      subject: (c: string) => `Новый конкурс: ${c}`,
      intro: (c: string) => `На Tourricon новый конкурс — «${c}».`,
      prizes: "Призы:",
      dates: (from: string, to: string) => `Приём работ: ${from} — ${to} (время бишкекское).`,
      button: "Подробнее о конкурсе",
      why: "Вы получили это письмо, потому что подписались на новости о конкурсах Tourricon.",
      unsubscribe: "Отписаться",
    },
  },
  en: {
    hello: (name: string | null) => (name ? `Hello, ${name}!` : "Hello!"),
    quote: (s: string) => `“${s}”`,
    untitled: "Untitled",
    footer: "Tourricon — tours around Kyrgyzstan by local guides",
    place: (n: number) => `${ordinal(n)} place`,
    audience: "Audience award",
    entry_approved: {
      subject: (c: string) => `Your entry is published — ${c}`,
      lines: (e: string, c: string) => [
        `Your entry “${e}” passed moderation and is now published in the “${c}” contest.`,
        "Share the link with friends — their votes will help you win.",
      ],
      button: "View your entry",
    },
    entry_rejected: {
      subject: (c: string) => `Your entry was not approved — ${c}`,
      lines: (e: string, c: string, reason: string | null) => [
        `Unfortunately, your entry “${e}” did not pass moderation in the “${c}” contest.`,
        ...(reason ? [`Reason: ${reason}`] : []),
        "While entries are open, you can send another photo.",
      ],
      button: "Open the contest",
    },
    voting_started: {
      subject: (c: string) => `Voting has started — ${c}`,
      lines: (e: string, c: string, until: string | null) => [
        `Voting has started in the “${c}” contest.`,
        `Ask your friends to vote for your entry “${e}” — send them the link below.`,
        ...(until ? [`Voting runs until ${until} (Bishkek time).`] : []),
      ],
      button: "Invite friends",
    },
    results: {
      subject: (c: string) => `Results of the “${c}” contest`,
      intro: (c: string) => `The results of the “${c}” contest are out. The winners:`,
      thanks: "Thank you for taking part! See you in the next contests.",
      button: "See the results",
    },
    winner: {
      subject: (c: string) => `You won in the “${c}” contest!`,
      lines: (e: string, c: string, award: string) => [
        `Congratulations! Your entry “${e}” in the “${c}” contest: ${award}.`,
        "We will contact you to hand over the prize.",
      ],
      button: "See the results",
    },
    contest_announced: {
      subject: (c: string) => `New contest: ${c}`,
      intro: (c: string) => `There is a new contest on Tourricon — “${c}”.`,
      prizes: "Prizes:",
      dates: (from: string, to: string) => `Entries: ${from} — ${to} (Bishkek time).`,
      button: "About the contest",
      why: "You received this email because you subscribed to news about Tourricon contests.",
      unsubscribe: "Unsubscribe",
    },
  },
} as const;

function ordinal(n: number) {
  const s = n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${n}${s}`;
}

export function escapeHtml(s: string) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** «12 октября, 18:00» / "October 12, 18:00", Bishkek time. */
export function formatDate(lang: Lang, iso: string | null) {
  if (!iso) return null;
  return new Intl.DateTimeFormat(lang === "en" ? "en-GB" : "ru-RU", {
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Bishkek",
  }).format(new Date(iso));
}

export function links(job: EmailJob) {
  const base = job.site_url.replace(/\/+$/, "") + (job.lang === "en" ? "/en" : "");
  const contest = `${base}/contests/${encodeURIComponent(job.contest.slug)}`;
  return {
    contest,
    entry: job.entry ? `${contest}/entries/${job.entry.id}` : contest,
    unsubscribe: job.unsubscribe_token
      ? `${base}/unsubscribe/contests?token=${job.unsubscribe_token}`
      : null,
  };
}

function award(lang: Lang, w: { place: number | null; is_audience_award: boolean }) {
  return w.place ? T[lang].place(w.place) : T[lang].audience;
}

/** Paragraphs (plain strings) and one button → the email. */
function layout(
  lang: Lang,
  subject: string,
  paragraphs: string[],
  list: string[] | null,
  button: { label: string; url: string },
  after: string[],
  unsubscribe: { text: string; label: string; url: string } | null,
): { html: string; text: string } {
  const p = (s: string) =>
    `<p style="margin:0 0 16px;font-size:16px;line-height:1.6;color:#1f2328">${escapeHtml(s)}</p>`;
  const html = `<!doctype html>
<html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:#f7f6f3;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f7f6f3;padding:24px 12px">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #e8e6e1;border-radius:16px">
<tr><td style="padding:24px 28px 8px;font-size:20px;font-weight:700;color:#0f6e74">Tourricon</td></tr>
<tr><td style="padding:8px 28px 8px">
${paragraphs.map(p).join("\n")}
${
  list && list.length
    ? `<ul style="margin:0 0 16px;padding-left:20px;font-size:16px;line-height:1.6;color:#1f2328">${list
        .map((li) => `<li>${escapeHtml(li)}</li>`)
        .join("")}</ul>`
    : ""
}
<p style="margin:8px 0 24px"><a href="${escapeHtml(button.url)}" style="display:inline-block;background:#0f6e74;color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;padding:12px 22px;border-radius:12px">${escapeHtml(button.label)}</a></p>
${after.map(p).join("\n")}
</td></tr>
<tr><td style="padding:16px 28px 24px;border-top:1px solid #e8e6e1;font-size:13px;line-height:1.5;color:#61666b">
${escapeHtml(T[lang].footer)}${
    unsubscribe
      ? `<br>${escapeHtml(unsubscribe.text)} <a href="${escapeHtml(unsubscribe.url)}" style="color:#61666b">${escapeHtml(unsubscribe.label)}</a>`
      : ""
  }
</td></tr>
</table>
</td></tr>
</table>
</body></html>`;
  const text = [
    ...paragraphs,
    ...(list && list.length ? list.map((li) => `— ${li}`) : []),
    `${button.label}: ${button.url}`,
    ...after,
    `—\n${T[lang].footer}`,
    ...(unsubscribe ? [`${unsubscribe.text} ${unsubscribe.label}: ${unsubscribe.url}`] : []),
  ].join("\n\n");
  return { html, text };
}

export function renderEmail(job: EmailJob): RenderedEmail {
  const lang: Lang = job.lang === "en" ? "en" : "ru";
  const t = T[lang];
  const url = links({ ...job, lang });
  const c = job.contest.title;
  const e = job.entry?.title || t.untitled;
  const hello = t.hello(job.name);

  switch (job.kind) {
    case "entry_approved": {
      const subject = t.entry_approved.subject(c);
      return {
        subject,
        ...layout(
          lang,
          subject,
          [hello, ...t.entry_approved.lines(e, c)],
          null,
          { label: t.entry_approved.button, url: url.entry },
          [],
          null,
        ),
        unsubscribeUrl: null,
      };
    }
    case "entry_rejected": {
      const subject = t.entry_rejected.subject(c);
      return {
        subject,
        ...layout(
          lang,
          subject,
          [hello, ...t.entry_rejected.lines(e, c, job.entry?.rejection_reason ?? null)],
          null,
          { label: t.entry_rejected.button, url: url.contest },
          [],
          null,
        ),
        unsubscribeUrl: null,
      };
    }
    case "voting_started": {
      const subject = t.voting_started.subject(c);
      return {
        subject,
        ...layout(
          lang,
          subject,
          [hello, ...t.voting_started.lines(e, c, formatDate(lang, job.contest.voting_close_at))],
          null,
          { label: t.voting_started.button, url: url.entry },
          [],
          null,
        ),
        unsubscribeUrl: null,
      };
    }
    case "results": {
      const subject = t.results.subject(c);
      const winners = (job.winners ?? []).map(
        (w) =>
          `${award(lang, w)}: ${t.quote(w.title || t.untitled)}${w.author_name ? ` — ${w.author_name}` : ""}`,
      );
      return {
        subject,
        ...layout(
          lang,
          subject,
          [hello, t.results.intro(c)],
          winners,
          { label: t.results.button, url: url.contest },
          [t.results.thanks],
          null,
        ),
        unsubscribeUrl: null,
      };
    }
    case "winner": {
      const subject = t.winner.subject(c);
      const prize = job.entry ? award(lang, job.entry) : t.audience;
      return {
        subject,
        ...layout(
          lang,
          subject,
          [hello, ...t.winner.lines(e, c, prize)],
          null,
          { label: t.winner.button, url: url.contest },
          [],
          null,
        ),
        unsubscribeUrl: null,
      };
    }
    case "contest_announced": {
      const subject = t.contest_announced.subject(c);
      const from = formatDate(lang, job.contest.entries_open_at);
      const to = formatDate(lang, job.contest.entries_close_at);
      const prizes = (job.contest.prizes ?? "")
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean);
      return {
        subject,
        ...layout(
          lang,
          subject,
          [
            hello,
            t.contest_announced.intro(c),
            ...(job.contest.short_description ? [job.contest.short_description] : []),
            ...(from && to ? [t.contest_announced.dates(from, to)] : []),
            ...(prizes.length ? [t.contest_announced.prizes] : []),
          ],
          prizes,
          { label: t.contest_announced.button, url: url.contest },
          [],
          url.unsubscribe
            ? {
                text: t.contest_announced.why,
                label: t.contest_announced.unsubscribe,
                url: url.unsubscribe,
              }
            : null,
        ),
        unsubscribeUrl: url.unsubscribe,
      };
    }
  }
}
