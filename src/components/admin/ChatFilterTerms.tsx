import { Loader2, Plus, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { errorCode } from "@/lib/errors";
import {
  CHAT_FILTER_CATEGORIES as CATEGORIES,
  useChatFilterTerms,
  useDeleteChatFilterTerm,
  useSaveChatFilterTerm,
  type ChatFilterCategory,
  type ChatFilterMode,
  type ChatFilterTerm,
} from "@/lib/chatReports";
import { cn } from "@/lib/utils";

/*
 * «Список слов» on /admin/chat (docs/chat-safety.md, шаг 3): the words the
 * automatic filter looks for, kept by the team. «Блокировать» — the message
 * is not sent; «Сигнал» — it is sent, the team is told when there are many.
 * A word is matched whole; with «*» at the end, every word it begins.
 * A change works at once, for every chat.
 */

const MODES: Record<ChatFilterMode, string> = {
  block: "Блокировать",
  signal: "Только сигнал",
};

const field =
  "h-11 lg:h-10 rounded-[10px] border border-input bg-card px-3 text-[15px] text-foreground focus-visible:border-primary focus-visible:outline-none";

const errorText = (e: unknown) => {
  switch (errorCode(e)) {
    case "chat_filter_duplicate":
      return "Такое слово уже есть в списке";
    case "chat_filter_invalid_term":
      return "Слово — от 2 до 60 знаков, звёздочка только в конце";
    default:
      return "Не получилось. Попробуйте ещё раз.";
  }
};

export function ChatFilterTerms() {
  const terms = useChatFilterTerms();
  const save = useSaveChatFilterTerm();
  const [term, setTerm] = useState("");
  const [mode, setMode] = useState<ChatFilterMode>("block");
  const [category, setCategory] = useState<ChatFilterCategory>("drugs");
  const [note, setNote] = useState("");
  const list = terms.data ?? [];

  const add = (e: FormEvent) => {
    e.preventDefault();
    if (!term.trim()) return;
    save.mutate(
      { id: null, term, mode, category, active: true, note: note.trim() || null },
      {
        onSuccess: () => {
          toast.success("Слово добавлено");
          setTerm("");
          setNote("");
        },
        onError: (err) => toast.error(errorText(err)),
      },
    );
  };

  return (
    <section className="flex flex-col gap-4" data-testid="chat-filter-terms">
      <p className="text-[14px] text-muted-foreground">
        Слово ищется целиком в любом регистре, с латинскими буквами вместо похожих русских и по
        буквам («к.о.к.а.и.н»). Со звёздочкой в конце — все слова, которые так начинаются: «кокаин*»
        найдёт и «кокаина». Двусмысленные слова («фен», «соль», «трава») лучше не добавлять или
        ставить «Только сигнал».
      </p>
      <form
        onSubmit={add}
        className="flex flex-col gap-2 rounded-[16px] border border-border bg-card p-4 md:flex-row md:items-end"
      >
        <label className="flex flex-1 flex-col gap-1 text-[14px] font-semibold">
          Слово
          <input
            value={term}
            maxLength={60}
            onChange={(e) => setTerm(e.target.value)}
            placeholder="например, обрез*"
            className={field}
          />
        </label>
        <label className="flex flex-col gap-1 text-[14px] font-semibold">
          Что делать
          <select
            aria-label="Что делать"
            value={mode}
            onChange={(e) => setMode(e.target.value as ChatFilterMode)}
            className={field}
          >
            {Object.entries(MODES).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-[14px] font-semibold">
          Категория
          <select
            aria-label="Категория"
            value={category}
            onChange={(e) => setCategory(e.target.value as ChatFilterCategory)}
            className={field}
          >
            {Object.entries(CATEGORIES).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-1 flex-col gap-1 text-[14px] font-semibold">
          Заметка
          <input
            value={note}
            maxLength={300}
            onChange={(e) => setNote(e.target.value)}
            className={field}
          />
        </label>
        <button
          type="submit"
          disabled={save.isPending || !term.trim()}
          className="inline-flex h-11 lg:h-10 items-center justify-center gap-2 rounded-[12px] bg-primary px-4 text-[14px] font-semibold text-primary-foreground disabled:opacity-60"
        >
          {save.isPending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Plus className="h-4 w-4" />
          )}
          Добавить
        </button>
      </form>
      {terms.isPending ? (
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      ) : (
        <ul className="flex flex-col divide-y divide-border rounded-[16px] border border-border bg-card">
          {list.map((t) => (
            <TermRow key={t.id} term={t} />
          ))}
        </ul>
      )}
    </section>
  );
}

function TermRow({ term: t }: { term: ChatFilterTerm }) {
  const save = useSaveChatFilterTerm();
  const remove = useDeleteChatFilterTerm();
  const update = (patch: Partial<ChatFilterTerm>) =>
    save.mutate(
      {
        id: t.id,
        term: t.term,
        mode: t.mode,
        category: t.category,
        active: t.active,
        note: t.note,
        ...patch,
      },
      { onError: (err) => toast.error(errorText(err)) },
    );
  return (
    <li
      className={cn("flex flex-wrap items-center gap-3 px-4 py-2.5", !t.active && "opacity-60")}
      data-testid="chat-filter-term"
    >
      <span className="min-w-[10rem] flex-1 text-[15px] font-semibold text-foreground">
        {t.term}
        {t.note ? (
          <span className="block text-[13px] font-normal text-muted-foreground">{t.note}</span>
        ) : null}
      </span>
      <span className="text-[13px] text-muted-foreground">
        {CATEGORIES[t.category] ?? t.category}
      </span>
      <select
        aria-label={`Что делать: ${t.term}`}
        value={t.mode}
        onChange={(e) => update({ mode: e.target.value as ChatFilterMode })}
        className={cn(field, "h-9 text-[14px]")}
      >
        {Object.entries(MODES).map(([k, v]) => (
          <option key={k} value={k}>
            {v}
          </option>
        ))}
      </select>
      <label className="flex items-center gap-2 text-[14px] text-foreground">
        <input
          type="checkbox"
          checked={t.active}
          onChange={(e) => update({ active: e.target.checked })}
          className="h-4 w-4 accent-[var(--primary)]"
        />
        включено
      </label>
      <button
        type="button"
        aria-label={`Удалить ${t.term}`}
        disabled={remove.isPending}
        onClick={() => remove.mutate(t.id)}
        className="inline-flex h-11 lg:h-9 w-11 lg:w-9 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary hover:text-destructive"
      >
        <Trash2 className="h-4 w-4" />
      </button>
    </li>
  );
}
