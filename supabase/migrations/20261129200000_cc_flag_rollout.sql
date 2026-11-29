-- Rolling a feature out in stages (docs/flags.md; docs/improvement-plan.md, A4).
--
-- site_flags held four yes/no switches (20261121100000_cc_shop_staff_only.sql,
-- 20261121180000_cc_site_switches.sql). A new feature (the weather widget,
-- push, the organizer's tools …) is switched on first for the staff, then for
-- a share of the visitors, then for everyone — and off again without a deploy.
--
--   * Three columns: audience — 'all', 'staff', 'percent' or 'off'; percent —
--     0–100, the share of visitors for 'percent'; langs — the languages of the
--     page it is shown on (null: every language).
--   * The four switches of old («shop_rent», «investors_link», «shop»,
--     «agents_credit») keep is_on and their own functions: their audience
--     stays 'all' (a check holds it), and get_site_flags() still gives them as
--     true / false.
--   * Every other key is a rollout flag. Six come now, all off, for the tasks
--     that will use them: weather_widget, web_push, organizer_analytics,
--     participants_list, reply_templates, review_diff. get_site_flags() gives
--     each as {"audience": …, "percent": …, "langs": […] | null}; the page
--     decides with the visitor's bucket (the cookie «tourricon_bucket», 0–99,
--     src/lib/siteFlags.ts), the staff and the page's language. is_on means
--     nothing for them.
--   * admin_set_site_flag_rollout(key, audience, percent, langs): administrators
--     only. The log trigger of 20261126230000_cc_shop_closed_rules.sql now
--     writes a rollout change too — «site.flag» with the old and the new
--     audience, percent and languages; the four switches log as before.
--
-- A later task adds its flag with a migration of its own: the key check again
-- with the new key, and a row with audience 'off' (docs/flags.md).
-- Only adds and replaces get_site_flags() and the log trigger. Running this
-- again changes nothing.

-- ---------- the columns ----------
alter table public.site_flags
  add column if not exists audience text not null default 'all',
  add column if not exists percent integer,
  add column if not exists langs text[];

alter table public.site_flags drop constraint if exists site_flags_audience_check;
alter table public.site_flags add constraint site_flags_audience_check
  check (audience in ('all', 'staff', 'percent', 'off'));
alter table public.site_flags drop constraint if exists site_flags_percent_check;
alter table public.site_flags add constraint site_flags_percent_check
  check (percent is null or percent between 0 and 100);
-- A share needs its number.
alter table public.site_flags drop constraint if exists site_flags_percent_needed_check;
alter table public.site_flags add constraint site_flags_percent_needed_check
  check (audience <> 'percent' or percent is not null);
-- null: every language; never an empty list.
alter table public.site_flags drop constraint if exists site_flags_langs_check;
alter table public.site_flags add constraint site_flags_langs_check
  check (langs is null or (cardinality(langs) > 0 and langs <@ array['ru', 'en', 'ky']::text[]));
-- The four switches of old work as they did: for everyone, on or off by is_on.
alter table public.site_flags drop constraint if exists site_flags_legacy_audience_check;
alter table public.site_flags add constraint site_flags_legacy_audience_check
  check (key not in ('shop_rent', 'investors_link', 'shop', 'agents_credit')
    or (audience = 'all' and percent is null and langs is null));

-- ---------- the keys ----------
alter table public.site_flags drop constraint if exists site_flags_key_check;
alter table public.site_flags add constraint site_flags_key_check
  check (key in ('shop_rent', 'investors_link', 'shop', 'agents_credit',
    'weather_widget', 'web_push', 'organizer_analytics', 'participants_list',
    'reply_templates', 'review_diff'));
insert into public.site_flags (key, is_on, audience) values
  ('weather_widget', false, 'off'),
  ('web_push', false, 'off'),
  ('organizer_analytics', false, 'off'),
  ('participants_list', false, 'off'),
  ('reply_templates', false, 'off'),
  ('review_diff', false, 'off')
on conflict (key) do nothing;

-- ---------- what everyone reads ----------
-- {"shop_rent": true, …, "weather_widget": {"audience": "off", "percent": null, "langs": null}, …}
create or replace function public.get_site_flags()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'shop_rent', public.site_flag('shop_rent'),
    'investors_link', public.site_flag('investors_link'),
    'shop', public.site_flag('shop'),
    'agents_credit', public.site_flag('agents_credit'))
  || coalesce((
    select jsonb_object_agg(f.key, jsonb_build_object(
      'audience', f.audience, 'percent', f.percent, 'langs', to_jsonb(f.langs)))
    from public.site_flags f
    where f.key not in ('shop_rent', 'investors_link', 'shop', 'agents_credit')), '{}'::jsonb)
$$;

-- ---------- the administrator's rollout ----------
-- p_percent counts only for 'percent' (kept null otherwise); p_langs null or
-- empty — every language. Returns the flag as get_site_flags() gives it.
create or replace function public.admin_set_site_flag_rollout(
  p_key text, p_audience text, p_percent integer, p_langs text[])
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
  _langs text[];
begin
  if p_key is null or p_key in ('shop_rent', 'investors_link', 'shop', 'agents_credit')
    or not exists (select 1 from public.site_flags where key = p_key) then
    raise exception 'invalid_data: Нет такого флага' using errcode = '22023', hint = 'invalid_data';
  end if;
  if p_audience is null or p_audience not in ('all', 'staff', 'percent', 'off') then
    raise exception 'invalid_data: Нет такой аудитории' using errcode = '22023', hint = 'invalid_data';
  end if;
  if p_audience = 'percent' and (p_percent is null or p_percent < 0 or p_percent > 100) then
    raise exception 'invalid_data: Процент — от 0 до 100' using errcode = '22023', hint = 'invalid_data';
  end if;
  if exists (select 1 from unnest(coalesce(p_langs, '{}')) l where l is null or l not in ('ru', 'en', 'ky')) then
    raise exception 'invalid_data: Языки — ru, en, ky' using errcode = '22023', hint = 'invalid_data';
  end if;
  select array_agg(distinct l order by l) into _langs from unnest(coalesce(p_langs, '{}')) l;
  -- All three languages are «every language».
  if cardinality(_langs) = 3 then
    _langs := null;
  end if;
  update public.site_flags set
    audience = p_audience,
    percent = case when p_audience = 'percent' then p_percent end,
    langs = _langs,
    updated_by = _uid,
    updated_at = now()
  where key = p_key;
  return public.get_site_flags() -> p_key;
end
$$;

-- ---------- the log: rollout changes too ----------
create or replace function public._site_flags_log()
returns trigger
language plpgsql
security definer
set search_path = public
as $function$
declare
  _legacy boolean := new.key in ('shop_rent', 'investors_link', 'shop', 'agents_credit');
begin
  if auth.uid() is null then
    return null;
  end if;
  if _legacy then
    if tg_op = 'UPDATE' and old.is_on is not distinct from new.is_on then
      return null;
    end if;
    perform public.log_admin_action('site.flag', 'site_flag', null,
      case when tg_op = 'UPDATE' then jsonb_build_object('key', old.key, 'on', old.is_on) end,
      jsonb_build_object('key', new.key, 'on', new.is_on));
  else
    if tg_op = 'UPDATE' and old.audience is not distinct from new.audience
      and old.percent is not distinct from new.percent
      and old.langs is not distinct from new.langs then
      return null;
    end if;
    perform public.log_admin_action('site.flag', 'site_flag', null,
      case when tg_op = 'UPDATE' then jsonb_build_object('key', old.key, 'audience', old.audience,
        'percent', old.percent, 'langs', to_jsonb(old.langs)) end,
      jsonb_build_object('key', new.key, 'audience', new.audience,
        'percent', new.percent, 'langs', to_jsonb(new.langs)));
  end if;
  return null;
end
$function$;

drop trigger if exists site_flags_log on public.site_flags;
create trigger site_flags_log
  after insert or update of is_on, audience, percent, langs on public.site_flags
  for each row execute function public._site_flags_log();

-- ---------- rights ----------
revoke all on function public._site_flags_log() from public, anon, authenticated;
revoke all on function public.get_site_flags() from public;
grant execute on function public.get_site_flags() to anon, authenticated, service_role;
revoke all on function public.admin_set_site_flag_rollout(text, text, integer, text[]) from public, anon;
grant execute on function public.admin_set_site_flag_rollout(text, text, integer, text[]) to authenticated;
