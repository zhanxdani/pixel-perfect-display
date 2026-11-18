import { MessageCircle } from "lucide-react";
import type { Dict } from "@/i18n";

/**
 * The company phone in «Контакты» (/about, /investors) with the line people
 * should actually use: a WhatsApp chat with the same number.
 */
export function ContactPhone({ contacts: c }: { contacts: Dict["about"]["contacts"] }) {
  return (
    <>
      <a
        href={`tel:${c.phone.replace(/\s/g, "")}`}
        className="font-bold text-foreground hover:text-primary"
      >
        {c.phone}
      </a>
      <a
        href={`https://wa.me/${c.whatsapp}`}
        target="_blank"
        rel="noopener noreferrer"
        data-testid="contact-whatsapp"
        className="mt-1 flex items-center gap-1.5 text-[13px] font-semibold text-primary hover:underline"
      >
        <MessageCircle className="h-3.5 w-3.5 shrink-0" />
        {c.whatsappCta}
      </a>
    </>
  );
}
