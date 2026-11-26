-- A blocked account's shop leaves the storefront, as a blocked organizer's
-- tours do (docs/shop.md, «Заблокированный аккаунт»; docs/dual-mode.md;
-- health audit HA-0006).
--
-- The shop's public functions (20261119180000_cc_shop.sql and after) look at
-- shop_sellers.is_active only. 20261120100000_cc_shop_sellers.sql tied shops
-- to accounts, and a blocked account could no longer open its cabinet — but
-- its shop stayed on the site and went on taking requests nobody could read.
--
-- The rule is kept where every function already looks: blocking the account
-- switches its shop off, unblocking switches it back on.
--
--   * shop_sellers.blocked_off — «off because the account is blocked»: only
--     such a shop comes back with the account. A shop the staff switched off
--     before the block stays off after it.
--   * The trigger profiles_shop_follows_block on profiles.status does both
--     ways. Shops of accounts that are blocked today are switched off here.
--   * A shop the staff switch on by hand while its account is blocked stays
--     on: that is their decision, written in the journal as any other.
--
-- And the files: a blocked account deleted its own files in shop-media and
-- shop-documents, while docs/dual-mode.md says it can do nothing — the other
-- buckets' policies check is_active_user. The two delete policies do now.
--
-- Running this again changes nothing.

alter table public.shop_sellers add column if not exists blocked_off boolean not null default false;

create or replace function public._profiles_shop_follows_block()
returns trigger
language plpgsql
security definer
set search_path = public
as $function$
begin
  if new.status = 'blocked' and old.status is distinct from 'blocked' then
    update public.shop_sellers s set is_active = false, blocked_off = true
    where s.user_id = new.id and s.is_active;
  elsif old.status = 'blocked' and new.status = 'active' then
    update public.shop_sellers s set is_active = true, blocked_off = false
    where s.user_id = new.id and s.blocked_off;
  end if;
  return null;
end
$function$;

drop trigger if exists profiles_shop_follows_block on public.profiles;
create trigger profiles_shop_follows_block after update of status on public.profiles
  for each row execute function public._profiles_shop_follows_block();

revoke all on function public._profiles_shop_follows_block() from public, anon, authenticated;

-- Accounts blocked before this migration.
update public.shop_sellers s set is_active = false, blocked_off = true
from public.profiles p
where p.id = s.user_id and p.status = 'blocked' and s.is_active;

-- ---------- files ----------

drop policy if exists "shop media delete" on storage.objects;
create policy "shop media delete" on storage.objects for delete to authenticated
  using (
    bucket_id = 'shop-media'
    and public.is_active_user(auth.uid())
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_moderator())
    and not public.shop_media_used(name)
  );

drop policy if exists "shop documents delete" on storage.objects;
create policy "shop documents delete" on storage.objects for delete to authenticated
  using (
    bucket_id = 'shop-documents'
    and public.is_active_user(auth.uid())
    and (
      ((storage.foldername(name))[1] = auth.uid()::text and public.shop_document_state(name) is null)
      or (public.is_moderator() and coalesce(public.shop_document_state(name), 'rejected') = 'rejected')
    )
  );
