-- ============ eSIM Travel: the install video ============
-- docs/extra.md, «eSIM Travel». /esim shows a video «how to install an eSIM»:
-- an MP4 uploaded in /admin/esim (site-media/esim/, up to 15 MB) or a YouTube
-- link. Until there is one, the page keeps a place for it.
--   * esim_settings.install_video_url;
--   * esim_destinations() gives it to /esim; admin_esim_overview() and
--     admin_esim_save_settings() read and save it.
-- The three functions are those of drizzle/migrations/0022_cc_esim_functions.sql
-- with the video added. No HTTP calls, no pg_cron. Everything here can run again.

alter table public.esim_settings add column if not exists install_video_url text
  constraint esim_settings_video_check check (char_length(install_video_url) <= 1000);

-- ---------- catalogue for everyone ----------
-- /esim: whether sales are open, the destinations with the lowest price, and
-- the install video (an MP4 in site-media/esim/ or a YouTube link).
create or replace function public.esim_destinations()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'enabled', s.sales_enabled,
    'video_url', s.install_video_url,
    'destinations', case when s.sales_enabled then coalesce((
      select jsonb_agg(jsonb_build_object('code', d.code, 'packages', d.n, 'from_usd', d.from_usd,
          'countries', d.countries) order by d.code)
      from (
        select p.destination_code as code, count(*) as n,
          min(public.esim_customer_price(p.cost_usd)) as from_usd,
          max(cardinality(p.covered_country_codes)) as countries
        from public.esim_packages p
        where p.in_catalog and p.is_available and p.currency = 'USD'
        group by p.destination_code
      ) d), '[]'::jsonb) else '[]'::jsonb end)
  from public.esim_settings s
  where s.id
$$;

-- Settings (without the cron secret), the balance and the counts.
create or replace function public.admin_esim_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
begin
  return (
    select jsonb_build_object(
      'sales_enabled', s.sales_enabled, 'markup_percent', s.markup_percent,
      'low_balance_usd', s.low_balance_usd, 'alert_emails', to_jsonb(s.alert_emails),
      'payment_instructions_ru', s.payment_instructions_ru,
      'payment_instructions_en', s.payment_instructions_en,
      'payment_instructions_ky', s.payment_instructions_ky,
      'payment_qr_url', s.payment_qr_url,
      'install_video_url', s.install_video_url,
      'paused_reason', s.paused_reason, 'paused_at', s.paused_at,
      'last_run_at', s.last_run_at,
      'balance_usd', s.balance_usd, 'reserved_usd', s.reserved_usd, 'available_usd', s.available_usd,
      'balance_currency', s.balance_currency, 'balance_operations', s.balance_operations,
      'balance_checked_at', s.balance_checked_at,
      'catalog_synced_at', s.catalog_synced_at,
      'packages_listed', (select count(*) from public.esim_packages p where p.in_catalog),
      'packages_available', (select count(*) from public.esim_packages p
        where p.in_catalog and p.is_available and p.currency = 'USD'),
      'counts', coalesce((select jsonb_object_agg(c.status, c.n) from (
        select o.status, count(*) as n from public.esim_orders o group by o.status) c), '{}'::jsonb),
      'admin_emails', coalesce((select jsonb_agg(distinct lower(u.email::text))
        from public.profiles p join auth.users u on u.id = p.id
        where p.is_admin and p.status = 'active' and u.email is not null), '[]'::jsonb))
    from public.esim_settings s
    where s.id
  );
end
$$;

-- Saves the settings. p_data: sales_enabled, markup_percent, low_balance_usd,
-- alert_emails (array), payment_instructions_ru/en/ky, payment_qr_url (a file
-- uploaded to site-media/esim/, or empty), install_video_url (an MP4 uploaded
-- to site-media/esim/, a YouTube link, or empty; left as it is when absent).
create or replace function public.admin_esim_save_settings(p_data jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
  _old public.esim_settings;
  _new public.esim_settings;
  _d jsonb := coalesce(p_data, '{}'::jsonb);
  _enabled boolean;
  _markup numeric;
  _low numeric;
  _emails text[];
  _pay_ru text := nullif(btrim(coalesce(_d ->> 'payment_instructions_ru', '')), '');
  _pay_en text := nullif(btrim(coalesce(_d ->> 'payment_instructions_en', '')), '');
  _pay_ky text := nullif(btrim(coalesce(_d ->> 'payment_instructions_ky', '')), '');
  _qr text := nullif(btrim(coalesce(_d ->> 'payment_qr_url', '')), '');
  _video text := nullif(btrim(coalesce(_d ->> 'install_video_url', '')), '');
begin
  if jsonb_typeof(_d) <> 'object' then
    raise exception 'esim_invalid_data: Нет данных' using errcode = '22023', hint = 'invalid_data';
  end if;
  select * into _old from public.esim_settings where id for update;

  _enabled := case jsonb_typeof(_d -> 'sales_enabled') when 'boolean' then (_d ->> 'sales_enabled')::boolean
    else _old.sales_enabled end;
  _markup := public.esim_decimal(coalesce(_d ->> 'markup_percent', _old.markup_percent::text));
  if _markup is null or _markup < 0 or _markup > 500 then
    raise exception 'esim_invalid_markup: Наценка — от 0 до 500 %%' using errcode = '22023', hint = 'invalid_markup';
  end if;
  _low := public.esim_decimal(coalesce(_d ->> 'low_balance_usd', _old.low_balance_usd::text));
  if _low is null or _low < 0 or _low > 1000000 then
    raise exception 'esim_invalid_threshold: Порог баланса — число в долларах' using errcode = '22023', hint = 'invalid_threshold';
  end if;
  if jsonb_typeof(_d -> 'alert_emails') = 'array' then
    select coalesce(array_agg(distinct lower(btrim(e))) filter (where btrim(e) <> ''), '{}')
    into _emails from jsonb_array_elements_text(_d -> 'alert_emails') e;
  else
    _emails := _old.alert_emails;
  end if;
  if cardinality(_emails) > 10
     or exists (select 1 from unnest(_emails) e where e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(e) > 254) then
    raise exception 'esim_invalid_email: Проверьте адреса для писем — до 10 адресов' using errcode = '22023', hint = 'invalid_email';
  end if;
  if char_length(coalesce(_pay_ru, '')) > 2000 or char_length(coalesce(_pay_en, '')) > 2000
     or char_length(coalesce(_pay_ky, '')) > 2000 then
    raise exception 'esim_text_too_long: Как оплатить — не больше 2000 символов' using errcode = '22023', hint = 'text_too_long';
  end if;
  if _qr is not null and _qr is distinct from _old.payment_qr_url then
    perform public.site_media_check(_qr, 'esim', 'image');
  end if;
  if not (_d ? 'install_video_url') then
    _video := _old.install_video_url;
  elsif _video is not null and _video is distinct from _old.install_video_url then
    if public.site_media_path(_video) is not null then
      perform public.site_media_check(_video, 'esim', 'mp4');
    elsif _video !~ '^https://(www\.|m\.)?(youtube\.com/(watch\?v=|shorts/|embed/)|youtu\.be/)[A-Za-z0-9_-]{11}([?&#][^[:space:]]*)?$'
       or char_length(_video) > 500 then
      raise exception 'esim_invalid_video: Видео — файл MP4, загруженный здесь, или ссылка на YouTube'
        using errcode = '22023', hint = 'invalid_video';
    end if;
  end if;
  if _enabled and _pay_ru is null then
    raise exception 'esim_payment_required: Чтобы открыть продажу, напишите, как оплатить' using errcode = '22023', hint = 'payment_required';
  end if;

  update public.esim_settings s
  set sales_enabled = _enabled, markup_percent = round(_markup, 2), low_balance_usd = round(_low, 2),
      alert_emails = _emails, payment_instructions_ru = _pay_ru, payment_instructions_en = _pay_en,
      payment_instructions_ky = _pay_ky, payment_qr_url = _qr, install_video_url = _video,
      -- A new threshold is checked at once.
      low_balance_alerted = case when round(_low, 2) = _old.low_balance_usd then s.low_balance_alerted else false end,
      balance_check_requested = s.balance_check_requested or round(_low, 2) <> _old.low_balance_usd,
      updated_at = now()
  where s.id
  returning * into _new;
  perform public.log_admin_action('esim.settings', 'esim_settings', null,
    to_jsonb(_old) - 'cron_secret' - 'balance_operations', to_jsonb(_new) - 'cron_secret' - 'balance_operations');
end
$$;
