-- What the «Чаты» tab of the iOS app needs and the site did not
-- (docs/ios-native-plan.md, step 3; docs/booking-chat.md, «Приложение iOS»):
--
-- 1) my_booking_chats(p_lang) — the chats of the account's bookings as a list:
--    the site opens a booking's chat from the booking and never lists them.
-- 2) send_booking_message_once, send_friend_message_once,
--    send_team_message_once — the same send functions with an id the app makes
--    for each message: a repeat with the same id answers what the first call
--    answered and stores nothing. The app writes without a network and sends
--    later from its queue; a request whose answer was lost is sent again, and
--    must not become a second message.
-- 3) my_trip_reminders(p_lang) — the accepted trips ahead, for the reminders
--    the app sets on the phone itself (docs/push.md, «Время встречи»).
--
-- Only adds: no existing function is replaced, the rules of the chats stay in
-- send_booking_message, send_friend_message and send_team_message, which the
-- new functions call. Running the file again changes nothing.

-- ---------- 1) the list of booking chats ----------
-- [{booking_id, role, open, blocked, status, date, tour: {slug, title},
--   other: {name, avatar}, last: {body, mine} | null, last_at, unread}],
-- the freshest first, 100 at most. A chat with messages is listed for both
-- sides; a traveller also sees the bookings they may write about first.
create or replace function public.my_booking_chats(p_lang text default 'ru')
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _lang text := public.i18n_lang(p_lang);
begin
  return (
    with mine as (
      select b.id, 'tourist'::text as role, b.tour_id, b.status, b.desired_date, b.created_at,
        b.tourist_id, b.contact_name
      from public.bookings b
      where b.tourist_id = _uid
      union all
      select b.id, 'organizer', b.tour_id, b.status, b.desired_date, b.created_at, b.tourist_id, b.contact_name
      from public.bookings b
      join public.tours t on t.id = b.tour_id
      join public.organizer_profiles o on o.id = t.organizer_id
      where o.user_id = _uid and b.tourist_id is not null and b.tourist_id <> _uid
    ), listed as (
      select m.*, l.body as last_body, l.sender_id as last_sender, l.created_at as last_at,
        public._booking_chat_blocked(m.id) as blocked,
        coalesce(public._booking_chat_open(m.id), false) as open
      from mine m
      left join lateral (
        select x.body, x.sender_id, x.created_at from public.booking_messages x
        where x.booking_id = m.id order by x.created_at desc, x.id desc limit 1) l on true
    ), shown as (
      select * from listed c
      where c.last_at is not null or (c.role = 'tourist' and c.open and not c.blocked)
      order by coalesce(c.last_at, c.created_at) desc, c.id
      limit 100
    )
    select coalesce(jsonb_agg(jsonb_build_object(
        'booking_id', c.id,
        'role', c.role,
        'open', c.open and not c.blocked,
        'blocked', c.blocked,
        'status', c.status,
        'date', c.desired_date,
        'tour', (select jsonb_build_object('slug', t.slug,
            -- The organizer's cabinet is in Russian: the title as they wrote it.
            'title', case when c.role = 'tourist' then coalesce(tt.title, t.title) else t.title end)
          from public.tours t
          left join public.tour_translations tt
            on tt.tour_id = t.id and tt.lang = _lang and _lang <> t.original_language
          where t.id = c.tour_id),
        'other', case when c.role = 'tourist' then (
            select jsonb_build_object('name', o.display_name, 'avatar', o.logo_url)
            from public.tours t join public.organizer_profiles o on o.id = t.organizer_id
            where t.id = c.tour_id)
          else (
            select jsonb_build_object('name', coalesce(nullif(btrim(p.name), ''), c.contact_name),
              'avatar', p.avatar_url)
            from (select 1) one left join public.profiles p on p.id = c.tourist_id) end,
        'last', case when c.last_at is not null then
          jsonb_build_object('body', left(c.last_body, 120), 'mine', c.last_sender = _uid) end,
        'last_at', c.last_at,
        'unread', (select count(*) from public.booking_messages x
          where x.booking_id = c.id and x.sender_id <> _uid
            and x.created_at > coalesce((select r.read_at from public.booking_chat_reads r
              where r.booking_id = c.id and r.user_id = _uid), '-infinity'::timestamptz)))
      order by coalesce(c.last_at, c.created_at) desc, c.id), '[]'::jsonb)
    from shown c);
end
$$;

-- ---------- 2) a message is sent once ----------
-- Which of the app's ids were already answered, and with what: the message
-- (its id — never its text) or the filter's refusal. Kept 30 days.
create table if not exists public.chat_sends (
  user_id uuid not null references public.profiles (id) on delete cascade,
  client_id uuid not null,
  kind text not null constraint chat_sends_kind_check check (kind in ('booking', 'friend', 'team')),
  message_id uuid,
  blocked text,
  created_at timestamptz not null default now(),
  primary key (user_id, client_id)
);
alter table public.chat_sends enable row level security;
revoke all on public.chat_sends from public, anon, authenticated;
grant all on public.chat_sends to service_role;

-- Takes the id for this call. Null: the id is new, the caller sends and then
-- calls _chat_send_done. Otherwise the answer of the call that had the id
-- (a call still running is waited for: the insert blocks on its row).
create or replace function public._chat_send_claim(_uid uuid, _client uuid, _kind text, _body text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _row public.chat_sends;
  _at timestamptz;
  _text text;
  _n integer;
begin
  delete from public.chat_sends s where s.user_id = _uid and s.created_at < now() - interval '30 days';
  insert into public.chat_sends (user_id, client_id, kind) values (_uid, _client, _kind)
  on conflict (user_id, client_id) do nothing;
  get diagnostics _n = row_count;
  if _n > 0 then
    return null;
  end if;
  select * into _row from public.chat_sends s where s.user_id = _uid and s.client_id = _client;
  if _row.blocked is not null then
    return jsonb_build_object('blocked', _row.blocked);
  end if;
  -- The message as it is stored now; a chat deleted since: what was sent.
  if _row.kind = 'booking' then
    select m.body, m.created_at into _text, _at from public.booking_messages m
    where m.id = _row.message_id and m.sender_id = _uid;
  elsif _row.kind = 'friend' then
    select m.body, m.created_at into _text, _at from public.friend_messages m
    where m.id = _row.message_id and m.sender_id = _uid;
  else
    select m.body, m.created_at into _text, _at from public.team_messages m
    where m.id = _row.message_id and m.user_id = _uid and not m.from_team;
  end if;
  return jsonb_build_object('id', _row.message_id, 'mine', true,
    'body', coalesce(_text, btrim(coalesce(_body, ''))),
    'created_at', coalesce(_at, _row.created_at), 'repeat', true)
    || case when _row.kind = 'team' then jsonb_build_object('team', false) else '{}'::jsonb end;
end
$$;

create or replace function public._chat_send_done(_uid uuid, _client uuid, _answer jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.chat_sends s
  set message_id = nullif(_answer ->> 'id', '')::uuid, blocked = _answer ->> 'blocked'
  where s.user_id = _uid and s.client_id = _client;
  return _answer;
end
$$;

-- The answers are those of the functions they call; a repeat adds "repeat": true.
create or replace function public.send_booking_message_once(p_booking uuid, p_body text, p_client_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _before jsonb;
begin
  if p_client_id is null then
    return public.send_booking_message(p_booking, p_body);
  end if;
  _before := public._chat_send_claim(_uid, p_client_id, 'booking', p_body);
  if _before is not null then
    return _before;
  end if;
  return public._chat_send_done(_uid, p_client_id, public.send_booking_message(p_booking, p_body));
end
$$;

create or replace function public.send_friend_message_once(p_username text, p_body text, p_client_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _before jsonb;
begin
  if p_client_id is null then
    return public.send_friend_message(p_username, p_body);
  end if;
  _before := public._chat_send_claim(_uid, p_client_id, 'friend', p_body);
  if _before is not null then
    return _before;
  end if;
  return public._chat_send_done(_uid, p_client_id, public.send_friend_message(p_username, p_body));
end
$$;

create or replace function public.send_team_message_once(p_body text, p_client_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _before jsonb;
begin
  if p_client_id is null then
    return public.send_team_message(p_body);
  end if;
  _before := public._chat_send_claim(_uid, p_client_id, 'team', p_body);
  if _before is not null then
    return _before;
  end if;
  return public._chat_send_done(_uid, p_client_id, public.send_team_message(p_body));
end
$$;

-- ---------- 3) the trips ahead ----------
-- [{booking_id, date, tour: {slug, title}, start_point, organizer}]: the
-- account's accepted bookings from today (Bishkek) on, the nearest first,
-- 20 at most. The database keeps the date of a trip, not the hour.
create or replace function public.my_trip_reminders(p_lang text default 'ru')
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _lang text := public.i18n_lang(p_lang);
  _today date := (now() at time zone 'Asia/Bishkek')::date;
begin
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
        'booking_id', x.id, 'date', x.desired_date,
        'tour', jsonb_build_object('slug', x.slug, 'title', x.title),
        'start_point', x.start_point, 'organizer', x.display_name)
      order by x.desired_date, x.id), '[]'::jsonb)
    from (
      select b.id, b.desired_date, t.slug, coalesce(tt.title, t.title) as title,
        nullif(btrim(t.start_point), '') as start_point, o.display_name
      from public.bookings b
      join public.tours t on t.id = b.tour_id
      join public.organizer_profiles o on o.id = t.organizer_id
      left join public.tour_translations tt
        on tt.tour_id = t.id and tt.lang = _lang and _lang <> t.original_language
      where b.tourist_id = _uid and b.status = 'accepted' and b.desired_date >= _today
      order by b.desired_date, b.id
      limit 20) x);
end
$$;

-- ---------- rights ----------
revoke all on function public._chat_send_claim(uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function public._chat_send_done(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.my_booking_chats(text) from public, anon;
revoke all on function public.send_booking_message_once(uuid, text, uuid) from public, anon;
revoke all on function public.send_friend_message_once(text, text, uuid) from public, anon;
revoke all on function public.send_team_message_once(text, uuid) from public, anon;
revoke all on function public.my_trip_reminders(text) from public, anon;
grant execute on function public.my_booking_chats(text) to authenticated;
grant execute on function public.send_booking_message_once(uuid, text, uuid) to authenticated;
grant execute on function public.send_friend_message_once(text, text, uuid) to authenticated;
grant execute on function public.send_team_message_once(text, uuid) to authenticated;
grant execute on function public.my_trip_reminders(text) to authenticated;

insert into public.cc_migration_marks(name) values ('20261218140000_cc_app_chats') on conflict do nothing;
