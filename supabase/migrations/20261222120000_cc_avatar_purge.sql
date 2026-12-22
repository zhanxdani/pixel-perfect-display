-- ============ Фото профиля удалённого аккаунта — в очередь ============
--
-- docs/account-deletion.md, «Файл фото». До этой миграции файл из бакета
-- avatars удаляла страница, до вызова delete_own_account(): закрытая посреди
-- удаления вкладка оставляла без фото аккаунт, который база не удалила. Теперь
-- файлы папки аккаунта встают в очередь storage_purge вместе с удалением
-- профиля, в той же транзакции: отказали — в очереди пусто и фото на месте.
-- Удаляет их telegram-notify (docs/trash.md).
--
-- Приложения и открытые вкладки, которые ещё удаляют файл сами, работают как
-- раньше: к удалению профиля папка пуста, и в очередь вставать нечему.
--
-- Свой триггер, а не правка _profiles_forget, как profiles_forget_xp_claims
-- (20261207140000_cc_xp_claims.sql). Повторный запуск ничего не меняет.

create or replace function public._profiles_forget_avatars()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if to_regclass('storage.objects') is not null then
    insert into public.storage_purge (bucket, path)
    select 'avatars', o.name from storage.objects o
    where o.bucket_id = 'avatars' and o.name like old.id::text || '/%'
    on conflict (bucket, path) do nothing;
  end if;
  return old;
end
$$;
revoke all on function public._profiles_forget_avatars() from public, anon, authenticated;

drop trigger if exists profiles_forget_avatars on public.profiles;
create trigger profiles_forget_avatars
  before delete on public.profiles
  for each row execute function public._profiles_forget_avatars();

insert into public.cc_migration_marks(name) values ('20261222120000_cc_avatar_purge') on conflict do nothing;
