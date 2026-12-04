-- ============ The address of the site in emails and Telegram: tourricon.com ============
-- tourricon.com is the one address of the site (src/lib/site.ts); tourricon.app,
-- its address until November 2026, only answers 301. The links that the
-- workers put in emails and in Telegram messages are built from site_url of
-- their settings, which still said https://tourricon.app (the defaults of
-- esim_settings, booking_email_settings and telegram_settings, and the value
-- set in contest_email_settings): every such link went through the redirect.
--
-- 1) The four settings: https://tourricon.app (or its www) becomes
--    https://tourricon.com. Any other value (a preview, a value set by hand)
--    stays as it is.
-- 2) The defaults of the three columns that have one: https://tourricon.com.

update public.contest_email_settings set site_url = 'https://tourricon.com'
where site_url in ('https://tourricon.app', 'https://www.tourricon.app');
update public.esim_settings set site_url = 'https://tourricon.com'
where site_url in ('https://tourricon.app', 'https://www.tourricon.app');
update public.booking_email_settings set site_url = 'https://tourricon.com'
where site_url in ('https://tourricon.app', 'https://www.tourricon.app');
update public.telegram_settings set site_url = 'https://tourricon.com'
where site_url in ('https://tourricon.app', 'https://www.tourricon.app');

alter table public.esim_settings alter column site_url set default 'https://tourricon.com';
alter table public.booking_email_settings alter column site_url set default 'https://tourricon.com';
alter table public.telegram_settings alter column site_url set default 'https://tourricon.com';

insert into public.cc_migration_marks(name) values ('20261204120000_cc_site_url_tourricon_com') on conflict do nothing;
