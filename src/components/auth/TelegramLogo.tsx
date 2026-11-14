/** The plane of Telegram's logo, drawn in a 24×24 box. */
export const TELEGRAM_PLANE_PATH =
  "M5.4 11.6l11.3-4.4c.5-.2 1 .1.8.9l-1.9 9c-.1.6-.5.8-1 .5l-2.9-2.1-1.4 1.3c-.2.2-.3.3-.6.3l.2-2.9 5.3-4.8c.2-.2 0-.3-.3-.1l-6.6 4.1-2.8-.9c-.6-.2-.6-.6.1-.9z";

export const TELEGRAM_BLUE = "#27A7E7";

/** Telegram's paper plane in its blue. */
export function TelegramLogo({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="12" fill={TELEGRAM_BLUE} />
      <path fill="#fff" d={TELEGRAM_PLANE_PATH} />
    </svg>
  );
}
