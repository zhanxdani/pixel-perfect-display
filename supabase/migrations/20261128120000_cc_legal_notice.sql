-- Сообщение в Telegram об изменении Политики и Соглашения (docs/chat-safety.md,
-- «Новая редакция»). Политика (раздел 12) обещает его тем, у кого включены
-- уведомления.
--
-- 1) Вид legal_update в очереди чатов (telegram_chat_notifications).
-- 2) _legal_notice_recipients(): кому — бот может писать, не заблокирован,
--    включены уведомления о заявках или о друзьях, аккаунт активен.
-- 3) admin_legal_notice_stats(редакция): сколько получателей сейчас, сколько
--    поставлено, отправлено, ждёт, не дошло.
-- 4) admin_send_legal_notice(редакция): по одному сообщению каждому
--    получателю на его языке; тому, кому уже поставлено о той же редакции, —
--    второй раз нет. Только администратор, кнопкой на «Обзоре» админки.
--    Миграция сама ничего не рассылает.
--
-- Повторный запуск ничего не меняет.

alter table public.telegram_chat_notifications drop constraint if exists telegram_chat_notifications_kind_check;
alter table public.telegram_chat_notifications add constraint telegram_chat_notifications_kind_check
  check (kind in ('chat_message', 'friend_message', 'chat_report_new', 'chat_warned', 'chat_restricted',
                  'chat_signal', 'legal_update'));

create or replace function public._legal_notice_recipients()
returns table (user_id uuid, chat_id bigint, lang text)
language sql
stable
security definer
set search_path = public
as $$
  select a.user_id, a.chat_id,
    case when p.preferred_language in ('en', 'ky') then p.preferred_language else 'ru' end
  from public.telegram_accounts a
  join public.profiles p on p.id = a.user_id
  where a.chat_id is not null and a.bot_can_message and a.bot_blocked_at is null
    and (coalesce(a.notify_bookings, true) or coalesce(a.notify_social, true))
    and p.status = 'active'
$$;

create or replace function public.admin_legal_notice_stats(p_edition text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.assert_admin();
  return (
    select jsonb_build_object(
      'edition', p_edition,
      'recipients', (select count(*) from public._legal_notice_recipients()),
      'queued', count(n.id),
      'sent', count(n.id) filter (where n.status = 'sent'),
      'pending', count(n.id) filter (where n.status in ('pending', 'sending')),
      'failed', count(n.id) filter (where n.status = 'failed'))
    from public.telegram_chat_notifications n
    where n.kind = 'legal_update' and n.data ->> 'edition' = p_edition);
end
$$;

create or replace function public.admin_send_legal_notice(p_edition text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  _n integer;
begin
  perform public.assert_admin();
  if p_edition is null or p_edition !~ '^\d{4}-\d{2}-\d{2}$' then
    raise exception 'legal_notice_invalid_edition: Неверная дата редакции' using errcode = '22023', hint = 'invalid_edition';
  end if;
  insert into public.telegram_chat_notifications (dedupe_key, kind, user_id, chat_id, lang, data)
  select 'legal:' || p_edition || ':' || r.user_id, 'legal_update', r.user_id, r.chat_id, r.lang,
    jsonb_build_object('edition', p_edition)
  from public._legal_notice_recipients() r
  on conflict (dedupe_key) do nothing;
  get diagnostics _n = row_count;
  return _n;
end
$$;

revoke all on function public._legal_notice_recipients() from public, anon, authenticated;
revoke all on function public.admin_legal_notice_stats(text) from public, anon;
grant execute on function public.admin_legal_notice_stats(text) to authenticated;
revoke all on function public.admin_send_legal_notice(text) from public, anon;
grant execute on function public.admin_send_legal_notice(text) to authenticated;
