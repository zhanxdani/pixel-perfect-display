-- The site has its own domain now: links in contest emails (pages and the
-- one-click unsubscribe) point to https://tourricon.app (docs/contests.md,
-- «Письма»). Data only: no functions, triggers or policies change.
update public.contest_email_settings
set site_url = 'https://tourricon.app'
where id;
