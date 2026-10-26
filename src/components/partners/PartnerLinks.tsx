import { Globe, Instagram, Send } from "lucide-react";
import { useT } from "@/i18n";
import type { Partner } from "@/lib/partners";
import { cn } from "@/lib/utils";

/**
 * The partner's website, Instagram and Telegram, each in a new tab. The
 * database only keeps http(s) websites, instagram.com and t.me links.
 */
export function PartnerLinks({
  partner: p,
  size = "md",
  className,
}: {
  partner: Pick<Partner, "website_url" | "instagram_url" | "telegram_url">;
  size?: "sm" | "md";
  className?: string;
}) {
  const t = useT().partners;
  const links = [
    { href: p.website_url, label: t.website, icon: Globe },
    { href: p.instagram_url, label: t.instagram, icon: Instagram },
    { href: p.telegram_url, label: t.telegram, icon: Send },
  ].filter((l): l is typeof l & { href: string } => !!l.href);
  if (links.length === 0) return null;
  return (
    <ul aria-label={t.linksLabel} className={cn("flex flex-wrap gap-2", className)}>
      {links.map(({ href, label, icon: Icon }) => (
        <li key={label}>
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className={cn(
              "inline-flex items-center gap-2 rounded-[10px] border border-border bg-card font-semibold text-foreground transition-colors duration-150 hover:border-primary/40 hover:text-primary",
              size === "sm" ? "h-9 px-3 text-[14px]" : "h-11 px-4 text-[15px]",
            )}
          >
            <Icon className="h-4 w-4 shrink-0" />
            {label}
          </a>
        </li>
      ))}
    </ul>
  );
}
