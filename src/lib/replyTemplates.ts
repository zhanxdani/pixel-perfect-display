import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { dictionary, formatDate, type SiteLang } from "@/i18n";
import { useRememberedLang } from "@/i18n/cabinet";
import { useAuth } from "@/lib/auth";
import { rpc } from "@/lib/rpc";

/*
 * Reply templates of the organizer for a booking's chat (docs/booking-chat.md,
 * «Шаблоны ответов»; supabase/migrations/20261201180000_cc_reply_templates.sql).
 *
 * Until the organizer changes the list, the starter set comes from the
 * dictionary in the cabinet's language (the remembered one) and is not in the
 * database; the first change saves the whole list as it is after the change
 * (start_reply_templates). Behind the flag reply_templates.
 */

/** Not more than this many templates per organizer (the database checks it too). */
export const REPLY_TEMPLATES_MAX = 30;
export const REPLY_TITLE_MAX = 60;
export const REPLY_BODY_MAX = 2000;

export type ReplyTemplate = {
  /** «starter-N» for the starter set that is not saved yet. */
  id: string;
  title: string;
  body: string;
  lang: SiteLang;
};

export type ReplyTemplateList = {
  /** The list is in the database; false — the starter set from the dictionary. */
  started: boolean;
  templates: ReplyTemplate[];
};

type Answer = {
  started: boolean;
  templates: { id: string; title: string; body: string; lang: string; position: number }[];
};

const asLang = (lang: string): SiteLang => (lang === "en" || lang === "ky" ? lang : "ru");

const keys = { list: (uid: string | null) => ["reply-templates", uid] as const };

export function starterTemplates(lang: SiteLang): ReplyTemplate[] {
  return dictionary(lang).replyTemplates.starter.map((t, i) => ({
    id: `starter-${i}`,
    title: t.title,
    body: t.body,
    lang,
  }));
}

/** The organizer's templates, or the starter set while there are none saved. */
export function useReplyTemplates(enabled = true) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  const lang = useRememberedLang();
  const query = useQuery({
    queryKey: keys.list(uid),
    enabled: enabled && !!uid,
    staleTime: 60_000,
    queryFn: () => rpc<Answer>("my_reply_templates"),
  });
  const data: ReplyTemplateList | undefined = query.data
    ? query.data.started
      ? {
          started: true,
          templates: query.data.templates.map((t) => ({ ...t, lang: asLang(t.lang) })),
        }
      : { started: false, templates: starterTemplates(lang) }
    : undefined;
  return { ...query, data };
}

export type ReplyTemplateEdit =
  | { kind: "save"; id: string | null; title: string; body: string; lang: SiteLang }
  | { kind: "delete"; id: string }
  | { kind: "order"; ids: string[] };

/** The list after an edit: for the first change of the starter set. */
export function applyEdit(list: ReplyTemplate[], edit: ReplyTemplateEdit): ReplyTemplate[] {
  switch (edit.kind) {
    case "save": {
      const item = { id: edit.id ?? "new", title: edit.title, body: edit.body, lang: edit.lang };
      return edit.id ? list.map((t) => (t.id === edit.id ? item : t)) : [...list, item];
    }
    case "delete":
      return list.filter((t) => t.id !== edit.id);
    case "order": {
      const byId = new Map(list.map((t) => [t.id, t]));
      return edit.ids.flatMap((id) => byId.get(id) ?? []);
    }
  }
}

/** A change of the list: through the functions, or the first save of the starter set. */
export function useEditReplyTemplates(list: ReplyTemplateList | undefined) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (edit: ReplyTemplateEdit): Promise<void> => {
      if (!list) return;
      if (!list.started) {
        const items = applyEdit(list.templates, edit).map(({ title, body, lang }) => ({
          title,
          body,
          lang,
        }));
        const saved = await rpc<Answer>("start_reply_templates", { p_templates: items });
        qc.setQueryData(keys.list(uid), saved);
        return;
      }
      switch (edit.kind) {
        case "save":
          await rpc("save_reply_template", {
            p_id: edit.id,
            p_title: edit.title,
            p_body: edit.body,
            p_lang: edit.lang,
          });
          return;
        case "delete":
          await rpc("delete_reply_template", { p_id: edit.id });
          return;
        case "order":
          await rpc("reorder_reply_templates", { p_ids: edit.ids });
          return;
      }
    },
    onSettled: () => qc.invalidateQueries({ queryKey: keys.list(uid) }),
  });
}

/** The data of a booking the placeholders take. */
export type ReplyContext = {
  /** The traveller's name in the booking. */
  name: string;
  tour: string;
  /** The desired date, yyyy-mm-dd. */
  date: string;
  /** The tour's meeting point; none — the placeholder stays for the organizer to fill. */
  meetingPoint: string | null;
  /** The traveller's language (bookings.language). */
  language: SiteLang;
};

/** {имя} {тур} {дата} {точка_сбора}, and the same in English for English templates. */
const PLACEHOLDERS = {
  name: ["{имя}", "{name}"],
  tour: ["{тур}", "{tour}"],
  date: ["{дата}", "{date}"],
  meetingPoint: ["{точка_сбора}", "{meeting_point}"],
} as const;

/**
 * The template's text with the booking's data in place of the placeholders;
 * the date in the template's language. A value the booking lacks leaves its
 * placeholder, so the organizer sees what to fill in.
 */
export function fillTemplate(body: string, ctx: ReplyContext, lang: SiteLang): string {
  const values: Record<keyof typeof PLACEHOLDERS, string> = {
    name: ctx.name.trim(),
    tour: ctx.tour.trim(),
    date: /^\d{4}-\d{2}-\d{2}$/.test(ctx.date)
      ? formatDate(lang, new Date(`${ctx.date}T00:00:00`), { day: "numeric", month: "long" })
      : "",
    meetingPoint: (ctx.meetingPoint ?? "").trim(),
  };
  let text = body;
  for (const key of Object.keys(PLACEHOLDERS) as (keyof typeof PLACEHOLDERS)[]) {
    const value = values[key];
    if (!value) continue;
    for (const token of PLACEHOLDERS[key]) text = text.split(token).join(value);
  }
  return text;
}
