-- «О нас»: строка настроек читается с сайта через функцию, а не напрямую
-- (docs/about.md, «Чтение настроек»).
--
-- Политика «about settings read» (0028_cc_about.sql) отдавала строку
-- about_settings целиком любому: вместе с почтой для инвесторов и ссылкой на
-- презентацию даже тогда, когда блок инвесторов выключен или презентация не
-- публична. Страница сама решала, что показывать, но через API поля были
-- видны. Теперь таблицу напрямую читает только администратор (/admin/about),
-- а сайт получает строку из about_public_settings(), где эти поля пусты,
-- пока их не включили.

drop policy "about settings read" on public.about_settings;
create policy "about settings admin read" on public.about_settings
  for select to authenticated using ((select public.is_admin()));

-- Строка настроек для страницы: investor_email — только при включённом блоке
-- инвесторов, investor_deck_url — только при публичной презентации,
-- hiring_url — только при включённых вакансиях.
create or replace function public.about_public_settings()
returns setof public.about_settings
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _s public.about_settings;
begin
  select * into _s from public.about_settings s where s.id;
  if not found then
    return;
  end if;
  if not _s.investor_enabled then
    _s.investor_email := null;
    _s.investor_deck_url := null;
  end if;
  if not _s.investor_deck_public then
    _s.investor_deck_url := null;
  end if;
  if not _s.hiring_enabled then
    _s.hiring_url := null;
  end if;
  return next _s;
end
$$;
revoke all on function public.about_public_settings() from public;
grant execute on function public.about_public_settings() to anon, authenticated, service_role;
