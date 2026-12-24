-- Приложение для Android с сайта (docs/android-app.md, «Выпуск на сайт»).
--
--   1. Открытое хранилище «app»: файл приложения (.apk) и рядом описание версии
--      android.json. Скачивает любой. Кладёт только выпуск из GitHub ключом
--      service_role: правил записи нет ни для кого.
--   2. Флаг выкатки «android_app» (docs/flags.md): страница /app и входы на неё.

do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('app', 'app', true, 52428800, array['application/vnd.android.package-archive', 'application/json'])
    on conflict (id) do nothing;
  end if;
end
$$;

alter table public.site_flags drop constraint if exists site_flags_key_check;
alter table public.site_flags add constraint site_flags_key_check
  check (key in ('shop_rent', 'investors_link', 'shop', 'agents_credit',
    'weather_widget', 'web_push', 'organizer_analytics', 'participants_list',
    'reply_templates', 'review_diff',
    'battle', 'xp_claims', 'league_discounts',
    'battle_nav', 'hike_guides',
    'hotels', 'android_app'));
insert into public.site_flags (key, is_on, audience) values ('android_app', false, 'off')
on conflict (key) do nothing;

insert into public.cc_migration_marks(name) values ('20261224120000_cc_android_app') on conflict do nothing;
