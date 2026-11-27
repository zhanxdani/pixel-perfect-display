-- Анкета «Стать продавцом» снова открыта (docs/shop.md, «Как магазин появляется»).
--
-- Магазин или прокат сам отправляет анкету с фото документа, команда её
-- одобряет или отклоняет с причиной. Команда по-прежнему может и сама завести
-- магазин аккаунту по @никнейму. Анкету закрыли 20 ноября
-- (20261121100000_cc_shop_staff_only.sql); таблица, проверка и одобрение
-- остались, здесь они снова доступны — с правилами, которых тогда не было:
--
-- 1) submit_shop_seller_application — снова для вошедших (гостям нет).
-- 2) Пока раздел скрыт (переключатель «shop»), анкета не принимается:
--    shop_closed, как и заявка туриста (20261126230000_cc_shop_closed_rules.sql).
--    Команда видит раздел и может попробовать.
-- 3) Документ снова загружается в свою папку бакета shop-documents, но не без
--    счёта (аудит HA-0016): только пока раздел открыт, у аккаунта нет магазина
--    и анкеты на рассмотрении, и не больше 3 файлов, которых нет ни в одной
--    анкете. Тип и размер — как раньше: JPG, PNG или PDF до 10 МБ.
-- 4) Ответ тому, у кого нет магазина, снова ведёт к анкете.
-- 5) Новая анкета — сообщение в Telegram администраторам и модераторам:
--    «shop_application_new» с кнопкой «Открыть анкеты».
--
-- Повторный запуск ничего не меняет.

-- ---------- 1) анкета для вошедших ----------
revoke all on function public.submit_shop_seller_application(jsonb) from public, anon;
grant execute on function public.submit_shop_seller_application(jsonb) to authenticated;

-- ---------- 2) раздел скрыт — анкета не принимается ----------
create or replace function public._shop_applications_open()
returns trigger
language plpgsql
security definer
set search_path = public
as $function$
begin
  -- Без человека (миграция, команда в SQL) — как есть.
  if auth.uid() is not null and not public.site_flag('shop') and not coalesce(public.is_moderator(), false) then
    raise exception 'shop_closed: Раздел «Снаряжение» временно закрыт'
      using errcode = '22023', hint = 'shop_closed';
  end if;
  return new;
end
$function$;

drop trigger if exists shop_applications_open on public.shop_seller_applications;
create trigger shop_applications_open
  before insert on public.shop_seller_applications
  for each row execute function public._shop_applications_open();

-- ---------- 3) документ: в свою папку и со счётом ----------
-- Может ли вошедший сейчас загрузить документ анкеты.
create or replace function public.shop_document_upload_allowed()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null
    and public.is_active_user(auth.uid())
    and (public.site_flag('shop') or coalesce(public.is_moderator(), false))
    and not exists (select 1 from public.shop_sellers s where s.user_id = auth.uid())
    and not exists (select 1 from public.shop_seller_applications a
      where a.user_id = auth.uid() and a.status = 'new')
    and (select count(*) from storage.objects o
      where o.bucket_id = 'shop-documents'
        and o.name like auth.uid()::text || '/%'
        and not exists (select 1 from public.shop_seller_applications a where a.document_path = o.name)) < 3
$$;

drop policy if exists "shop documents own insert" on storage.objects;
create policy "shop documents own insert" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'shop-documents'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.shop_document_type(storage.extension(name)) is not null
    and (metadata is null
         or lower(metadata ->> 'mimetype') = public.shop_document_type(storage.extension(name)))
    and public.shop_document_upload_allowed()
  );

-- ---------- 4) ответ тому, у кого нет магазина ----------
-- Из 20261126234000_cc_shop_seller_only_text.sql, другой только текст.
create or replace function public.shop_my_seller(_write boolean default false)
returns public.shop_sellers
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _s public.shop_sellers;
begin
  select * into _s from public.shop_sellers s where s.user_id = _uid;
  if not found then
    raise exception 'shop_seller_only: Только для магазинов. Подайте заявку «Стать продавцом»'
      using errcode = '42501', hint = 'seller_only';
  end if;
  if _write and not _s.is_active then
    raise exception 'shop_seller_inactive: Магазин выключен. Напишите нам, чтобы включить его снова'
      using errcode = '42501', hint = 'seller_inactive';
  end if;
  return _s;
end
$$;

-- ---------- 5) новая анкета — команде в Telegram ----------
alter table public.telegram_shop_notifications
  drop constraint if exists telegram_shop_notifications_kind_check;
alter table public.telegram_shop_notifications
  add constraint telegram_shop_notifications_kind_check check (kind in (
    'shop_request_new', 'shop_request_status', 'shop_application_result', 'shop_item_reviewed',
    'shop_review_new', 'shop_application_new'));

create or replace function public._shop_application_new_notify()
returns trigger
language plpgsql
security definer
set search_path = public
as $function$
declare
  _staff record;
  _data jsonb;
begin
  _data := jsonb_build_object(
    'application_id', new.id,
    'name', new.name,
    'kind', new.kind,
    'city', new.city,
    'account', (select coalesce('@' || p.username, p.name) from public.profiles p where p.id = new.user_id));
  for _staff in
    select p.id from public.profiles p
    where (p.is_admin or p.is_moderator) and p.status = 'active' and p.id <> new.user_id
  loop
    perform public.shop_account_notify(_staff.id, 'shop_application_new',
      'shop_app:' || new.id || ':new:' || _staff.id, 'ru', _data);
  end loop;
  return null;
end
$function$;

drop trigger if exists shop_application_new_notify on public.shop_seller_applications;
create trigger shop_application_new_notify
  after insert on public.shop_seller_applications
  for each row execute function public._shop_application_new_notify();

-- ---------- права ----------
revoke all on function public._shop_applications_open() from public, anon, authenticated;
revoke all on function public._shop_application_new_notify() from public, anon, authenticated;
revoke all on function public.shop_my_seller(boolean) from public, anon, authenticated;
-- Политика бакета зовёт функцию от имени того, кто загружает.
revoke all on function public.shop_document_upload_allowed() from public, anon;
grant execute on function public.shop_document_upload_allowed() to authenticated;
