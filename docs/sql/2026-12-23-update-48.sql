-- 2026-12-23 update-48: у вечірньому «Підсумку дня» — рядок «Завдання чекають перевірки», лише коли такі завдання є. Дані не змінюються; можна запускати повторно.
-- Бота оновлювати не треба. Очікуваний результат: fn 1, used true, waiting — скільки завдань зараз чекає перевірки.

-- рядок підсумку про завдання, які чекають перевірки (23.12.2026, update-48): лише ті, що поставила людина з цього чату
-- (тільки вона може їх прийняти); null — таких немає, тоді й рядка немає
create or replace function nana_priv.dsum_tasks(p_chat bigint) returns text
language plpgsql stable security definer set search_path = public as $$
declare n int; who text; site text;
begin
  select count(distinct p.task_id), string_agg(distinct nana_priv.h(s.first_name), ', ') into n, who
    from task_people p join tasks a on a.id = p.task_id join staff s on s.id = p.staff_id join staff c on c.id = a.created_by
   where p.done_at is not null and p.checked_at is null and c.is_active and c.tg_chat_id = p_chat;
  if n = 0 then return null; end if;
  select regexp_replace(coalesce(nullif(site_url, ''), 'https://nanastudio.com.ua/'), '#.*$', '') into site from settings where id = 1;
  return '👀 <a href="' || nana_priv.h(site) || '#/staff/tasks">Завдання чекають перевірки: ' || n || '</a> (' || who || ')';
end $$;
revoke execute on function nana_priv.dsum_tasks(bigint) from public, anon, authenticated;

-- надіслати підсумок: p_staff = null — усім, хто має отримувати; інакше — лише цьому співробітнику
create or replace function nana_priv.dsum_post(d date, p_staff uuid default null) returns int
language plpgsql security definer set search_path = public as $$
declare k uuid; r record; n int := 0; tm text; tn text;
begin
  select hook_key into k from app_secrets where id = 1;
  -- один чат — одне повідомлення (якщо кілька карток підключені до того самого Telegram)
  for r in select distinct on (tg_chat_id) id, tg_chat_id, (role = 'owner' or (role = 'admin' and see_money)) as money from staff
    where is_active and tg_chat_id is not null and (
      (p_staff is null and role in ('owner', 'admin') and coalesce((notify->>'tg')::boolean, true) and coalesce((notify->>'dsum')::boolean, true))
      or id = p_staff)
    order by tg_chat_id, (role = 'owner' or (role = 'admin' and see_money)) desc
  loop
    if r.money then tm := coalesce(tm, nana_priv.dsum_text(d, true)); else tn := coalesce(tn, nana_priv.dsum_text(d, false)); end if;
    -- нічого не було: автоматично — не надсилаємо; «Підсумок зараз» (p_staff) — коротке повідомлення
    if coalesce(case when r.money then tm else tn end, '') = '' then
      if p_staff is null then continue; end if;
      tm := '📋 <b>Підсумок дня, ' || to_char(d, 'DD.MM') || E'</b>\nСьогодні без записів, скасувань і перенесень.'; tn := tm;
    end if;
    perform net.http_post(
      url := 'https://arkwtpihdaqnwhdcjpqf.supabase.co/functions/v1/tg-bot',
      body := jsonb_build_object('action', 'send', 'chat_id', r.tg_chat_id, 'text',
        case when r.money then tm else tn end || coalesce(E'\n\n' || nana_priv.dsum_tasks(r.tg_chat_id), '')),
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-hook-key', k::text));
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function nana_priv.dsum_post(date, uuid) from public, anon, authenticated;

-- самоперевірка: пробне завдання створюється й одразу скасовується, у базі й у Telegram нічого не лишається;
-- якщо щось не так — помилка «test N», і все оновлення скасовується
do $$
declare o staff; w staff; t uuid; pw uuid;
begin
  begin
    select * into o from staff where role = 'owner' and is_active and user_id is not null and tg_chat_id is not null order by sort limit 1;
    select * into w from staff where role = 'master' and is_active and user_id is not null order by sort limit 1;
    if o.id is null or w.id is null then raise exception 'DSUM_TEST_OK'; end if;
    perform set_config('request.jwt.claim.sub', o.user_id::text, true), set_config('request.jwt.claims', json_build_object('sub', o.user_id, 'role', 'authenticated')::text, true);
    -- 1: перевіряти нічого — рядка немає; завдання поставили, але ще не виконали — теж немає
    update task_people set checked_at = done_at where done_at is not null and checked_at is null;
    if nana_priv.dsum_tasks(o.tg_chat_id) is not null then raise exception 'test 1'; end if;
    t := task_save(null, 'проба', null, null, null, array[w.id]); select id into pw from task_people where task_id = t;
    if nana_priv.dsum_tasks(o.tg_chat_id) is not null then raise exception 'test 1b'; end if;
    -- 2: виконано — рядок є, але лише в того, хто поставив
    perform nana_priv.task_mark(pw, true, w.id);
    if coalesce(nana_priv.dsum_tasks(o.tg_chat_id), '') not like '%перевірки: 1</a> (' || nana_priv.h(w.first_name) || ')' then raise exception 'test 2'; end if;
    if nana_priv.dsum_tasks(-1) is not null then raise exception 'test 2b'; end if;
    -- 3: підсумок складається й іде в один чат
    if nana_priv.dsum_post((now() at time zone 'Europe/Kyiv')::date, o.id) <> 1 then raise exception 'test 3'; end if;
    -- 4: прийняли — рядка знову немає
    perform task_check(pw, true);
    if nana_priv.dsum_tasks(o.tg_chat_id) is not null then raise exception 'test 4'; end if;
    raise exception 'DSUM_TEST_OK';
  exception when others then
    if sqlerrm <> 'DSUM_TEST_OK' then raise; end if;
  end;
end $$;

select (select count(*) from pg_proc where proname = 'dsum_tasks') as fn, (select prosrc like '%dsum_tasks%' from pg_proc where proname = 'dsum_post') as used, (select count(distinct task_id) from task_people where done_at is not null and checked_at is null) as waiting;
