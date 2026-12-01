-- The risk card of a person (docs/improvement-plan.md, M4; docs/moderators.md,
-- «Карточка пользователя»).
--
-- A disputed case is decided faster when the whole history of a person is in
-- one place. staff_user_card(p_user_id) gathers it for the administrator and
-- the moderator (assert_moderator), read-only:
--
--   account   — registered, last sign-in, email confirmed, status, roles,
--               Telegram linked;
--   tourist   — the requests by status, the share they cancelled themselves
--               (status «cancelled», changed_by_role «tourist» in
--               booking_status_history);
--               no_shows: null until booking_attendance exists (O1);
--   organizer — the tours by status, how many times and how many tours
--               moderators rejected, the requests to their tours by status,
--               the median time to answer over 30 days
--               (_organizer_response_stats() of 20261129220000_cc_booking_nudges.sql),
--               rating and reviews; null when the person is not an organizer;
--   safety    — reports about them (chat_reports, profile_reports) by reason
--               and decision with the last ten of each, the chat restriction,
--               how many people blocked them, the filter's signals and marks;
--   history   — the last 20 entries of admin_audit_log about them;
--   flags     — hints, never a decision: reports_30d (3+ reports in 30 days),
--               new_account (younger than 7 days), rejected_tours (3+ tours
--               rejected), cancels (more than half of 2+ requests cancelled
--               by themselves).
--
-- No message of any chat is in the card: of a chat report only what the
-- report says (reason, comment, context, decision, note), never its
-- attached messages.
--
-- Applying it again changes nothing.

create or replace function public.staff_user_card(p_user_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $function$
declare
  _p public.profiles%rowtype;
  _u record;
  _o public.organizer_profiles%rowtype;
  _account jsonb;
  _tourist jsonb;
  _organizer jsonb;
  _safety jsonb;
  _history jsonb;
  _requests integer;
  _cancelled integer;
  _rejected_tours integer := 0;
  _reports_30d integer;
begin
  perform public.assert_moderator();

  select * into _p from public.profiles p where p.id = p_user_id;
  if not found then
    raise exception 'user_not_found: Пользователь не найден' using errcode = 'P0002', hint = 'not_found';
  end if;
  select u.email::text as email, u.last_sign_in_at, u.email_confirmed_at is not null as email_confirmed
    into _u
  from auth.users u where u.id = p_user_id;
  select * into _o from public.organizer_profiles o where o.user_id = p_user_id;

  -- ---------- account ----------
  _account := jsonb_build_object(
    'id', _p.id,
    'name', coalesce(nullif(btrim(_p.name), ''),
      nullif(btrim(concat_ws(' ', _p.first_name, _p.last_name)), '')),
    'username', _p.username,
    'avatar_url', _p.avatar_url,
    'email', _u.email,
    'email_confirmed', coalesce(_u.email_confirmed, false),
    'created_at', _p.created_at,
    'last_sign_in_at', _u.last_sign_in_at,
    'status', _p.status,
    'is_admin', _p.is_admin,
    'is_moderator', _p.is_moderator,
    'can_edit_tours', _p.can_edit_tours,
    'is_organizer', _o.id is not null,
    'organizer_name', _o.display_name,
    'organizer_slug', _o.slug,
    'telegram', exists (select 1 from public.telegram_accounts a where a.user_id = p_user_id),
    'contests_banned_until', _p.contests_banned_until
  );

  -- ---------- as a traveller ----------
  -- Cancelled by themselves: the move to «cancelled» in booking_status_history
  -- was the traveller's (log_booking_status() writes changed_by_role).
  select count(*), count(*) filter (where b.status = 'cancelled' and exists (
      select 1 from public.booking_status_history h
      where h.booking_id = b.id and h.to_status = 'cancelled' and h.changed_by_role = 'tourist'))
    into _requests, _cancelled
  from public.bookings b
  where b.tourist_id = p_user_id and not coalesce(b.is_demo, false);
  _tourist := jsonb_build_object(
    'requests', _requests,
    'by_status', coalesce((
      select jsonb_object_agg(s.status, s.n) from (
        select b.status, count(*) as n from public.bookings b
        where b.tourist_id = p_user_id and not coalesce(b.is_demo, false)
        group by b.status) s), '{}'::jsonb),
    'cancelled_by_self', _cancelled,
    'cancel_share', case when _requests > 0 then round(_cancelled::numeric / _requests, 2) end,
    -- Shown once O1 brings booking_attendance; the card has no such table yet.
    'no_shows', null
  );

  -- ---------- as an organizer ----------
  if _o.id is not null then
    -- A tour counts as rejected when a moderator rejected it at least once
    -- (the journal) or it is rejected now (rejections older than the journal).
    select count(distinct x.tour_id) into _rejected_tours from (
      select l.entity_id as tour_id from public.admin_audit_log l
      join public.tours t on t.id = l.entity_id
      where l.action = 'tour.reject' and l.entity = 'tour' and t.organizer_id = _o.id
      union
      select t.id from public.tours t where t.organizer_id = _o.id and t.status = 'rejected'
    ) x;
    _organizer := jsonb_build_object(
      'organizer_id', _o.id,
      'name', _o.display_name,
      'slug', _o.slug,
      'tours', (select count(*) from public.tours t where t.organizer_id = _o.id and t.deleted_at is null),
      'tours_by_status', coalesce((
        select jsonb_object_agg(s.status, s.n) from (
          select t.status, count(*) as n from public.tours t
          where t.organizer_id = _o.id and t.deleted_at is null
          group by t.status) s), '{}'::jsonb),
      'rejections', (select count(*) from public.admin_audit_log l
        join public.tours t on t.id = l.entity_id
        where l.action = 'tour.reject' and l.entity = 'tour' and t.organizer_id = _o.id),
      'rejected_tours', _rejected_tours,
      'requests_by_status', coalesce((
        select jsonb_object_agg(s.status, s.n) from (
          select b.status, count(*) as n from public.bookings b
          join public.tours t on t.id = b.tour_id
          where t.organizer_id = _o.id and not coalesce(b.is_demo, false)
          group by b.status) s), '{}'::jsonb),
      -- {requests, answered, avg_minutes, median_minutes, waiting_over_day} over 30 days.
      'response', public._organizer_response_stats(p_user_id, now() - interval '30 days'),
      'average_rating', _o.average_rating,
      'total_reviews', _o.total_reviews
    );
  end if;

  -- ---------- safety ----------
  select (select count(*) from public.chat_reports r
          where r.target_id = p_user_id and r.created_at > now() - interval '30 days')
       + (select count(*) from public.profile_reports r
          where r.target_id = p_user_id and r.created_at > now() - interval '30 days')
    into _reports_30d;

  _safety := jsonb_build_object(
    'reports_30d', _reports_30d,
    'chat_reports', jsonb_build_object(
      'total', (select count(*) from public.chat_reports r where r.target_id = p_user_id),
      'open', (select count(*) from public.chat_reports r where r.target_id = p_user_id and r.status = 'new'),
      'by_reason', coalesce((
        select jsonb_object_agg(s.reason, s.n) from (
          select r.reason, count(*) as n from public.chat_reports r
          where r.target_id = p_user_id group by r.reason) s), '{}'::jsonb),
      'by_resolution', coalesce((
        select jsonb_object_agg(s.resolution, s.n) from (
          select coalesce(r.resolution, 'open') as resolution, count(*) as n from public.chat_reports r
          where r.target_id = p_user_id group by 1) s), '{}'::jsonb),
      -- What the report says; its attached messages stay in /admin/chat.
      'recent', coalesce((
        select jsonb_agg(jsonb_build_object(
            'id', r.id, 'kind', r.kind, 'reason', r.reason, 'comment', r.comment, 'context', r.context,
            'status', r.status, 'resolution', r.resolution, 'note', r.note,
            'created_at', r.created_at, 'resolved_at', r.resolved_at,
            'reporter_name', r.reporter_name)
          order by r.created_at desc)
        from (select * from public.chat_reports x where x.target_id = p_user_id
              order by x.created_at desc limit 10) r), '[]'::jsonb)
    ),
    'profile_reports', jsonb_build_object(
      'total', (select count(*) from public.profile_reports r where r.target_id = p_user_id),
      'open', (select count(*) from public.profile_reports r where r.target_id = p_user_id and r.status = 'new'),
      'by_reason', coalesce((
        select jsonb_object_agg(s.reason, s.n) from (
          select r.reason, count(*) as n from public.profile_reports r
          where r.target_id = p_user_id group by r.reason) s), '{}'::jsonb),
      'recent', coalesce((
        select jsonb_agg(jsonb_build_object(
            'id', r.id, 'reason', r.reason, 'comment', r.comment, 'status', r.status,
            'created_at', r.created_at, 'resolved_at', r.resolved_at,
            'reporter_name', public._chat_person_name(r.reporter_id))
          order by r.created_at desc)
        from (select * from public.profile_reports x where x.target_id = p_user_id
              order by x.created_at desc limit 10) r), '[]'::jsonb)
    ),
    'restriction', (
      select jsonb_build_object('muted_until', c.muted_until, 'auto', c.auto, 'warned_at', c.warned_at,
        'reason', c.reason, 'updated_at', c.updated_at)
      from public.chat_restrictions c where c.user_id = p_user_id),
    'blocked_by', (select count(*) from public.user_blocks b where b.blocked_id = p_user_id),
    'signals', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', s.id, 'kind', s.kind, 'categories', s.categories, 'count', s.count,
          'first_at', s.first_at, 'last_at', s.last_at, 'status', s.status,
          'resolution', s.resolution, 'note', s.note)
        order by s.last_at desc)
      from (select * from public.chat_signals x where x.user_id = p_user_id
            order by x.last_at desc limit 10) s), '[]'::jsonb),
    -- The filter's marks over 30 days by kind (banned, suspicious, mass).
    'filter_hits_30d', coalesce((
      select jsonb_object_agg(h.kind, h.n) from (
        select x.kind, count(*) as n from public.chat_filter_hits x
        where x.user_id = p_user_id and x.created_at > now() - interval '30 days'
        group by x.kind) h), '{}'::jsonb)
  );

  -- ---------- history ----------
  -- The journal about this person: blocks, roles, rights, profile reports.
  _history := coalesce((
    select jsonb_agg(jsonb_build_object(
        'id', l.id, 'action', l.action, 'created_at', l.created_at,
        'old_value', l.old_value, 'new_value', l.new_value,
        'by', coalesce(nullif(btrim(a.name), ''), a.username)) order by l.created_at desc)
    from (select * from public.admin_audit_log x
          where x.entity in ('user', 'profile') and x.entity_id = p_user_id
          order by x.created_at desc limit 20) l
    left join public.profiles a on a.id = l.admin_id), '[]'::jsonb);

  return jsonb_build_object(
    'account', _account,
    'tourist', _tourist,
    'organizer', _organizer,
    'safety', _safety,
    'history', _history,
    'flags', jsonb_build_object(
      'reports_30d', _reports_30d >= 3,
      'new_account', _p.created_at > now() - interval '7 days',
      'rejected_tours', _rejected_tours >= 3,
      'cancels', _requests >= 2 and _cancelled * 2 > _requests
    )
  );
end
$function$;

revoke all on function public.staff_user_card(uuid) from public, anon;
grant execute on function public.staff_user_card(uuid) to authenticated;

insert into public.cc_migration_marks(name) values ('20261201120000_cc_staff_user_card') on conflict do nothing;
