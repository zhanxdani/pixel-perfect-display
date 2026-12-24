import { Link } from "@tanstack/react-router";
import { ChevronDown, FileText, Languages, Loader2, Pencil } from "lucide-react";
import { useState } from "react";
import staffTexts from "@/i18n/staffTexts";
import { fillTemplate, useReplyTemplates, type ReplyContext } from "@/lib/replyTemplates";
import { cn } from "@/lib/utils";

const t = staffTexts.replyTemplates;

/*
 * «Шаблоны» above the input of a booking's chat, for the organizer
 * (docs/booking-chat.md, «Шаблоны ответов»): the list opens in place, a click
 * puts the template into the input with the booking's data — it is not sent.
 * Templates in the traveller's language come first; when some are in another
 * one, «Турист пишет по-английски» says so. Russian, like the cabinet.
 */
export function ReplyTemplatesTools({
  context,
  insert,
}: {
  context: ReplyContext;
  insert: (text: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const list = useReplyTemplates(open);
  const templates = [...(list.data?.templates ?? [])].sort(
    (a, b) => Number(b.lang === context.language) - Number(a.lang === context.language),
  );
  const otherLang = templates.some((x) => x.lang !== context.language);

  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls="reply-templates"
        data-testid="reply-templates-open"
        className="inline-flex h-9 items-center gap-1.5 self-start rounded-full border border-border bg-card px-3 text-[14px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary"
      >
        <FileText className="h-4 w-4 text-primary" aria-hidden />
        {t.button}
        <ChevronDown
          className={cn("h-4 w-4 transition-transform duration-150", open && "rotate-180")}
          aria-hidden
        />
      </button>
      {open ? (
        <div
          id="reply-templates"
          data-testid="reply-templates"
          className="flex max-h-64 flex-col gap-2 overflow-y-auto rounded-[14px] border border-border bg-card p-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 px-2 pt-1">
            <p className="text-[13px] font-semibold text-muted-foreground">{t.menuTitle}</p>
            <Link
              to="/organizer/templates"
              data-testid="reply-templates-edit"
              className="inline-flex items-center gap-1 text-[13px] font-semibold text-primary hover:underline"
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden />
              {t.edit}
            </Link>
          </div>
          {otherLang ? (
            <p
              role="note"
              data-testid="reply-templates-lang"
              className="mx-2 flex items-center gap-1.5 rounded-[10px] bg-warning/10 px-2.5 py-1.5 text-[13px] text-foreground"
            >
              <Languages className="h-4 w-4 shrink-0 text-warning" aria-hidden />
              {t.touristWrites[context.language]}
            </p>
          ) : null}
          {list.isPending ? (
            <div className="flex justify-center p-3">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : list.isError ? (
            <p className="px-2 pb-1 text-[14px] text-destructive">{t.loadError}</p>
          ) : templates.length === 0 ? (
            <p className="px-2 pb-1 text-[14px] text-muted-foreground">{t.empty}</p>
          ) : (
            <ul className="flex flex-col">
              {templates.map((x) => {
                const text = fillTemplate(x.body, context, x.lang);
                return (
                  <li key={x.id}>
                    <button
                      type="button"
                      data-testid="reply-template"
                      onClick={() => {
                        insert(text);
                        setOpen(false);
                      }}
                      className="flex w-full flex-col gap-0.5 rounded-[10px] px-2 py-2 text-left transition-colors duration-150 hover:bg-secondary"
                    >
                      <span className="flex items-center gap-2 text-[14px] font-semibold text-foreground">
                        {x.title}
                        {x.lang !== context.language ? (
                          <span
                            title={t.page.langNames[x.lang]}
                            className="rounded-full bg-secondary px-1.5 py-px text-[11px] font-bold text-muted-foreground"
                          >
                            {t.langShort[x.lang]}
                          </span>
                        ) : null}
                      </span>
                      <span className="line-clamp-1 text-[13px] text-muted-foreground">{text}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="px-2 pb-1 text-[12px] text-muted-foreground">{t.insertHint}</p>
        </div>
      ) : null}
    </div>
  );
}
