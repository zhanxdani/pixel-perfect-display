// eSIM emails: subject, HTML and plain text. Pure functions over one job from
// esim_emails_claim() (docs/extra.md, «eSIM Travel»). The customer's emails
// link to «Мои eSIM» and never carry the installation data; the team's
// emails are in Russian and link to the admin panel.

export type Lang = "ru" | "en" | "ky";

export type EsimEmailKind =
  | "order_ready"
  | "order_failed"
  | "admin_new_order"
  | "admin_refund_due"
  | "admin_hold"
  | "admin_low_balance"
  | "admin_paused"
  | "admin_unknown_status"
  | "admin_errors";

export type EsimEmailJob = {
  id: string;
  kind: EsimEmailKind;
  dedupe_key: string;
  to: string;
  lang: Lang;
  order_id: string | null;
  site_url: string;
  data: {
    number?: number;
    package?: string;
    price_usd?: number | string;
    email?: string | null;
    reason?: string;
    status?: string | null;
    error?: string | null;
    cost?: string | null;
    available_usd?: number | string;
    threshold_usd?: number | string;
  };
};

export type RenderedEmail = { subject: string; html: string; text: string };

export function escapeHtml(s: string) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const usd = (v: number | string | undefined) => (v === undefined || v === null ? "—" : `$${v}`);

const CUSTOMER = {
  ru: {
    footer: "Tourricon — туры по Кыргызстану от местных гидов",
    order_ready: {
      subject: (n: number) => `Ваша eSIM готова — заказ №${n}`,
      lines: (pkg: string) => [
        `eSIM «${pkg}» готова.`,
        "QR-код и инструкция по установке — в разделе «Мои eSIM». Установите eSIM до поездки, пока есть Wi-Fi.",
      ],
      button: "Открыть «Мои eSIM»",
    },
    order_failed: {
      subject: (n: number) => `Не удалось выпустить eSIM — заказ №${n}`,
      lines: (pkg: string) => [
        `К сожалению, eSIM «${pkg}» выпустить не удалось.`,
        "Мы вернём вам деньги и напишем, когда возврат будет сделан. Можно выбрать другой пакет.",
      ],
      button: "Мои eSIM",
    },
  },
  en: {
    footer: "Tourricon — tours in Kyrgyzstan by local guides",
    order_ready: {
      subject: (n: number) => `Your eSIM is ready — order #${n}`,
      lines: (pkg: string) => [
        `Your eSIM “${pkg}” is ready.`,
        "The QR code and how to install it are in “My eSIMs”. Install the eSIM before your trip, while you have Wi-Fi.",
      ],
      button: "Open “My eSIMs”",
    },
    order_failed: {
      subject: (n: number) => `We could not issue your eSIM — order #${n}`,
      lines: (pkg: string) => [
        `Sorry, we could not issue the eSIM “${pkg}”.`,
        "We will refund your payment and let you know when it is done. You can choose another package.",
      ],
      button: "My eSIMs",
    },
  },
  ky: {
    footer: "Tourricon — жергиликтүү гиддерден Кыргызстан боюнча турлар",
    order_ready: {
      subject: (n: number) => `eSIM даяр — №${n} буйрутма`,
      lines: (pkg: string) => [
        `«${pkg}» eSIM даяр.`,
        "QR-код жана орнотуу боюнча көрсөтмө «Менин eSIM» бөлүмүндө. eSIMди сапарга чейин, Wi-Fi бар кезде орнотуп алыңыз.",
      ],
      button: "«Менин eSIM» ачуу",
    },
    order_failed: {
      subject: (n: number) => `eSIM чыгаруу мүмкүн болбоду — №${n} буйрутма`,
      lines: (pkg: string) => [
        `Тилекке каршы, «${pkg}» eSIM чыгаруу мүмкүн болбоду.`,
        "Акчаңызды кайтарып беребиз жана кайтарылганда жазабыз. Башка пакет тандасаңыз болот.",
      ],
      button: "Менин eSIM",
    },
  },
} as const;

/** Why TransitPay stopped (esim_pause), for the team. */
const PAUSE: Record<string, string> = {
  unauthorized:
    "TransitPay не принял ключ API (401): ключ неверный, отозван или заменён в консоли.",
  forbidden: "TransitPay ответил 403: eSIM не включена для компании.",
  not_set_up: "TransitPay ответил 404: аккаунт ещё не настроен для eSIM.",
  not_configured:
    "Нет секрета TRANSITPAY_API_KEY или ESIM_DATA_KEY (или ESIM_DATA_KEY короче 32 символов).",
};

/** Why an order waits (hold_reason), for the team. */
const HOLD: Record<string, string> = {
  insufficient_balance:
    "На балансе TransitPay не хватает денег. Пополните баланс в консоли TransitPay и нажмите «Отправить снова».",
  price_increased:
    "Пакет стал дороже, чем заплатил покупатель. «Отправить снова» — купить по новой цене; «Отменить» — вернуть деньги.",
  currency_mismatch: "Валюта пакета не совпадает с валютой аккаунта. Нужно написать в TransitPay.",
  idempotency_conflict:
    "У TransitPay уже есть заказ с этим номером на другой пакет. Нужно написать в TransitPay.",
  package_not_found: "TransitPay не нашёл пакет (404).",
  not_found: "TransitPay ответил 404: пакет не найден или аккаунт не настроен.",
};

function layout(
  lang: Lang,
  subject: string,
  paragraphs: string[],
  button: { label: string; url: string },
  footer: string,
) {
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
<p style="margin:8px 0 24px"><a href="${escapeHtml(button.url)}" style="display:inline-block;background:#0f6e74;color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;padding:12px 22px;border-radius:12px">${escapeHtml(button.label)}</a></p>
</td></tr>
<tr><td style="padding:16px 28px 24px;border-top:1px solid #e8e6e1;font-size:13px;line-height:1.5;color:#61666b">${escapeHtml(footer)}</td></tr>
</table>
</td></tr>
</table>
</body></html>`;
  const text = [...paragraphs, `${button.label}: ${button.url}`, "", footer].join("\n\n");
  return { html, text };
}

/** «Мои eSIM» in the customer's language. */
export function myEsimsUrl(siteUrl: string, lang: Lang) {
  return `${siteUrl.replace(/\/+$/, "")}${lang === "ru" ? "" : `/${lang}`}/account/esim`;
}

export function renderEmail(job: EsimEmailJob): RenderedEmail {
  const d = job.data;
  const n = d.number ?? 0;
  const pkg = d.package ?? "eSIM";

  if (job.kind === "order_ready" || job.kind === "order_failed") {
    const t = CUSTOMER[job.lang] ?? CUSTOMER.ru;
    const k = t[job.kind];
    const subject = k.subject(n);
    return {
      subject,
      ...layout(
        job.lang,
        subject,
        [...k.lines(pkg)],
        { label: k.button, url: myEsimsUrl(job.site_url, job.lang) },
        t.footer,
      ),
    };
  }

  const admin = {
    label: "Открыть eSIM в админке",
    url: `${job.site_url.replace(/\/+$/, "")}/admin/esim`,
  };
  const order = `Заказ №${n}: «${pkg}», ${usd(d.price_usd)}${d.email ? `, ${d.email}` : ""}.`;
  let subject: string;
  let lines: string[];
  switch (job.kind) {
    case "admin_new_order":
      subject = `Новый заказ eSIM №${n} — проверьте оплату`;
      lines = [order, "Когда деньги придут, отметьте заказ оплаченным — eSIM закажется сама."];
      break;
    case "admin_refund_due":
      subject = `Верните деньги: заказ eSIM №${n} не выполнен`;
      lines = [
        order,
        d.reason === "package_unavailable"
          ? "Пакет больше не продаётся, eSIM не куплена."
          : "TransitPay не смог выпустить eSIM, резерв вернулся на баланс.",
        "Верните деньги покупателю и отметьте «Деньги возвращены».",
      ];
      break;
    case "admin_hold":
      subject = `Заказ eSIM №${n} ждёт решения`;
      lines = [order, HOLD[d.reason ?? ""] ?? `TransitPay отказал: ${d.reason ?? "без кода"}.`];
      break;
    case "admin_low_balance":
      subject = `Баланс TransitPay: ${usd(d.available_usd)} — пора пополнить`;
      lines = [
        `Доступно ${usd(d.available_usd)}, порог — ${usd(d.threshold_usd)}.`,
        "Пополните баланс в консоли TransitPay, иначе новые заказы будут ждать.",
      ];
      break;
    case "admin_paused":
      subject = "eSIM: запросы к TransitPay остановлены";
      lines = [
        PAUSE[d.reason ?? ""] ?? `Причина: ${d.reason ?? "неизвестна"}.`,
        "Заказы ждут. Исправьте причину и нажмите «Возобновить» в админке.",
      ];
      break;
    case "admin_unknown_status":
      subject = `eSIM №${n}: незнакомый статус TransitPay`;
      lines = [
        order,
        `TransitPay вернул статус «${d.status ?? "пусто"}». Заказ считается «в работе», опрос продолжается.`,
      ];
      break;
    case "admin_errors":
    default:
      subject = `eSIM №${n}: TransitPay не отвечает`;
      lines = [
        order,
        `Пять ошибок подряд (${d.error ?? "без кода"}). Повторы продолжаются с растущими паузами.`,
      ];
      break;
  }
  return { subject, ...layout("ru", subject, lines, admin, CUSTOMER.ru.footer) };
}
