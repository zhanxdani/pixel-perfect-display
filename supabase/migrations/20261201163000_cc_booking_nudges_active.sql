-- The reminders about an unanswered request go to active organizers only
-- (docs/booking-emails.md, «Напоминания»; health audit HA-0047).
--
-- booking_nudges() (20261129220000_cc_booking_nudges.sql) chose the requests
-- by status, date and demo, and _booking_remind() by the channels alone: an
-- organizer blocked after the request was made went on getting, 12 and 36
-- hours later, an email and a Telegram message with the traveller's name,
-- phone, email and comment — and buttons that answer «Аккаунт заблокирован».
--
-- Now neither function writes to an account that is not active
-- (is_active_user). The request still gets its «unanswered48» note, so the
-- administrators see it among the unanswered ones. An organizer unblocked
-- later gets the reminder that is due then: nothing was noted for the
-- reminders skipped meanwhile.
--
-- The rest of both functions is as in 20261129220000_cc_booking_nudges.sql.
-- Running this again changes nothing.

create or replace function public._booking_remind(_booking_id uuid, _rule text)
returns void
language plpgsql
security definer
set search_path = public
as $function$
declare
  _b public.bookings%rowtype;
  _t public.tours%rowtype;
  _o public.organizer_profiles%rowtype;
  _a public.telegram_accounts%rowtype;
  _email text;
  _lang text;
  _data jsonb;
begin
  select * into _b from public.bookings b where b.id = _booking_id;
  if not found then
    return;
  end if;
  select * into _t from public.tours t where t.id = _b.tour_id;
  select * into _o from public.organizer_profiles o where o.id = _t.organizer_id;
  -- A blocked account gets nothing, the traveller's contacts least of all
  -- (docs/dual-mode.md, «Заблокированный ничего не может»).
  if _o.user_id is null or not public.is_active_user(_o.user_id) then
    return;
  end if;

  _email := public.booking_email_of(_o.user_id);
  _lang := coalesce((select p.preferred_language from public.profiles p where p.id = _o.user_id), 'ru');
  if _lang not in ('ru', 'en', 'ky') then
    _lang := 'ru';
  end if;
  _data := jsonb_build_object(
    'tour_title', _t.title,
    'tour_slug', _t.slug,
    'organizer_name', _o.display_name,
    'tourist_name', _b.contact_name,
    'desired_date', _b.desired_date,
    'participants', _b.participants_count,
    'comment', _b.comment,
    'tourist_phone', _b.contact_phone,
    'tourist_email', _b.contact_email,
    'tourist_lang', coalesce(_b.language, 'ru'),
    -- 1 or 2: the first reminder or the second; hours: how long the traveller waits.
    'step', case when _rule = 'reminder12' then 1 else 2 end,
    'hours', floor(extract(epoch from now() - _b.created_at) / 3600)::integer
  );
  if _b.group_trip_id is not null then
    _data := _data || jsonb_build_object('group', public._booking_group(_b.id));
  end if;

  if _email is not null
    and coalesce((select p.notify_email from public.profiles p where p.id = _o.user_id), true) then
    insert into public.booking_emails (dedupe_key, kind, booking_id, to_email, lang, data)
    values (_rule || ':' || _b.id, 'booking_reminder', _b.id, _email, _lang, _data)
    on conflict (dedupe_key) do nothing;
  end if;

  select * into _a from public.telegram_accounts a where a.user_id = _o.user_id;
  if found and _a.chat_id is not null and _a.bot_can_message and _a.notify_bookings
    and _a.bot_blocked_at is null then
    insert into public.telegram_notifications (dedupe_key, kind, booking_id, user_id, chat_id, lang, data)
    values (_rule || ':' || _b.id, 'booking_reminder', _b.id, _o.user_id, _a.chat_id, _lang, _data)
    on conflict (dedupe_key) do nothing;
  end if;
end
$function$;

revoke all on function public._booking_remind(uuid, text) from public, anon, authenticated;

create or replace function public.booking_nudges()
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  _today date := (now() at time zone 'Asia/Bishkek')::date;
  _r record;
  _n12 integer := 0;
  _n36 integer := 0;
  _n48 integer := 0;
begin
  for _r in
    with due as (
      select b.id,
        case
          -- No reminders to an organizer whose account is not active; the
          -- request still counts as unanswered for the administrators.
          when not public.is_active_user(o.user_id) then
            case when b.created_at <= now() - interval '48 hours' then array['unanswered48']
                 else '{}'::text[] end
          when b.created_at <= now() - interval '48 hours' then array['reminder36', 'unanswered48']
          when b.created_at <= now() - interval '36 hours' then array['reminder36']
          else array['reminder12']
        end as rules
      from public.bookings b
      join public.tours t on t.id = b.tour_id
      join public.organizer_profiles o on o.id = t.organizer_id
      where b.status = 'new'
        and b.created_at <= now() - interval '12 hours'
        and b.desired_date >= _today
        and not coalesce(b.is_demo, false)
        and not coalesce(t.is_demo, false)
        and not coalesce(o.is_demo, false)
    )
    insert into public.booking_nudge_log (booking_id, rule)
    select due.id, r.rule from due, unnest(due.rules) as r(rule)
    on conflict (booking_id, rule) do nothing
    returning booking_id, rule
  loop
    if _r.rule = 'unanswered48' then
      _n48 := _n48 + 1;
      continue;
    end if;
    perform public._booking_remind(_r.booking_id, _r.rule);
    if _r.rule = 'reminder12' then
      _n12 := _n12 + 1;
    else
      _n36 := _n36 + 1;
    end if;
  end loop;

  return jsonb_build_object('reminder12', _n12, 'reminder36', _n36, 'unanswered48', _n48);
end
$function$;

revoke all on function public.booking_nudges() from public, anon, authenticated;
grant execute on function public.booking_nudges() to service_role;

insert into public.cc_migration_marks(name) values ('20261201163000_cc_booking_nudges_active') on conflict do nothing;
