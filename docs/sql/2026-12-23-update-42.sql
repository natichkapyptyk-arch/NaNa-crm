-- 2026-12-23 update-42: розділ «Завдання» — завдання й нагадування, відповідальні, «виконано», повідомлення в боті.
-- Нові таблиці; наявних даних не змінює, можна запускати повторно.

-- ===== Завдання й нагадування (23.12.2026, update-42) =====
-- tasks — що зробити й до коли; task_people — хто відповідає (кожна позначає своє «виконано») і коли боту нагадати наступного разу.
-- Власниця й адмін ставлять завдання всім; майстриня — лише нагадування собі. Нагадування самій собі (personal) бачить лише вона.
-- Зміни — тільки через функції task_save / task_done / task_delete; кнопка «Виконано» в боті — task_done_tg.
alter table settings add column if not exists task_hour int not null default 10 check (task_hour between 0 and 23);   -- о котрій нагадувати про завдання без часу й про невиконані

create table if not exists tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(btrim(title)) between 1 and 200),
  note text check (length(note) <= 2000),
  day date,                                   -- до якого дня; null — без дати (бот не нагадує)
  at_time time,                               -- о котрій нагадати; null — о settings.task_hour
  personal boolean not null default false,    -- нагадування самій собі
  created_by uuid references staff(id) on delete set null,
  created_at timestamptz not null default now(),
  done_at timestamptz,                        -- коли виконали всі відповідальні
  constraint tasks_time_needs_day check (at_time is null or day is not null)
);
create table if not exists task_people (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references tasks(id) on delete cascade,
  staff_id uuid not null references staff(id) on delete cascade,
  done_at timestamptz,
  next_at timestamptz,                        -- наступне нагадування в боті; null — більше не нагадувати
  reminded int not null default 0,            -- скільки разів уже нагадали
  unique (task_id, staff_id)
);
create index if not exists tasks_open on tasks (day) where done_at is null;
create index if not exists task_people_staff on task_people (staff_id) where done_at is null;
create index if not exists task_people_next on task_people (next_at) where done_at is null;

-- хто бачить завдання: хто поставив, хто відповідає, а власниця й адмін — усі, крім чужих нагадувань собі
create or replace function task_visible(p_task uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from tasks t where t.id = p_task
    and (t.created_by = me() or (is_boss() and not t.personal)
         or exists (select 1 from task_people p where p.task_id = t.id and p.staff_id = me())))
$$;
revoke execute on function task_visible(uuid) from public, anon;
grant execute on function task_visible(uuid) to authenticated;

alter table tasks enable row level security;
alter table task_people enable row level security;
revoke all on tasks, task_people from anon, authenticated;
grant select on tasks, task_people to authenticated;
drop policy if exists p_tasks_read on tasks;
create policy p_tasks_read on tasks for select to authenticated using (task_visible(id));
drop policy if exists p_task_people_read on task_people;
create policy p_task_people_read on task_people for select to authenticated using (task_visible(task_id));

-- коли нагадати: у день завдання о вказаній годині; якщо цей час уже минув — завтра зранку
create or replace function nana_priv.task_next(p_day date, p_time time, p_hour int) returns timestamptz language sql stable set search_path = public as $$
  select case
    when p_day is null then null
    when (p_day + coalesce(p_time, make_time(p_hour, 0, 0))) at time zone 'Europe/Kyiv' > now()
      then (p_day + coalesce(p_time, make_time(p_hour, 0, 0))) at time zone 'Europe/Kyiv'
    else ((now() at time zone 'Europe/Kyiv')::date + 1 + make_time(p_hour, 0, 0)) at time zone 'Europe/Kyiv' end
$$;
revoke execute on function nana_priv.task_next(date, time, int) from public, anon, authenticated;

-- повідомлення відповідальній: p_new — щойно поставили; інакше нагадування або «ще не виконано». Повертає 1, якщо надіслано
create or replace function nana_priv.task_post(p_person uuid, p_new boolean) returns int
language plpgsql security definer set search_path = public as $$
declare x record; k uuid; site text; msg text; d date := (now() at time zone 'Europe/Kyiv')::date; late boolean;
begin
  select p.done_at, p.staff_id, a.title, a.note, a.day, a.at_time, a.created_by, s.first_name, s.tg_chat_id, s.is_active, s.notify, c.first_name as author
    into x from task_people p join tasks a on a.id = p.task_id join staff s on s.id = p.staff_id left join staff c on c.id = a.created_by
   where p.id = p_person;
  if not found or x.done_at is not null or not x.is_active or x.tg_chat_id is null
     or not coalesce((x.notify->>'tg')::boolean, true) or not coalesce((x.notify->>'task')::boolean, true) then return 0; end if;
  select hook_key into k from app_secrets where id = 1;
  select regexp_replace(coalesce(nullif(site_url, ''), 'https://nana-studio.pages.dev/'), '#.*$', '') into site from settings where id = 1;
  late := x.day is not null and (x.day + coalesce(x.at_time, time '23:59')) at time zone 'Europe/Kyiv' < now() - interval '30 minutes';
  msg := case when p_new then '📌 <b>' || nana_priv.h(x.first_name) || ', нове завдання</b>'
              when late then '🔴 <b>' || nana_priv.h(x.first_name) || ', ще не виконано</b>'
              else '⏰ <b>' || nana_priv.h(x.first_name) || ', нагадування</b>' end
    || chr(10) || nana_priv.h(x.title)
    || case when x.note is not null then chr(10) || '💬 ' || nana_priv.h(x.note) else '' end
    || case when x.day is null then '' else chr(10) || '🗓 '
         || case x.day - d when 0 then 'Сьогодні' when 1 then 'Завтра' when -1 then 'Учора' else to_char(x.day, 'DD.MM.YYYY') end
         || coalesce(' о ' || left(x.at_time::text, 5), '') end
    || case when x.author is not null and x.created_by <> x.staff_id then chr(10) || '✍️ Від кого: ' || nana_priv.h(x.author) else '' end;
  perform net.http_post(
    url := 'https://arkwtpihdaqnwhdcjpqf.supabase.co/functions/v1/tg-bot',
    body := jsonb_build_object('action', 'send', 'chat_id', x.tg_chat_id, 'text', msg, 'task', p_person,
      'buttons', jsonb_build_array(jsonb_build_array(jsonb_build_object('text', '📋 Відкрити завдання', 'url', site || '#/staff/tasks')))),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-hook-key', k::text));
  return 1;
end $$;
revoke execute on function nana_priv.task_post(uuid, boolean) from public, anon, authenticated;

-- позначити «виконано» або повернути в роботу; p_by — хто натиснув. Тому, хто поставив завдання, приходить «Поліна: виконано»
create or replace function nana_priv.task_mark(p_person uuid, p_done boolean, p_by uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare v uuid; a tasks; who staff; boss staff; n_all int; n_done int; k uuid;
begin
  select task_id into v from task_people where id = p_person;
  select * into a from tasks where id = v for update;          -- двоє натиснули одночасно — по черзі
  if not found then return false; end if;
  update task_people set done_at = case when p_done then now() end, reminded = 0,
         next_at = case when p_done then null else nana_priv.task_next(a.day, a.at_time, (select task_hour from settings where id = 1)) end
   where id = p_person and (done_at is not null) is distinct from p_done;
  if not found then return false; end if;
  select count(*), count(done_at) into n_all, n_done from task_people where task_id = v;
  update tasks set done_at = case when n_done = n_all then now() end where id = v;
  if not p_done or a.created_by is null or a.created_by = p_by then return true; end if;
  select s.* into who from staff s join task_people p on p.staff_id = s.id where p.id = p_person;
  select * into boss from staff where id = a.created_by;
  if not boss.is_active or boss.tg_chat_id is null or boss.tg_chat_id is not distinct from who.tg_chat_id
     or not coalesce((boss.notify->>'tg')::boolean, true) or not coalesce((boss.notify->>'task')::boolean, true) then return true; end if;
  select hook_key into k from app_secrets where id = 1;
  perform net.http_post(
    url := 'https://arkwtpihdaqnwhdcjpqf.supabase.co/functions/v1/tg-bot',
    body := jsonb_build_object('action', 'send', 'chat_id', boss.tg_chat_id, 'text',
      '✅ <b>' || nana_priv.h(who.first_name) || ': виконано</b>' || chr(10) || nana_priv.h(a.title)
        || case when n_all > 1 then chr(10) || 'Готово ' || n_done || ' з ' || n_all else '' end),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-hook-key', k::text));
  return true;
end $$;
revoke execute on function nana_priv.task_mark(uuid, boolean, uuid) from public, anon, authenticated;

-- нове завдання (p_id = null) або зміна наявного; новим відповідальним одразу пише бот (собі — ні)
create or replace function task_save(p_id uuid, p_title text, p_note text, p_day date, p_time time, p_people uuid[]) returns uuid
language plpgsql security definer set search_path = public as $$
declare m uuid := me(); boss boolean := coalesce(is_boss(), false); a tasks; ids uuid[]; fresh uuid[]; v uuid := p_id; hh int; x uuid;
  tm time := case when p_day is not null then p_time end;
begin
  if m is null then raise exception 'Увійдіть у програму'; end if;
  if coalesce(btrim(p_title), '') = '' then raise exception 'Напишіть, що треба зробити'; end if;
  if length(btrim(p_title)) > 200 then raise exception 'Назва задовга — деталі напишіть у коментарі'; end if;
  select array_agg(s.id) into ids from staff s where s.id = any(p_people)
     and (s.is_active or exists (select 1 from task_people q where q.task_id = p_id and q.staff_id = s.id));
  if ids is null then raise exception 'Оберіть, хто відповідає'; end if;
  if not boss and ids <> array[m] then raise exception 'Ставити завдання іншим можуть лише власниця й адмін'; end if;
  select task_hour into hh from settings where id = 1;
  if p_id is null then
    insert into tasks (title, note, day, at_time, personal, created_by)
      values (btrim(p_title), left(nullif(btrim(p_note), ''), 2000), p_day, tm, ids = array[m], m) returning id into v;
  else
    select * into a from tasks where id = p_id for update;
    if not found then raise exception 'Цього завдання вже немає — його видалили'; end if;
    if a.created_by is distinct from m and not (boss and not a.personal) then raise exception 'Змінити завдання може той, хто його поставив, або власниця'; end if;
    update tasks set title = btrim(p_title), note = left(nullif(btrim(p_note), ''), 2000), day = p_day, at_time = tm,
           personal = (created_by is not null and ids = array[created_by]) where id = p_id;
    delete from task_people where task_id = p_id and staff_id <> all(ids);
    if (a.day, a.at_time) is distinct from (p_day, tm) then
      update task_people set next_at = nana_priv.task_next(p_day, tm, hh), reminded = 0 where task_id = p_id and done_at is null;
    end if;
  end if;
  with n as (
    insert into task_people (task_id, staff_id, next_at) select v, u, nana_priv.task_next(p_day, tm, hh) from unnest(ids) u
      on conflict (task_id, staff_id) do nothing returning id, staff_id)
  select array_agg(n.id) into fresh from n where n.staff_id <> m;
  update tasks set done_at = case when exists (select 1 from task_people q where q.task_id = v and q.done_at is null) then null else coalesce(done_at, now()) end where id = v;
  foreach x in array coalesce(fresh, '{}'::uuid[]) loop perform nana_priv.task_post(x, true); end loop;
  return v;
end $$;
revoke execute on function task_save(uuid, text, text, date, time, uuid[]) from public, anon;
grant execute on function task_save(uuid, text, text, date, time, uuid[]) to authenticated;

create or replace function task_done(p_person uuid, p_done boolean) returns boolean
language plpgsql security definer set search_path = public as $$
declare m uuid := me(); x record;
begin
  if m is null then raise exception 'Увійдіть у програму'; end if;
  select p.staff_id, a.created_by, a.personal into x from task_people p join tasks a on a.id = p.task_id where p.id = p_person;
  if not found then raise exception 'Цього завдання вже немає — його видалили'; end if;
  if x.staff_id <> m and x.created_by is distinct from m and not (coalesce(is_boss(), false) and not x.personal) then
    raise exception 'Позначити може відповідальна або власниця'; end if;
  return nana_priv.task_mark(p_person, p_done, m);
end $$;
revoke execute on function task_done(uuid, boolean) from public, anon;
grant execute on function task_done(uuid, boolean) to authenticated;

create or replace function task_delete(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m uuid := me(); a tasks;
begin
  if m is null then raise exception 'Увійдіть у програму'; end if;
  select * into a from tasks where id = p_id;
  if not found then return; end if;
  if a.created_by is distinct from m and not (coalesce(is_boss(), false) and not a.personal) then raise exception 'Видалити завдання може той, хто його поставив, або власниця'; end if;
  delete from tasks where id = p_id;
end $$;
revoke execute on function task_delete(uuid) from public, anon;
grant execute on function task_delete(uuid) to authenticated;

-- кнопка «✅ Виконано» в боті: лише з того Telegram, до якого підключена відповідальна
create or replace function task_done_tg(p_person uuid, p_chat bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
declare x record;
begin
  select p.staff_id, p.done_at, a.title, s.first_name into x
    from task_people p join tasks a on a.id = p.task_id join staff s on s.id = p.staff_id
   where p.id = p_person and s.tg_chat_id = p_chat and s.is_active;
  if not found then return jsonb_build_object('err', 'gone'); end if;
  if x.done_at is not null then return jsonb_build_object('already', true, 'title', x.title, 'name', x.first_name); end if;
  perform nana_priv.task_mark(p_person, true, x.staff_id);
  return jsonb_build_object('ok', true, 'title', x.title, 'name', x.first_name);
end $$;
revoke execute on function task_done_tg(uuid, bigint) from public, anon, authenticated;
grant execute on function task_done_tg(uuid, bigint) to service_role;

-- кожні 5 хвилин: нагадати про те, чий час настав; не виконано — ще раз зранку, до трьох днів поспіль
create or replace function nana_priv.task_tick() returns int
language plpgsql security definer set search_path = public as $$
declare ids uuid[]; x uuid; n int := 0; hh int; d date := (now() at time zone 'Europe/Kyiv')::date;
begin
  select task_hour into hh from settings where id = 1;
  with u as (
    update task_people p set reminded = p.reminded + 1,
           next_at = case when p.reminded < 3 then (d + 1 + make_time(hh, 0, 0)) at time zone 'Europe/Kyiv' end
     where p.done_at is null and p.next_at <= now() returning p.id)
  select array_agg(u.id) into ids from u;
  foreach x in array coalesce(ids, '{}'::uuid[]) loop n := n + nana_priv.task_post(x, false); end loop;
  return n;
end $$;
revoke execute on function nana_priv.task_tick() from public, anon, authenticated;
select cron.schedule('nana-tasks', '*/5 * * * *', 'select nana_priv.task_tick()')
 where not exists (select 1 from cron.job where jobname = 'nana-tasks');

-- Самоперевірка (лише в цьому файлі, у schema.sql її немає): пробні завдання створюються й одразу скасовуються —
-- у базі й у Telegram нічого не лишається. Якщо хоч одна перевірка не пройде, буде помилка «test N» і скасується все оновлення.
do $$
declare o staff; w staff; t uuid; p uuid; q uuid; n int; d date := (now() at time zone 'Europe/Kyiv')::date;
begin
  begin
    select * into o from staff where role = 'owner' and is_active and user_id is not null order by sort limit 1;
    select * into w from staff where role = 'master' and is_active and user_id is not null order by sort limit 1;
    if o.id is null or w.id is null then raise exception 'TASKS_TEST_OK'; end if;
    perform set_config('request.jwt.claim.sub', o.user_id::text, true), set_config('request.jwt.claims', json_build_object('sub', o.user_id, 'role', 'authenticated')::text, true);
    update staff set tg_chat_id = -42 where id = w.id;
    -- 1: власниця ставить завдання двом — нагадування стоїть на потрібний час
    t := task_save(null, 'Перевірка <1>', 'коментар', d + 1, time '12:30', array[o.id, w.id]);
    select count(*) into n from task_people where task_id = t and next_at = (d + 1 + time '12:30') at time zone 'Europe/Kyiv';
    if n <> 2 then raise exception 'test 1: %', n; end if;
    select id into p from task_people where task_id = t and staff_id = w.id;
    select id into q from task_people where task_id = t and staff_id = o.id;
    -- 2–3: кнопка в боті — з чужого Telegram не можна, зі свого можна; завдання ще відкрите, бо друга не виконала
    if task_done_tg(p, -1)->>'err' is distinct from 'gone' then raise exception 'test 2'; end if;
    if task_done_tg(p, -42)->>'ok' is distinct from 'true' or task_done_tg(p, -42)->>'already' is distinct from 'true' then raise exception 'test 3'; end if;
    if (select done_at from tasks where id = t) is not null then raise exception 'test 4'; end if;
    -- 5–6: виконали всі — закрите; повернули — знову відкрите й з нагадуванням
    perform task_done(q, true);
    if (select done_at from tasks where id = t) is null then raise exception 'test 5'; end if;
    perform task_done(q, false);
    if (select done_at from tasks where id = t) is not null or (select next_at from task_people where id = q) is null then raise exception 'test 6'; end if;
    -- 7: зміна — прибрали одну відповідальну й дату
    perform task_save(t, 'Перевірка 2', null, null, null, array[o.id]);
    if (select count(*) from task_people where task_id = t and next_at is null) <> 1 or not (select personal from tasks where id = t) then raise exception 'test 7'; end if;
    -- 8: нагадування за розкладом — наступне завтра зранку
    update task_people set next_at = now() - interval '1 minute' where id = q;
    perform nana_priv.task_tick();
    if (select reminded from task_people where id = q) <> 1 or (select next_at from task_people where id = q) <= now() then raise exception 'test 8'; end if;
    -- 9: майстриня не може поставити завдання іншій
    perform set_config('request.jwt.claim.sub', w.user_id::text, true), set_config('request.jwt.claims', json_build_object('sub', w.user_id, 'role', 'authenticated')::text, true);
    n := 0;
    begin perform task_save(null, 'чуже', null, null, null, array[o.id]); exception when others then n := 1; end;
    if n <> 1 then raise exception 'test 9'; end if;
    -- 10–12: доступ із програми — чужих нагадувань собі не видно, свої видно
    perform set_config('role', 'authenticated', true);
    if (select count(*) from tasks where id = t) <> 0 or (select count(*) from task_people where task_id = t) <> 0 then raise exception 'test 10'; end if;
    p := task_save(null, 'моє нагадування', null, d, null, array[w.id]);
    if (select count(*) from tasks where id = p) <> 1 or (select count(*) from task_people where task_id = p) <> 1 then raise exception 'test 11'; end if;
    perform set_config('request.jwt.claim.sub', o.user_id::text, true), set_config('request.jwt.claims', json_build_object('sub', o.user_id, 'role', 'authenticated')::text, true);
    if (select count(*) from tasks where id = p) <> 0 or (select count(*) from tasks where id = t) <> 1 then raise exception 'test 12'; end if;
    perform task_delete(t);
    if (select count(*) from tasks where id = t) <> 0 then raise exception 'test 13'; end if;
    raise exception 'TASKS_TEST_OK';
  exception when others then
    if sqlerrm <> 'TASKS_TEST_OK' then raise; end if;
  end;
end $$;

notify pgrst, 'reload schema';
