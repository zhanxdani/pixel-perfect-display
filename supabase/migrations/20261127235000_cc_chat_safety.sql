-- Безопасность переписки, шаг 1 (docs/chat-safety.md).
--
-- 1) _chat_flags(текст) — признаки риска в сообщении: link (ссылка не на
--    Tourricon), card (номер карты, проверка Луна), crypto (кошелёк или
--    криптовалюта), code (просят код из SMS, CVV, пароль), money (просят
--    денег, перевод, предоплату), away (зовут в другой мессенджер, @ник,
--    почта), staff (представляются поддержкой Tourricon). Ничего не
--    запрещает: получатель видит под таким сообщением предупреждение.
-- 2) booking_chat и friend_chat отдают признаки у сообщений собеседника
--    (flags). Новые определения — копии прежних
--    (20261127200000_cc_booking_chat.sql, 20261127230000_cc_friend_chat.sql)
--    с одним полем.
-- 3) Весточка в Telegram без текста, если в нём есть признак риска: ссылку
--    мошенника не покажет официальный бот (триггер
--    telegram_chat_hide_risky на telegram_chat_notifications).
-- 4) Жалоба на профиль: причины «мошенничество», «наркотики»,
--    «домогательства» (report_profile; прежнее определение —
--    20261106120000_cc_social.sql).
--
-- Повторный запуск ничего не меняет.

-- ---------- 1) признаки риска ----------
create or replace function public._chat_flags(_body text)
returns text[]
language plpgsql
immutable
set search_path = public
as $$
declare
  _t text;
  _flags text[] := '{}';
  _m text[];
  _digits text;
  _sum integer;
  _d integer;
  _i integer;
  _card boolean := false;
begin
  if _body is null or btrim(_body) = '' then
    return _flags;
  end if;
  -- Строчные буквы, кириллица тоже — при любой локали базы. Ссылки на сам
  -- Tourricon не считаются.
  _t := lower(translate(_body, 'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯҢӨҮ', 'абвгдеёжзийклмнопрстуфхцчшщъыьэюяңөү'));
  _t := regexp_replace(_t, '(https?://)?(www\.)?tourricon\.com[^[:space:]]*', ' ', 'g');

  -- Ссылка: адрес с протоколом или www, домен латиницей, .рф.
  if _t ~ '(https?://|www\.)'
     or _t ~ '(^|[^a-z0-9@._%+-])[a-z0-9][a-z0-9-]*(\.[a-z0-9-]+)*\.[a-z]{2,24}(/|[^a-z0-9.@-]|$)'
     or _t ~ '[а-яё0-9-]+\.рф' then
    _flags := _flags || 'link'::text;
  end if;

  -- Номер карты: 13–19 цифр подряд (пробелы и дефисы между ними) с верной
  -- контрольной цифрой. Телефон +996 — 12 цифр, его это не задевает.
  -- Только отдельное число: цифры внутри адреса кошелька картой не считаются.
  for _m in select regexp_matches(_body, '(^|[^0-9A-Za-z])((?:[0-9][ -]?){12,18}[0-9])(?![0-9A-Za-z])', 'g') loop
    _digits := regexp_replace(_m[2], '[^0-9]', '', 'g');
    continue when length(_digits) not between 13 and 19;
    _sum := 0;
    for _i in 1 .. length(_digits) loop
      _d := substr(_digits, length(_digits) - _i + 1, 1)::integer;
      if _i % 2 = 0 then
        _d := _d * 2;
        if _d > 9 then
          _d := _d - 9;
        end if;
      end if;
      _sum := _sum + _d;
    end loop;
    if _sum % 10 = 0 then
      _card := true;
      exit;
    end if;
  end loop;
  if _card then
    _flags := _flags || 'card'::text;
  end if;

  -- Криптовалюта: адрес кошелька (BTC, ETH, TRON) или слово.
  if _body ~ '(^|[^A-Za-z0-9])(bc1[a-z0-9]{25,60}|[13][1-9A-HJ-NP-Za-km-z]{25,34}|0x[0-9a-fA-F]{40}|T[1-9A-HJ-NP-Za-km-z]{33})([^A-Za-z0-9]|$)'
     or _t ~ '(^|[^a-z0-9])(usdt|btc|bitcoin|tether|binance|trc-?20|erc-?20|crypto)'
     or _t ~ '(^|[^а-яё])(крипт|биткоин|биткойн|бинанс)' then
    _flags := _flags || 'crypto'::text;
  end if;

  -- Просят код из SMS, CVV или пароль.
  if _t ~ 'код[аы]? (из|с|в) (смс|sms|сообщени)'
     or _t ~ '(смс|sms)[ -]?код'
     or _t ~ '(скажи|скажите|назови|назовите|продиктуй|продиктуйте|пришли|пришлите|скинь|скиньте|отправь|отправьте|сообщи|сообщите|напиши|напишите|дай|дайте)( мне| нам)? (этот |тот |пришедший |полученный |свой |твой |ваш )?(код|пароль)'
     or _t ~ 'код подтвержден'
     or _t ~ '(^|[^a-z])(cvv2?|cvc2?|otp)([^a-z]|$)'
     or _t ~ 'три цифры (на обороте|сзади|на обратной)'
     or _t ~ 'пароль (от|к) (карт|банк|аккаунт|почт|телеграм|ватсап|whatsapp|приложени|личного)'
     or _t ~ '(sms|verification|security|confirmation|one[- ]time) (code|password)'
     or _t ~ '(send|tell|give|share)( me)? (the|your|that|this) (code|password)'
     or _t ~ '(сырсөз|кодду (айт|жибер|жаз))' then
    _flags := _flags || 'code'::text;
  end if;

  -- Просят денег: в долг, перевод, предоплата, «на другую карту».
  if _t ~ '(^|[^а-яё])(займи|займите|одолжи|одолжите|выручи|выручите)([^а-яё]|$)'
     or _t ~ 'в долг'
     or _t ~ 'переведи(те)?( мне| нам)? ([0-9]|деньг|денег|сумм|на карт|на номер|на сч|предоплат|оплат|аванс)'
     or _t ~ '(скинь|скиньте|кинь|киньте)( мне| нам)? ([0-9]|денег|деньг|сом|руб|долл|на карт)'
     or _t ~ 'перевод(ом)? на (карт|номер|сч)'
     or _t ~ 'на (эту|другую|мою|новую|мою новую) карт'
     or _t ~ '(номер|данные|реквизиты) карт'
     or _t ~ 'реквизит'
     or _t ~ '(предоплат|аванс|залог)'
     or _t ~ 'пополни(те)?( мне)? (баланс|сч|телефон|номер)'
     or _t ~ 'верну (завтра|вечером|через|сразу|в понедельник)'
     or _t ~ 'срочно нужн[ыао]? (деньги|денег|сумм)'
     or _t ~ '(lend me|loan me|send (me )?(money|\$|[0-9])|transfer (me |the )?(money|\$|[0-9])|wire (me|the money)|prepay|deposit|card number|bank details|top up)'
     or _t ~ '(карыз|акча (котор|жибер|сал)|которуп (бер|кой|жибер)|картага (котор|сал|жибер)|алдын ала төлө)' then
    _flags := _flags || 'money'::text;
  end if;

  -- Зовут в другой мессенджер: «напиши в WhatsApp», @ник, почта.
  if _t ~ '(напиши|напишите|пиши|пишите|звони|позвони|позвоните|добавь|добавьте|перейд[её]м|переходи|переходите|давай|давайте)( мне| меня)?( лучше)?( в| на) (whatsapp|ватсап|вотсап|ватсапп|вацап|телеграм|телегу|тг|telegram|инстаграм|инсту|instagram|вайбер|viber|imo|имо|signal)'
     or _t ~ '(text|message|write|contact|add|call|dm) me (on|via|in|at) (whatsapp|telegram|instagram|viber|signal|wechat|imo)'
     or _t ~ '(whatsapp|telegram) me'
     or _t ~ '(ватсапка|вотсапка|телеграмга|инстаграмга) (жаз|чал|кош)'
     or _t ~ '(^|[^a-z0-9._@-])@[a-z0-9_]{5,32}([^a-z0-9_]|$)'
     or _t ~ '[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}' then
    _flags := _flags || 'away'::text;
  end if;

  -- Представляются поддержкой: Tourricon в переписку не пишет.
  if _t ~ '(служб[аыуе] поддержки|техподдержк|администраци[яиюей] (сайта|tourricon|турикон|туррикон)|(команда|сотрудник|менеджер|представитель|модератор) (tourricon|турикон|туррикон)|(я|мы) из (поддержки|администрации|tourricon|турикон|туррикон))'
     or _t ~ '(tourricon|site) (support|team|admin|moderator)|support team'
     or _t ~ 'колдоо кызмат' then
    _flags := _flags || 'staff'::text;
  end if;

  return _flags;
end
$$;

-- ---------- 2) признаки в чатах ----------
-- Как в 20261127200000_cc_booking_chat.sql, плюс flags у сообщений собеседника.
create or replace function public.booking_chat(p_booking uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _role text := public._booking_chat_role(p_booking, _uid);
  _other uuid;
begin
  if _role is null then
    raise exception 'chat_not_found: Чат не найден' using errcode = 'P0002', hint = 'chat_not_found';
  end if;
  _other := public._booking_chat_other(p_booking, _role);
  return jsonb_build_object(
    'role', _role,
    'open', public._booking_chat_open(p_booking),
    'other', case when _role = 'tourist' then (
        select jsonb_build_object('name', o.display_name, 'avatar', o.logo_url)
        from public.bookings b join public.tours t on t.id = b.tour_id
        join public.organizer_profiles o on o.id = t.organizer_id where b.id = p_booking)
      else (
        select jsonb_build_object('name', coalesce(nullif(btrim(p.name), ''), b.contact_name), 'avatar', p.avatar_url)
        from public.bookings b left join public.profiles p on p.id = b.tourist_id where b.id = p_booking) end,
    'other_read_at', (select r.read_at from public.booking_chat_reads r where r.booking_id = p_booking and r.user_id = _other),
    'messages', coalesce((
      select jsonb_agg(jsonb_build_object('id', m.id, 'mine', m.sender_id = _uid, 'body', m.body,
          'created_at', m.created_at,
          'flags', case when m.sender_id = _uid then '[]'::jsonb else to_jsonb(public._chat_flags(m.body)) end)
        order by m.created_at, m.id)
      from (select * from public.booking_messages x where x.booking_id = p_booking
            order by x.created_at desc, x.id desc limit 200) m), '[]'::jsonb));
end
$$;

-- Как в 20261127230000_cc_friend_chat.sql, плюс flags у сообщений друга.
create or replace function public.friend_chat(p_username text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _uid uuid := public.assert_active_user();
  _peer uuid := public._friend_chat_peer(_uid, p_username);
  _low uuid;
  _high uuid;
  _friends boolean;
begin
  if _peer is null then
    raise exception 'chat_not_found: Переписка не найдена' using errcode = 'P0002', hint = 'chat_not_found';
  end if;
  _low := least(_uid, _peer);
  _high := greatest(_uid, _peer);
  _friends := public._are_friends(_uid, _peer);
  if not _friends and not exists (select 1 from public.friend_chats c where c.user_low = _low and c.user_high = _high) then
    raise exception 'chat_not_found: Переписка не найдена' using errcode = 'P0002', hint = 'chat_not_found';
  end if;
  return jsonb_build_object(
    'other', public._friend_person(_peer),
    'can_write', _friends,
    'other_read_at', (select r.read_at from public.friend_chat_reads r
      where r.user_low = _low and r.user_high = _high and r.user_id = _peer),
    'messages', coalesce((
      select jsonb_agg(jsonb_build_object('id', m.id, 'mine', m.sender_id = _uid, 'body', m.body,
          'created_at', m.created_at,
          'flags', case when m.sender_id = _uid then '[]'::jsonb else to_jsonb(public._chat_flags(m.body)) end)
        order by m.created_at, m.id)
      from (select * from public.friend_messages x where x.user_low = _low and x.user_high = _high
            order by x.created_at desc, x.id desc limit 200) m), '[]'::jsonb));
end
$$;

-- ---------- 3) Telegram без рискованного текста ----------
create or replace function public._telegram_chat_hide_risky()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.kind in ('chat_message', 'friend_message') and new.data ? 'text'
     and cardinality(public._chat_flags(new.data ->> 'text')) > 0 then
    new.data := (new.data - 'text') || jsonb_build_object('text', null, 'hidden', true);
  end if;
  return new;
end
$$;

drop trigger if exists telegram_chat_hide_risky on public.telegram_chat_notifications;
create trigger telegram_chat_hide_risky
  before insert on public.telegram_chat_notifications
  for each row execute function public._telegram_chat_hide_risky();

-- ---------- 4) причины жалобы на профиль ----------
alter table public.profile_reports drop constraint if exists profile_reports_reason_check;
alter table public.profile_reports add constraint profile_reports_reason_check
  check (reason in ('fraud', 'drugs', 'harassment', 'spam', 'fake', 'offensive', 'other'));

-- Как в 20261106120000_cc_social.sql, с новыми причинами.
create or replace function public.report_profile(p_username text, p_reason text, p_comment text default null)
returns void
language plpgsql
security definer
set search_path = public
as $function$
declare
  _uid uuid := public.assert_active_user();
  _target uuid;
  _comment text := nullif(btrim(coalesce(p_comment, '')), '');
begin
  select p.id into _target from public.profiles p
  where lower(p.username) = lower(btrim(regexp_replace(coalesce(p_username, ''), '^\s*@', '')))
    and p.status = 'active';
  if _target is null or _target = _uid or public._blocked_pair(_uid, _target) then
    raise exception 'not_found: Профиль не найден' using errcode = 'P0002', hint = 'not_found';
  end if;
  if p_reason is null or p_reason not in ('fraud', 'drugs', 'harassment', 'spam', 'fake', 'offensive', 'other') then
    raise exception 'report_invalid_reason: Выберите причину' using errcode = '22023', hint = 'invalid_reason';
  end if;
  if p_reason = 'other' and _comment is null then
    raise exception 'report_comment_required: Опишите, что не так' using errcode = '22023', hint = 'comment_required';
  end if;
  if char_length(coalesce(_comment, '')) > 1000 then
    raise exception 'report_comment_too_long: Комментарий слишком длинный' using errcode = '22023', hint = 'comment_too_long';
  end if;
  if exists (select 1 from public.profile_reports r where r.reporter_id = _uid and r.target_id = _target and r.status = 'new') then
    raise exception 'profile_report_duplicate: Вы уже пожаловались на этот профиль' using errcode = '23505', hint = 'duplicate';
  end if;
  insert into public.profile_reports (reporter_id, target_id, reason, comment) values (_uid, _target, p_reason, _comment);
end
$function$;

-- ---------- права ----------
revoke all on function public._chat_flags(text) from public, anon, authenticated;
revoke all on function public._telegram_chat_hide_risky() from public, anon, authenticated;
