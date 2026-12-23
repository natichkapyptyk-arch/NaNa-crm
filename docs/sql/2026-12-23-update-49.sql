-- 2026-12-23 update-49: у вечірньому «Підсумку дня» — ще й рядок «Прострочені завдання», лише коли такі є. Дані не змінюються; можна запускати повторно.
-- Бота оновлювати не треба. Очікуваний результат: late_line true, used true, late_now — скільки завдань зараз прострочено.

-- рядки підсумку про завдання (23.12.2026, update-48, 49); кожен — лише коли є що показати, null — немає жодного:
-- «чекають перевірки» — ті, що поставила людина з цього чату (тільки вона може їх прийняти);
-- «прострочені» — невиконані, у яких минув день або година (як tkLate у js/admin.js): власниці й адміну — усі, крім чужих особистих нагадувань
create or replace function nana_priv.dsum_tasks(p_chat bigint) returns text
language plpgsql stable security definer set search_path = public as $$
declare n int; who text; lnk text; txt text;
begin
  select '<a href="' || nana_priv.h(regexp_replace(coalesce(nullif(site_url, ''), 'https://nanastudio.com.ua/'), '#.*$', '')) || '#/staff/tasks">' into lnk from settings where id = 1;
  select count(distinct p.task_id), string_agg(distinct nana_priv.h(s.first_name), ', ') into n, who
    from task_people p join tasks a on a.id = p.task_id join staff s on s.id = p.staff_id join staff c on c.id = a.created_by
   where p.done_at is not null and p.checked_at is null and c.is_active and c.tg_chat_id = p_chat;
  if n > 0 then txt := '👀 ' || lnk || 'Завдання чекають перевірки: ' || n || '</a> (' || who || ')'; end if;
  select count(distinct p.task_id), string_agg(distinct nana_priv.h(s.first_name), ', ') into n, who
    from task_people p join tasks a on a.id = p.task_id join staff s on s.id = p.staff_id
   where p.done_at is null and a.day + coalesce(a.at_time, time '24:00') <= now() at time zone 'Europe/Kyiv'
     and exists (select 1 from staff c where c.is_active and c.tg_chat_id = p_chat and (c.id = a.created_by or (c.role in ('owner', 'admin') and not a.personal)));
  if n > 0 then txt := concat_ws(E'\n', txt, '⏰ ' || lnk || 'Прострочені завдання: ' || n || '</a> (' || who || ')'); end if;
  return txt;
end $$;
revoke execute on function nana_priv.dsum_tasks(bigint) from public, anon, authenticated;

-- самоперевірка: пробні завдання створюються й одразу скасовуються, у базі й у Telegram нічого не лишається;
-- якщо щось не так — помилка «test N», і все оновлення скасовується
do $$
declare o staff; w staff; t uuid; t2 uuid; td date := (now() at time zone 'Europe/Kyiv')::date; late text; wait text;
begin
  begin
    select * into o from staff where role = 'owner' and is_active and tg_chat_id is not null order by sort limit 1;
    select * into w from staff where role = 'master' and is_active and tg_chat_id is distinct from o.tg_chat_id order by sort limit 1;
    if o.id is null or w.id is null then raise exception 'DSUM_TEST_OK'; end if;
    late := '%Прострочені завдання: 1</a> (' || nana_priv.h(w.first_name) || ')'; wait := '👀%перевірки: 1</a> (' || nana_priv.h(w.first_name) || ')';
    -- 1: усе виконано й прийнято — рядків немає
    update task_people set done_at = coalesce(done_at, now()), checked_at = coalesce(checked_at, now());
    if nana_priv.dsum_tasks(o.tg_chat_id) is not null then raise exception 'test 1'; end if;
    -- 2: на сьогодні без години й без дати — ще не прострочені
    insert into tasks (title, day, created_by) values ('проба', td, o.id) returning id into t; insert into task_people (task_id, staff_id) values (t, w.id);
    if nana_priv.dsum_tasks(o.tg_chat_id) is not null then raise exception 'test 2'; end if;
    update tasks set day = null where id = t;
    if nana_priv.dsum_tasks(o.tg_chat_id) is not null then raise exception 'test 2b'; end if;
    -- 3: на вчора, а також на сьогодні з годиною, що минула, — прострочені
    update tasks set day = td - 1 where id = t;
    if coalesce(nana_priv.dsum_tasks(o.tg_chat_id), '') not like '⏰' || late then raise exception 'test 3'; end if;
    update tasks set day = td, at_time = '00:00' where id = t;
    if coalesce(nana_priv.dsum_tasks(o.tg_chat_id), '') not like '⏰' || late then raise exception 'test 3b'; end if;
    -- 4: обидва рядки разом, і підсумок іде в один чат
    insert into tasks (title, created_by) values ('проба 2', o.id) returning id into t2; insert into task_people (task_id, staff_id, done_at) values (t2, w.id, now());
    if coalesce(nana_priv.dsum_tasks(o.tg_chat_id), '') not like wait || E'\n⏰' || late then raise exception 'test 4'; end if;
    if nana_priv.dsum_post(td, o.id) <> 1 then raise exception 'test 4b'; end if;
    update task_people set checked_at = now() where task_id = t2;
    -- 5: чужого особистого нагадування власниця у звіті не бачить
    update tasks set personal = true, created_by = w.id where id = t;
    if nana_priv.dsum_tasks(o.tg_chat_id) is not null then raise exception 'test 5'; end if;
    -- 6: виконали — рядка знову немає
    update tasks set personal = false, created_by = o.id where id = t; update task_people set done_at = now(), checked_at = now() where task_id = t;
    if nana_priv.dsum_tasks(o.tg_chat_id) is not null then raise exception 'test 6'; end if;
    raise exception 'DSUM_TEST_OK';
  exception when others then
    if sqlerrm <> 'DSUM_TEST_OK' then raise; end if;
  end;
end $$;

select (select prosrc like '%Прострочені завдання%' from pg_proc where proname = 'dsum_tasks') as late_line, (select prosrc like '%dsum_tasks%' from pg_proc where proname = 'dsum_post') as used,
  (select count(distinct p.task_id) from task_people p join tasks a on a.id = p.task_id where p.done_at is null and a.day + coalesce(a.at_time, time '24:00') <= now() at time zone 'Europe/Kyiv') as late_now;
