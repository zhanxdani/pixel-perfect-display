-- ============ partner requests: «Станьте партнёром» ============
--
-- A company that wants to become a Tourricon partner sends a request from
-- /partnership (the «Станьте партнёром» card in the partners row leads
-- there): the kind of partnership, the company, a contact, a message and up
-- to five files (a presentation, a price list, a logo). Admins and
-- moderators read the requests in /admin/partner-requests, answer by email
-- and keep a status and an internal note (docs/partners.md, «Стать партнёром»).
--
-- Sending needs a signed-in, active account: the files go to the person's own
-- folder in Storage, and the limit (3 requests a day) is per account.
--
-- Storage: a PRIVATE bucket «partner-requests» (create it with the storage
-- tool; 10 MB a file). Files live under «<user id>/<uuid>.<ext>»: the owner
-- uploads and may delete a file that no request uses yet; the owner and staff
-- read (staff through signed links). Types: PDF, JPG, PNG, WebP, DOCX, XLSX,
-- PPTX — by the extension and by the type Storage records (metadata.mimetype,
-- null before the upload), as for the other user buckets.
--
-- Rights (20261106200000_cc_grants_hardening.sql): the table is closed to
-- anon and authenticated, everything goes through the functions below; none
-- of them is open to guests.

-- ---------- the table ----------
create table public.partner_requests (
  id uuid primary key default gen_random_uuid(),
  -- The sender's account; null once the account is deleted (the request stays).
  user_id uuid references public.profiles (id) on delete set null,
  kind text not null
    constraint partner_requests_kind_check
    check (kind in ('placement', 'ad', 'tours', 'services', 'other')),
  company text not null
    constraint partner_requests_company_check check (char_length(company) between 1 and 120),
  contact_name text not null
    constraint partner_requests_contact_name_check check (char_length(contact_name) between 1 and 80),
  email text not null
    constraint partner_requests_email_check
    check (char_length(email) <= 254 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone text
    constraint partner_requests_phone_check check (char_length(phone) <= 40),
  website text
    constraint partner_requests_website_check
    check (char_length(website) <= 300
           and website ~* '^https?://[[:alnum:]-]+(\.[[:alnum:]-]+)+(:[0-9]{1,5})?([/?#]\S*)?$'),
  message text not null
    constraint partner_requests_message_check check (char_length(message) between 10 and 4000),
  -- [{path, name, size, type}]: files in the partner-requests bucket.
  attachments jsonb not null default '[]'
    constraint partner_requests_attachments_check
    check (jsonb_typeof(attachments) = 'array' and jsonb_array_length(attachments) <= 5),
  lang text not null default 'ru'
    constraint partner_requests_lang_check check (lang in ('ru', 'en', 'ky')),
  status text not null default 'new'
    constraint partner_requests_status_check
    check (status in ('new', 'in_progress', 'accepted', 'declined', 'spam')),
  staff_note text
    constraint partner_requests_staff_note_check check (char_length(staff_note) <= 2000),
  handled_by uuid references public.profiles (id) on delete set null,
  handled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index partner_requests_status_idx on public.partner_requests (status, created_at desc);
create index partner_requests_user_idx on public.partner_requests (user_id, created_at desc);

create trigger partner_requests_set_updated_at before update on public.partner_requests
  for each row execute function public.set_updated_at();

alter table public.partner_requests enable row level security;
revoke all on table public.partner_requests from anon, authenticated;
grant all on table public.partner_requests to service_role;

-- ---------- errors ----------
-- Raises the error of a code: «code: русский текст» (docs/i18n.md, «Коды ошибок»).
create or replace function public.partner_request_raise(_code text)
returns void
language plpgsql
as $$
begin
  case _code
    when 'partner_request_invalid_data' then raise exception 'partner_request_invalid_data: Нет данных заявки' using errcode = 'P0001', hint = _code;
    when 'partner_request_invalid_kind' then raise exception 'partner_request_invalid_kind: Выберите формат сотрудничества' using errcode = 'P0001', hint = _code;
    when 'partner_request_invalid_company' then raise exception 'partner_request_invalid_company: Название компании — от 1 до 120 символов' using errcode = 'P0001', hint = _code;
    when 'partner_request_invalid_name' then raise exception 'partner_request_invalid_name: Имя контактного лица — от 1 до 80 символов' using errcode = 'P0001', hint = _code;
    when 'partner_request_invalid_email' then raise exception 'partner_request_invalid_email: Проверьте email' using errcode = 'P0001', hint = _code;
    when 'partner_request_invalid_phone' then raise exception 'partner_request_invalid_phone: Проверьте телефон' using errcode = 'P0001', hint = _code;
    when 'partner_request_invalid_website' then raise exception 'partner_request_invalid_website: Ссылка на сайт должна начинаться с http:// или https://' using errcode = 'P0001', hint = _code;
    when 'partner_request_invalid_message' then raise exception 'partner_request_invalid_message: Сообщение — от 10 до 4000 символов' using errcode = 'P0001', hint = _code;
    when 'partner_request_consent_required' then raise exception 'partner_request_consent_required: Нужно согласие на обработку данных' using errcode = 'P0001', hint = _code;
    when 'partner_request_too_many_files' then raise exception 'partner_request_too_many_files: Можно приложить не больше 5 файлов' using errcode = 'P0001', hint = _code;
    when 'partner_request_invalid_file' then raise exception 'partner_request_invalid_file: Файл не найден или не подходит: PDF, JPG, PNG, WebP, DOCX, XLSX или PPTX до 10 МБ' using errcode = 'P0001', hint = _code;
    when 'partner_request_rate_limited' then raise exception 'partner_request_rate_limited: Не больше 3 заявок в сутки. Попробуйте завтра' using errcode = 'P0001', hint = _code;
    when 'partner_request_not_found' then raise exception 'partner_request_not_found: Заявка не найдена' using errcode = 'P0001', hint = _code;
    when 'partner_request_invalid_status' then raise exception 'partner_request_invalid_status: Неизвестный статус заявки' using errcode = 'P0001', hint = _code;
    when 'partner_request_note_too_long' then raise exception 'partner_request_note_too_long: Заметка — до 2000 символов' using errcode = 'P0001', hint = _code;
    else raise exception 'partner_request_invalid_data: Ошибка заявки' using errcode = 'P0001', hint = _code;
  end case;
end
$$;
revoke all on function public.partner_request_raise(text) from public, anon, authenticated;

-- The file types a request takes: extension → the type Storage records.
create or replace function public.partner_request_file_type(_ext text)
returns text
language sql
immutable
as $$
  select case lower(_ext)
    when 'pdf' then 'application/pdf'
    when 'jpg' then 'image/jpeg'
    when 'jpeg' then 'image/jpeg'
    when 'png' then 'image/png'
    when 'webp' then 'image/webp'
    when 'docx' then 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    when 'xlsx' then 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    when 'pptx' then 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  end
$$;
revoke all on function public.partner_request_file_type(text) from public, anon;
grant execute on function public.partner_request_file_type(text) to authenticated;

-- A file of the current user that one of their requests already carries
-- (the storage rule: such a file is not deleted). Files in a person's folder
-- belong to that person's requests only, so nothing else is told.
create or replace function public.partner_request_file_used(_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.partner_requests r
    where r.user_id = auth.uid()
      and r.attachments @> jsonb_build_array(jsonb_build_object('path', _name))
  )
$$;
revoke all on function public.partner_request_file_used(text) from public, anon;
grant execute on function public.partner_request_file_used(text) to authenticated;

-- ---------- storage: the private partner-requests bucket ----------
drop policy if exists "partner requests own insert" on storage.objects;
create policy "partner requests own insert" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'partner-requests'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.is_active_user(auth.uid())
    and public.partner_request_file_type(storage.extension(name)) is not null
    and (metadata is null
         or lower(metadata ->> 'mimetype') = public.partner_request_file_type(storage.extension(name)))
  );

drop policy if exists "partner requests read" on storage.objects;
create policy "partner requests read" on storage.objects for select to authenticated
  using (
    bucket_id = 'partner-requests'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_moderator())
  );

drop policy if exists "partner requests own delete" on storage.objects;
create policy "partner requests own delete" on storage.objects for delete to authenticated
  using (
    bucket_id = 'partner-requests'
    and (storage.foldername(name))[1] = auth.uid()::text
    and not public.partner_request_file_used(name)
  );

-- ---------- sending ----------
-- p_data: {kind, company, contact_name, email, phone?, website?, message,
-- consent: true, lang?, files?: [{path, name}]}. The files are uploaded first
-- to partner-requests/<me>/<uuid>.<ext>. Returns the request's id.
create or replace function public.submit_partner_request(p_data jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _kind text;
  _company text;
  _name text;
  _email text;
  _phone text;
  _website text;
  _message text;
  _lang text;
  _files jsonb := '[]'::jsonb;
  _f jsonb;
  _path text;
  _label text;
  _ext text;
  _meta jsonb;
  _seen text[] := '{}';
  _id uuid;
begin
  if p_data is null or jsonb_typeof(p_data) <> 'object' then
    perform public.partner_request_raise('partner_request_invalid_data');
  end if;

  _kind := p_data ->> 'kind';
  if _kind is null or _kind not in ('placement', 'ad', 'tours', 'services', 'other') then
    perform public.partner_request_raise('partner_request_invalid_kind');
  end if;
  _company := btrim(coalesce(p_data ->> 'company', ''));
  if char_length(_company) not between 1 and 120 then
    perform public.partner_request_raise('partner_request_invalid_company');
  end if;
  _name := btrim(coalesce(p_data ->> 'contact_name', ''));
  if char_length(_name) not between 1 and 80 then
    perform public.partner_request_raise('partner_request_invalid_name');
  end if;
  _email := lower(btrim(coalesce(p_data ->> 'email', '')));
  if char_length(_email) > 254 or _email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    perform public.partner_request_raise('partner_request_invalid_email');
  end if;
  _phone := nullif(btrim(coalesce(p_data ->> 'phone', '')), '');
  if _phone is not null and (char_length(_phone) > 40 or _phone !~ '^\+?[0-9 ()-]+$'
      or char_length(regexp_replace(_phone, '\D', '', 'g')) < 6) then
    perform public.partner_request_raise('partner_request_invalid_phone');
  end if;
  _website := nullif(btrim(coalesce(p_data ->> 'website', '')), '');
  if _website is not null and _website !~* '^https?://' then
    _website := 'https://' || _website;
  end if;
  if _website is not null and (char_length(_website) > 300
      or _website !~* '^https?://[[:alnum:]-]+(\.[[:alnum:]-]+)+(:[0-9]{1,5})?([/?#]\S*)?$') then
    perform public.partner_request_raise('partner_request_invalid_website');
  end if;
  _message := btrim(coalesce(p_data ->> 'message', ''));
  if char_length(_message) not between 10 and 4000 then
    perform public.partner_request_raise('partner_request_invalid_message');
  end if;
  if coalesce(p_data -> 'consent', 'false'::jsonb) <> 'true'::jsonb then
    perform public.partner_request_raise('partner_request_consent_required');
  end if;
  _lang := coalesce(p_data ->> 'lang', 'ru');
  if _lang not in ('ru', 'en', 'ky') then
    _lang := 'ru';
  end if;

  -- One request at a time per person: the daily limit below holds.
  perform pg_advisory_xact_lock(hashtextextended('partner-request:' || _uid, 0));
  if (select count(*) from public.partner_requests r
      where r.user_id = _uid and r.created_at > now() - interval '24 hours') >= 3 then
    perform public.partner_request_raise('partner_request_rate_limited');
  end if;

  if p_data ? 'files' and jsonb_typeof(p_data -> 'files') <> 'array' then
    perform public.partner_request_raise('partner_request_invalid_file');
  end if;
  if jsonb_array_length(coalesce(p_data -> 'files', '[]'::jsonb)) > 5 then
    perform public.partner_request_raise('partner_request_too_many_files');
  end if;
  for _f in select * from jsonb_array_elements(coalesce(p_data -> 'files', '[]'::jsonb)) loop
    _path := _f ->> 'path';
    if _path is null
       or _path !~ ('^' || _uid::text || '/[0-9a-f-]{36}\.[a-z]{3,4}$')
       or _path = any (_seen) then
      perform public.partner_request_raise('partner_request_invalid_file');
    end if;
    _ext := lower(substring(_path from '\.([a-z]{3,4})$'));
    if not exists (select 1 from storage.objects o
                   where o.bucket_id = 'partner-requests' and o.name = _path) then
      perform public.partner_request_raise('partner_request_invalid_file');
    end if;
    select coalesce(o.metadata, '{}'::jsonb) into _meta
    from storage.objects o
    where o.bucket_id = 'partner-requests' and o.name = _path;
    if public.partner_request_file_type(_ext) is null
       or (_meta ->> 'mimetype' is not null
           and lower(_meta ->> 'mimetype') <> public.partner_request_file_type(_ext))
       or coalesce((_meta ->> 'size')::bigint, 0) > 10 * 1024 * 1024
       or public.partner_request_file_used(_path) then
      perform public.partner_request_raise('partner_request_invalid_file');
    end if;
    -- The name the sender's computer gave the file: shown to staff, never a path.
    _label := btrim(regexp_replace(coalesce(_f ->> 'name', ''), '[[:cntrl:]/\\]', '', 'g'));
    if _label = '' then
      _label := 'file.' || _ext;
    end if;
    _files := _files || jsonb_build_array(jsonb_build_object(
      'path', _path,
      'name', left(_label, 120),
      'size', (_meta ->> 'size')::bigint,
      'type', public.partner_request_file_type(_ext)));
    _seen := _seen || _path;
  end loop;

  insert into public.partner_requests
    (user_id, kind, company, contact_name, email, phone, website, message, attachments, lang)
  values (_uid, _kind, _company, _name, _email, _phone, _website, _message, _files, _lang)
  returning id into _id;
  return _id;
end
$$;
revoke all on function public.submit_partner_request(jsonb) from public, anon;
grant execute on function public.submit_partner_request(jsonb) to authenticated;

-- The sender's own requests, newest first: what they sent and the status
-- (not the staff's note).
create or replace function public.my_partner_requests()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', r.id, 'created_at', r.created_at, 'kind', r.kind, 'company', r.company,
      'status', case when r.status = 'spam' then 'declined' else r.status end,
      'files', jsonb_array_length(r.attachments))
    order by r.created_at desc), '[]'::jsonb)
  from public.partner_requests r
  where r.user_id = auth.uid() and auth.uid() is not null
$$;
revoke all on function public.my_partner_requests() from public, anon;
grant execute on function public.my_partner_requests() to authenticated;

-- ---------- staff: admins and moderators ----------
-- The requests with a status (null — all), newest first, and the count of
-- each status.
create or replace function public.staff_partner_requests(
  p_status text default null, p_limit integer default 50, p_offset integer default 0)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _items jsonb;
  _counts jsonb;
begin
  perform public.assert_moderator();
  if p_status is not null and p_status not in ('new', 'in_progress', 'accepted', 'declined', 'spam') then
    perform public.partner_request_raise('partner_request_invalid_status');
  end if;

  select coalesce(jsonb_agg(x.item order by x.created_at desc), '[]'::jsonb) into _items
  from (
    select r.created_at, jsonb_build_object(
        'id', r.id, 'created_at', r.created_at, 'updated_at', r.updated_at,
        'kind', r.kind, 'company', r.company, 'contact_name', r.contact_name,
        'email', r.email, 'phone', r.phone, 'website', r.website, 'message', r.message,
        'attachments', r.attachments, 'lang', r.lang, 'status', r.status,
        'staff_note', r.staff_note, 'handled_at', r.handled_at,
        'handled_by_name', h.name,
        'user_id', r.user_id, 'sender_name', s.name, 'sender_username', s.username) as item
    from public.partner_requests r
    left join public.profiles s on s.id = r.user_id
    left join public.profiles h on h.id = r.handled_by
    where p_status is null or r.status = p_status
    order by r.created_at desc
    limit least(greatest(coalesce(p_limit, 50), 1), 200)
    offset greatest(coalesce(p_offset, 0), 0)
  ) x;

  select jsonb_build_object(
      'new', count(*) filter (where status = 'new'),
      'in_progress', count(*) filter (where status = 'in_progress'),
      'accepted', count(*) filter (where status = 'accepted'),
      'declined', count(*) filter (where status = 'declined'),
      'spam', count(*) filter (where status = 'spam'),
      'all', count(*))
  into _counts
  from public.partner_requests;

  return jsonb_build_object('items', _items, 'counts', _counts);
end
$$;
revoke all on function public.staff_partner_requests(text, integer, integer) from public, anon;
grant execute on function public.staff_partner_requests(text, integer, integer) to authenticated;

-- The badge in the admin panel's nav: requests nobody has opened yet.
create or replace function public.staff_partner_requests_new()
returns integer
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.assert_moderator();
  return (select count(*)::integer from public.partner_requests where status = 'new');
end
$$;
revoke all on function public.staff_partner_requests_new() from public, anon;
grant execute on function public.staff_partner_requests_new() to authenticated;

-- A status and the internal note (null clears it); the journal keeps both.
create or replace function public.staff_set_partner_request(p_id uuid, p_status text, p_note text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_moderator();
  _old public.partner_requests%rowtype;
  _note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if p_status is null or p_status not in ('new', 'in_progress', 'accepted', 'declined', 'spam') then
    perform public.partner_request_raise('partner_request_invalid_status');
  end if;
  if char_length(_note) > 2000 then
    perform public.partner_request_raise('partner_request_note_too_long');
  end if;
  select * into _old from public.partner_requests where id = p_id for update;
  if not found then
    perform public.partner_request_raise('partner_request_not_found');
  end if;
  if _old.status = p_status and _old.staff_note is not distinct from _note then
    return;
  end if;
  update public.partner_requests
  set status = p_status, staff_note = _note, handled_by = _uid, handled_at = now()
  where id = p_id;
  perform public.log_admin_action('partner_request.update', 'partner_request', p_id,
    jsonb_build_object('company', _old.company, 'status', _old.status, 'staff_note', _old.staff_note),
    jsonb_build_object('company', _old.company, 'status', p_status, 'staff_note', _note));
end
$$;
revoke all on function public.staff_set_partner_request(uuid, text, text) from public, anon;
grant execute on function public.staff_set_partner_request(uuid, text, text) to authenticated;
