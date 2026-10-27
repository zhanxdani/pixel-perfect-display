create or replace function public.esim_alert(_kind text, _key text, _order_id uuid, _data jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _to text[];
begin
  select s.alert_emails into _to from public.esim_settings s where s.id;
  if coalesce(cardinality(_to), 0) = 0 then
    select array_agg(distinct lower(u.email::text)) into _to
    from public.profiles p
    join auth.users u on u.id = p.id
    where p.is_admin and p.status = 'active' and u.email is not null;
  end if;
  insert into public.esim_emails (dedupe_key, kind, to_email, lang, order_id, data)
  select _kind || ':' || _key || ':' || lower(e), _kind, e, 'ru', _order_id, coalesce(_data, '{}'::jsonb)
  from unnest(coalesce(_to, '{}')) e
  on conflict (dedupe_key) do nothing;
end
$$;