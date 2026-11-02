-- Видеоуроки «Как пользоваться Tourricon» (docs/tutorials.md).
--
-- Страница /tutorials показывает короткие вертикальные видео: как
-- зарегистрироваться, найти тур, отправить заявку, добавить тур и так далее.
-- Ролики снимает и загружает админ в /admin/tutorials; каркас страницы
-- (порядок, названия и описания на трёх языках) живёт в таблице
-- tutorial_videos. Видео — MP4 в site-media/tutorials/ (до 15 МБ, как у
-- остальных видео сайта) или ссылка на YouTube; постер — фото в той же папке.
--
-- Шесть пунктов каркаса создаются сразу, без видео: страница показывает их
-- как «Скоро», а админ дописывает тексты и подставляет ролики.

-- ---------- таблица ----------
create or replace function public.tutorial_youtube_ok(_url text)
returns boolean
language sql
immutable
set search_path = public
as $$
  select _url is null
    or _url ~ '^https://(www\.|m\.)?(youtube\.com/(watch\?v=|shorts/|embed/)|youtu\.be/)[A-Za-z0-9_-]{11}([?&#][^ ]*)?$'
$$;
revoke all on function public.tutorial_youtube_ok(text) from public, anon, authenticated;

create table public.tutorial_videos (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique constraint tutorial_videos_slug_check check (slug ~ '^[a-z0-9][a-z0-9-]{0,59}$'),
  audience text not null default 'tourist' constraint tutorial_videos_audience_check check (audience in ('tourist', 'organizer')),
  title_ru text not null constraint tutorial_videos_title_ru_check check (char_length(title_ru) between 1 and 120),
  title_en text constraint tutorial_videos_title_en_check check (char_length(title_en) <= 120),
  title_ky text constraint tutorial_videos_title_ky_check check (char_length(title_ky) <= 120),
  description_ru text constraint tutorial_videos_description_ru_check check (char_length(description_ru) <= 600),
  description_en text constraint tutorial_videos_description_en_check check (char_length(description_en) <= 600),
  description_ky text constraint tutorial_videos_description_ky_check check (char_length(description_ky) <= 600),
  video_url text constraint tutorial_videos_video_check check (char_length(video_url) between 1 and 1000),
  youtube_url text constraint tutorial_videos_youtube_check check (public.tutorial_youtube_ok(youtube_url)),
  poster_url text constraint tutorial_videos_poster_check check (char_length(poster_url) between 1 and 1000),
  duration_seconds integer constraint tutorial_videos_duration_check check (duration_seconds between 1 and 3600),
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index tutorial_videos_order_idx on public.tutorial_videos (sort_order, created_at);

alter table public.tutorial_videos enable row level security;
revoke all on public.tutorial_videos from anon, authenticated;
grant select on public.tutorial_videos to anon, authenticated;
grant all on public.tutorial_videos to service_role;
-- Гость видит показанные уроки; админ — ещё и скрытые. Для anon is_admin()
-- не вызывается: у него нет права на эту функцию.
create policy "tutorials read shown" on public.tutorial_videos
  for select to anon using (is_active);
create policy "tutorials read" on public.tutorial_videos
  for select to authenticated using (is_active or (select public.is_admin()));

-- ---------- site_media_in_use: видео и постеры уроков заняты ----------
-- Та же сигнатура, что в 0012_cc_living_home.sql; все прежние ветки на месте.
create or replace function public.site_media_in_use(_path text)
returns boolean
language sql
stable
set search_path = public
as $$
  select exists (
      select 1 from public.site_hero_media h
      where _path in (public.site_media_path(h.image_url), public.site_media_path(h.mobile_image_url),
        public.site_media_path(h.video_mp4_url), public.site_media_path(h.video_webm_url),
        public.site_media_path(h.poster_url)))
    or exists (select 1 from public.categories c where public.site_media_path(c.cover_url) = _path)
    or exists (select 1 from public.home_hero_slides s where public.site_media_path(s.image_url) = _path)
    or exists (select 1 from public.partners p where public.site_media_path(p.logo_url) = _path)
    or exists (select 1 from public.about_team_members m where public.site_media_path(m.photo_url) = _path)
    or exists (select 1 from public.about_settings s
      where _path in (public.site_media_path(s.hero_image_url), public.site_media_path(s.investor_deck_url)))
    or exists (select 1 from public.tutorial_videos v
      where _path in (public.site_media_path(v.video_url), public.site_media_path(v.poster_url)))
$$;

-- ---------- помощники ----------
-- Текстовое поле p_data: обрезано, пустое → null, не длиннее _max.
create or replace function public.tutorial_text(_data jsonb, _key text, _max integer)
returns text
language plpgsql
immutable
set search_path = public
as $$
declare
  _v text := nullif(btrim(coalesce(_data ->> _key, '')), '');
begin
  if char_length(_v) > _max then
    raise exception 'tutorial_text_too_long: Поле «%» — не больше % символов', _key, _max using errcode = '22023', hint = 'text_too_long';
  end if;
  return _v;
end
$$;
revoke all on function public.tutorial_text(jsonb, text, integer) from public, anon, authenticated;

-- ---------- админ: создать или изменить урок ----------
-- p_data: title_ru (обязательно), title_en, title_ky, description_*, slug
-- (пусто — из русского названия, при совпадении -2, -3…), audience
-- (tourist | organizer), video_url (MP4 из site-media/tutorials/),
-- youtube_url, poster_url (фото из той же папки), duration_seconds,
-- is_active. Поля, которых нет в запросе, считаются пустыми: форма
-- присылает всё целиком. Новый урок встаёт в конец списка.
create or replace function public.admin_save_tutorial(p_id uuid, p_data jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
  _old public.tutorial_videos;
  _new public.tutorial_videos;
  _title text;
  _slug text;
  _base text;
  _audience text;
  _video text;
  _youtube text;
  _poster text;
  _duration integer;
  _active boolean;
  _n integer := 1;
begin
  if p_data is null or jsonb_typeof(p_data) <> 'object' then
    raise exception 'tutorial_invalid_data: Нет данных для сохранения' using errcode = '22023', hint = 'invalid_data';
  end if;

  if p_id is not null then
    select * into _old from public.tutorial_videos where id = p_id for update;
    if not found then
      raise exception 'tutorial_not_found: Урок не найден' using errcode = '22023', hint = 'not_found';
    end if;
  end if;

  _title := public.tutorial_text(p_data, 'title_ru', 120);
  if _title is null then
    raise exception 'tutorial_invalid_title: Укажите название урока — от 1 до 120 символов' using errcode = '22023', hint = 'invalid_title';
  end if;

  _audience := coalesce(nullif(btrim(coalesce(p_data ->> 'audience', '')), ''), 'tourist');
  if _audience not in ('tourist', 'organizer') then
    raise exception 'tutorial_invalid_audience: Раздел — tourist (туристам) или organizer (организаторам)' using errcode = '22023', hint = 'invalid_audience';
  end if;

  _youtube := nullif(btrim(coalesce(p_data ->> 'youtube_url', '')), '');
  if not public.tutorial_youtube_ok(_youtube) then
    raise exception 'tutorial_invalid_youtube: Ссылка на YouTube — вида https://youtu.be/… или https://youtube.com/watch?v=…' using errcode = '22023', hint = 'invalid_youtube';
  end if;

  _video := nullif(btrim(coalesce(p_data ->> 'video_url', '')), '');
  if _video is not null and (_old.id is null or _video is distinct from _old.video_url) then
    perform public.site_media_check(_video, 'tutorials', 'mp4');
  end if;
  _poster := nullif(btrim(coalesce(p_data ->> 'poster_url', '')), '');
  if _poster is not null and (_old.id is null or _poster is distinct from _old.poster_url) then
    perform public.site_media_check(_poster, 'tutorials', 'image');
  end if;

  if jsonb_typeof(p_data -> 'duration_seconds') = 'number' then
    _duration := round((p_data ->> 'duration_seconds')::numeric)::integer;
  elsif nullif(btrim(coalesce(p_data ->> 'duration_seconds', '')), '') is not null then
    raise exception 'tutorial_invalid_duration: Длительность — целое число секунд от 1 до 3600' using errcode = '22023', hint = 'invalid_duration';
  end if;
  if _duration is not null and _duration not between 1 and 3600 then
    raise exception 'tutorial_invalid_duration: Длительность — целое число секунд от 1 до 3600' using errcode = '22023', hint = 'invalid_duration';
  end if;

  _active := case jsonb_typeof(p_data -> 'is_active') when 'boolean' then (p_data ->> 'is_active')::boolean else coalesce(_old.is_active, true) end;

  -- Адрес: свой или из названия.
  _slug := nullif(btrim(coalesce(p_data ->> 'slug', '')), '');
  if _slug is not null then
    if _slug !~ '^[a-z0-9][a-z0-9-]{0,59}$' then
      raise exception 'tutorial_invalid_slug: Адрес — строчные латинские буквы, цифры и дефис, до 60 символов' using errcode = '22023', hint = 'invalid_slug';
    end if;
    if exists (select 1 from public.tutorial_videos t where t.slug = _slug and t.id is distinct from p_id) then
      raise exception 'tutorial_slug_taken: Такой адрес урока уже занят' using errcode = '22023', hint = 'slug_taken';
    end if;
  elsif _old.id is not null then
    _slug := _old.slug;
  else
    _base := coalesce(nullif(rtrim(left(public.slugify(_title), 56), '-'), ''), 'video');
    _slug := _base;
    while exists (select 1 from public.tutorial_videos t where t.slug = _slug) loop
      _n := _n + 1;
      _slug := _base || '-' || _n;
    end loop;
  end if;

  if _old.id is null then
    insert into public.tutorial_videos (
      slug, audience, title_ru, title_en, title_ky,
      description_ru, description_en, description_ky,
      video_url, youtube_url, poster_url, duration_seconds, is_active, sort_order)
    values (
      _slug, _audience, _title,
      public.tutorial_text(p_data, 'title_en', 120), public.tutorial_text(p_data, 'title_ky', 120),
      public.tutorial_text(p_data, 'description_ru', 600), public.tutorial_text(p_data, 'description_en', 600),
      public.tutorial_text(p_data, 'description_ky', 600),
      _video, _youtube, _poster, _duration, _active,
      coalesce((select max(sort_order) from public.tutorial_videos), 0) + 1)
    returning * into _new;
    perform public.log_admin_action('tutorial.create', 'tutorial_video', _new.id, null, to_jsonb(_new));
  else
    update public.tutorial_videos set
      slug = _slug,
      audience = _audience,
      title_ru = _title,
      title_en = public.tutorial_text(p_data, 'title_en', 120),
      title_ky = public.tutorial_text(p_data, 'title_ky', 120),
      description_ru = public.tutorial_text(p_data, 'description_ru', 600),
      description_en = public.tutorial_text(p_data, 'description_en', 600),
      description_ky = public.tutorial_text(p_data, 'description_ky', 600),
      video_url = _video,
      youtube_url = _youtube,
      poster_url = _poster,
      duration_seconds = _duration,
      is_active = _active,
      updated_at = now()
    where id = p_id
    returning * into _new;
    if to_jsonb(_old) - 'updated_at' is distinct from to_jsonb(_new) - 'updated_at' then
      perform public.log_admin_action('tutorial.update', 'tutorial_video', _new.id, to_jsonb(_old), to_jsonb(_new));
    end if;
  end if;
  return _new.id;
end
$$;

-- ---------- админ: удалить урок ----------
-- Возвращает адреса файлов, которые больше никому не нужны и которые
-- интерфейс удаляет из хранилища.
create or replace function public.admin_delete_tutorial(p_id uuid)
returns text[]
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
  _row public.tutorial_videos;
  _free text[] := '{}';
begin
  delete from public.tutorial_videos where id = p_id returning * into _row;
  if not found then
    raise exception 'tutorial_not_found: Урок не найден' using errcode = '22023', hint = 'not_found';
  end if;
  perform public.log_admin_action('tutorial.delete', 'tutorial_video', _row.id, to_jsonb(_row), null);
  if _row.video_url is not null and not public.site_media_in_use(public.site_media_path(_row.video_url)) then
    _free := _free || _row.video_url;
  end if;
  if _row.poster_url is not null and not public.site_media_in_use(public.site_media_path(_row.poster_url)) then
    _free := _free || _row.poster_url;
  end if;
  return _free;
end
$$;

-- ---------- админ: порядок ----------
create or replace function public.admin_reorder_tutorials(p_ids uuid[])
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_admin();
  _before text;
  _after text;
begin
  if p_ids is null
     or cardinality(p_ids) <> (select count(*) from public.tutorial_videos)
     or (select count(distinct x) from unnest(p_ids) x) <> cardinality(p_ids)
     or exists (select 1 from unnest(p_ids) x where not exists (select 1 from public.tutorial_videos t where t.id = x)) then
    raise exception 'tutorial_invalid_order: Список уроков изменился — обновите страницу' using errcode = '22023', hint = 'invalid_order';
  end if;
  select string_agg(t.title_ru, ', ' order by t.sort_order, t.created_at) into _before from public.tutorial_videos t;
  update public.tutorial_videos t set sort_order = o.n, updated_at = now()
  from unnest(p_ids) with ordinality as o(id, n)
  where t.id = o.id and t.sort_order is distinct from o.n::integer;
  select string_agg(t.title_ru, ', ' order by t.sort_order, t.created_at) into _after from public.tutorial_videos t;
  if _before is distinct from _after then
    perform public.log_admin_action('tutorial.reorder', 'tutorial_video', null,
      jsonb_build_object('order', _before), jsonb_build_object('order', _after));
  end if;
end
$$;

revoke all on function public.admin_save_tutorial(uuid, jsonb) from public, anon;
revoke all on function public.admin_delete_tutorial(uuid) from public, anon;
revoke all on function public.admin_reorder_tutorials(uuid[]) from public, anon;
grant execute on function public.admin_save_tutorial(uuid, jsonb) to authenticated;
grant execute on function public.admin_delete_tutorial(uuid) to authenticated;
grant execute on function public.admin_reorder_tutorials(uuid[]) to authenticated;

-- ---------- каркас: шесть уроков без видео ----------
insert into public.tutorial_videos (slug, audience, sort_order, title_ru, title_en, title_ky, description_ru, description_en, description_ky) values
  ('register', 'tourist', 1,
    'Как зарегистрироваться', 'How to sign up', 'Кантип катталуу керек',
    'Откройте tourricon.app, выберите «Хочу путешествовать» или «Хочу проводить туры», заполните имя, email и пароль и подтвердите почту по ссылке из письма.',
    'Open tourricon.app, choose “I want to travel” or “I run tours”, fill in your name, email and password, then confirm the email with the link we send.',
    'tourricon.app ачып, «Саякаттагым келет» же «Тур өткөргүм келет» дегенди тандаңыз, атыңызды, email жана сырсөздү толтуруп, каттан келген шилтеме аркылуу почтаңызды ырастаңыз.'),
  ('find-tour', 'tourist', 2,
    'Как найти интересный тур', 'How to find a tour', 'Кызыктуу турду кантип табуу керек',
    'Вкладка «Поиск»: ищите по названию или месту, отмечайте регионы на схеме, уточняйте тип тура, длительность, цену и рейтинг, сортируйте результаты.',
    'The “Search” tab: search by name or place, pick regions on the map, narrow down by tour type, duration, price and rating, and sort the results.',
    '«Издөө» өтмөгү: аталышы же жери боюнча издеңиз, схемадан аймактарды белгилеңиз, тур түрүн, узактыгын, баасын жана рейтингин тактаңыз, жыйынтыктарды иреттеңиз.'),
  ('tour-page', 'tourist', 3,
    'Как посмотреть подробности тура', 'How to read a tour page', 'Тур жөнүндө толук маалыматты кантип көрүү керек',
    'Галерея на весь экран, главное о туре — длительность, группа, сложность, старт, — программа по дням, что включено, отзывы и организатор.',
    'The full-screen gallery, the key facts — duration, group size, difficulty, start — the day-by-day programme, what is included, reviews and the organizer.',
    'Толук экрандагы галерея, тур жөнүндө негизгиси — узактыгы, топ, татаалдыгы, башталышы, — күндөр боюнча программа, эмне кирет, пикирлер жана уюштуруучу.'),
  ('send-request', 'tourist', 4,
    'Как отправить заявку организатору', 'How to send a request', 'Уюштуруучуга табышкерди кантип жөнөтүү керек',
    'Нажмите «Оставить заявку», выберите дату и число людей, оставьте телефон и комментарий. Ответ организатора — в течение 48 часов, статус — во вкладке «Поездки».',
    'Tap “Send a request”, choose the date and the number of people, leave your phone and a comment. The organizer answers within 48 hours; the status is in the “Trips” tab.',
    '«Табышкер калтыруу» баскычын басып, күндү жана адам санын тандаңыз, телефонуңузду жана комментарий калтырыңыз. Уюштуруучунун жообу — 48 сааттын ичинде, абалы — «Сапарлар» өтмөгүндө.'),
  ('add-tour', 'organizer', 5,
    'Как организатору добавить тур', 'How to add a tour', 'Уюштуруучу турду кантип кошот',
    'Перейдите в режим организатора и нажмите «Создать тур»: основное, фото, формат и логистика, программа по дням. После отправки на модерацию тур появится в каталоге.',
    'Switch to organizer mode and tap “Create a tour”: the basics, photos, format and logistics, the day-by-day programme. After moderation the tour appears in the catalogue.',
    'Уюштуруучу режимине өтүп, «Тур түзүү» баскычын басыңыз: негизгиси, сүрөттөр, формат жана логистика, күндөр боюнча программа. Модерациядан кийин тур каталогдо пайда болот.'),
  ('manage-tours', 'organizer', 6,
    'Как редактировать туры и управлять заявками', 'How to manage tours and requests', 'Турларды кантип түзөтүү жана табышкерлерди башкаруу керек',
    '«Мои туры»: статусы и редактирование. Вкладка «Заявки»: откройте заявку, примите или отклоните её — турист сразу увидит статус, а связаться с ним можно в WhatsApp в один тап.',
    '“My tours”: statuses and editing. The “Requests” tab: open a request, accept or decline it — the traveller sees the status at once, and WhatsApp is one tap away.',
    '«Менин турларым»: абалдары жана түзөтүү. «Табышкерлер» өтмөгү: табышкерди ачып, кабыл алыңыз же четке кагыңыз — саякатчы абалын дароо көрөт, ал эми WhatsApp аркылуу бир басуу менен байланышса болот.');
