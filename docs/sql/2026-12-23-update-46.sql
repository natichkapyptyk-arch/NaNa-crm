-- 2026-12-23 update-46: фото завдань надходять у Telegram; позначка «потрібне фото результату». Завдань, що вже є, не змінює, можна запускати повторно.
-- Спершу — Deploy tg-bot, потім цей Run. Очікуваний результат: need_col 1, save_fn 1, save_args 9, need_now 0.

-- «потрібне фото результату» (23.12.2026, update-46): без свого фото відповідальна не може закрити завдання.
-- На того, хто поставив завдання, вимога не діє; власниця може закрити за іншу й без фото. true — ця відповідальна фото ще не додала
alter table tasks add column if not exists need_photo boolean not null default false;
create or replace function nana_priv.task_need(p_person uuid) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select a.need_photo and p.staff_id is distinct from a.created_by and (select task_photos from settings where id = 1) > 0
      and not exists (select 1 from unnest(a.photos) f where split_part(f, '/', 1) = s.user_id::text)
    from task_people p join tasks a on a.id = p.task_id join staff s on s.id = p.staff_id where p.id = p_person), false)
$$;
revoke execute on function nana_priv.task_need(uuid) from public, anon, authenticated;

-- повідомлення про завдання: нове приходить разом із фото
create or replace function nana_priv.task_post(p_person uuid, p_new boolean) returns int
language plpgsql security definer set search_path = public as $$
declare x record; k uuid; site text; msg text; d date := (now() at time zone 'Europe/Kyiv')::date; late boolean;
begin
  select p.done_at, p.staff_id, a.title, a.note, a.photos, a.day, a.at_time, a.created_by, s.first_name, s.tg_chat_id, s.is_active, s.notify, c.first_name as author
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
    || case when cardinality(x.photos) > 0 then chr(10) || '📷 Фото: ' || cardinality(x.photos) || case when p_new then ' 👇' else ' (відкрийте завдання)' end else '' end
    || case when nana_priv.task_need(p_person) then chr(10) || '📸 Щоб закрити, додайте фото результату' else '' end
    || case when x.day is null then '' else chr(10) || '🗓 '
         || case x.day - d when 0 then 'Сьогодні' when 1 then 'Завтра' when -1 then 'Учора' else to_char(x.day, 'DD.MM.YYYY') end
         || coalesce(' о ' || left(x.at_time::text, 5), '') end
    || case when x.author is not null and x.created_by <> x.staff_id then chr(10) || '✍️ Від кого: ' || nana_priv.h(x.author) else '' end;
  perform net.http_post(
    url := 'https://arkwtpihdaqnwhdcjpqf.supabase.co/functions/v1/tg-bot',
    body := jsonb_build_object('action', 'send', 'chat_id', x.tg_chat_id, 'text', msg, 'task', p_person, 'photos', case when p_new then to_jsonb(x.photos) else '[]'::jsonb end,
      'buttons', jsonb_build_array(jsonb_build_array(jsonb_build_object('text', '📋 Відкрити завдання', 'url', site || '#/staff/tasks')))),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-hook-key', k::text),
    timeout_milliseconds := 30000);
  return 1;
end $$;
revoke execute on function nana_priv.task_post(uuid, boolean) from public, anon, authenticated;

-- «Поліна: виконано» — разом із її фото
create or replace function nana_priv.task_mark(p_person uuid, p_done boolean, p_by uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare v uuid; a tasks; who staff; boss staff; n_all int; n_done int; k uuid; ph text[]; site text;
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
  select coalesce(array_agg(f), '{}') into ph from unnest(a.photos) f where split_part(f, '/', 1) = who.user_id::text;   -- фото, які додала виконавиця
  select regexp_replace(coalesce(nullif(site_url, ''), 'https://nanastudio.com.ua/'), '#.*$', '') into site from settings where id = 1;
  perform net.http_post(
    url := 'https://arkwtpihdaqnwhdcjpqf.supabase.co/functions/v1/tg-bot',
    body := jsonb_build_object('action', 'send', 'chat_id', boss.tg_chat_id, 'text',
      '✅ <b>' || nana_priv.h(who.first_name) || ': виконано</b>' || chr(10) || nana_priv.h(a.title)
        || case when n_all > 1 then chr(10) || 'Готово ' || n_done || ' з ' || n_all else '' end
        || case when cardinality(ph) > 0 then chr(10) || '📷 Фото: ' || cardinality(ph) || ' 👇' else '' end, 'photos', to_jsonb(ph))
      || case when cardinality(ph) > 0 then jsonb_build_object('buttons', jsonb_build_array(jsonb_build_array(jsonb_build_object('text', '📋 Відкрити завдання', 'url', site || '#/staff/tasks')))) else '{}'::jsonb end,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-hook-key', k::text),
    timeout_milliseconds := 30000);
  return true;
end $$;
revoke execute on function nana_priv.task_mark(uuid, boolean, uuid) from public, anon, authenticated;

create or replace function nana_priv.task_ph(p_id uuid, p_add text[], p_drop text[], p_any boolean) returns text[]
language plpgsql security definer set search_path = public as $$
declare mx int; l text[];
begin
  select task_photos into mx from settings where id = 1;
  if exists (select 1 from unnest(p_add) f where f is null or split_part(f, '/', 1) is distinct from auth.uid()::text
       or not exists (select 1 from storage.objects o where o.bucket_id = 'tasks' and o.name = f)) then raise exception 'Фото не збереглося — додайте його ще раз'; end if;
  if not p_any and exists (select 1 from unnest(p_drop) f where split_part(f, '/', 1) is distinct from auth.uid()::text) then raise exception 'Прибрати можна лише своє фото'; end if;
  update tasks t set photos = coalesce((select array_agg(u.f order by u.n)
      from unnest(t.photos || array(select f from unnest(p_add) f where f <> all(t.photos))) with ordinality u(f, n) where u.f <> all(coalesce(p_drop, '{}'))), '{}')
   where t.id = p_id returning t.photos into l;
  -- перше фото результату, якщо воно обовʼязкове, проходить і понад ліміт — інакше завдання не закрити
  if cardinality(p_add) > 0 and cardinality(l) > mx and not (cardinality(l) = mx + 1 and (select need_photo from tasks where id = p_id)
       and (select count(*) from unnest(l) f where split_part(f, '/', 1) = auth.uid()::text) = 1) then raise exception 'До завдання можна додати не більше % фото', mx; end if;
  return l;
end $$;
revoke execute on function nana_priv.task_ph(uuid, text[], text[], boolean) from public, anon, authenticated;

-- p_need — чи потрібне фото результату (null — не змінювати)
drop function if exists task_save(uuid, text, text, date, time, uuid[]);
drop function if exists task_save(uuid, text, text, date, time, uuid[], text[], text[]);
create or replace function task_save(p_id uuid, p_title text, p_note text, p_day date, p_time time, p_people uuid[], p_add text[] default null, p_drop text[] default null, p_need boolean default null) returns uuid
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
    insert into tasks (title, note, day, at_time, personal, created_by, need_photo)
      values (btrim(p_title), left(nullif(btrim(p_note), ''), 2000), p_day, tm, ids = array[m], m, coalesce(p_need, false)) returning id into v;
  else
    select * into a from tasks where id = p_id for update;
    if not found then raise exception 'Цього завдання вже немає — його видалили'; end if;
    if a.created_by is distinct from m and not (boss and not a.personal) then raise exception 'Змінити завдання може той, хто його поставив, або власниця'; end if;
    update tasks set title = btrim(p_title), note = left(nullif(btrim(p_note), ''), 2000), day = p_day, at_time = tm, need_photo = coalesce(p_need, need_photo),
           personal = (created_by is not null and ids = array[created_by]) where id = p_id;
    delete from task_people where task_id = p_id and staff_id <> all(ids);
    if (a.day, a.at_time) is distinct from (p_day, tm) then
      update task_people set next_at = nana_priv.task_next(p_day, tm, hh), reminded = 0 where task_id = p_id and done_at is null;
    end if;
  end if;
  with n as (
    insert into task_people (task_id, staff_id, next_at) select v, u, nana_priv.task_next(p_day, tm, hh) from unnest(ids) u
      on conflict (task_id, staff_id) do nothing returning id, staff_id)
  select array_agg(n.id) into fresh from n;
  if p_add is not null or p_drop is not null then perform nana_priv.task_ph(v, p_add, p_drop, true); end if;
  update tasks set done_at = case when exists (select 1 from task_people q where q.task_id = v and q.done_at is null) then null else coalesce(done_at, now()) end where id = v;
  foreach x in array coalesce(fresh, '{}'::uuid[]) loop perform nana_priv.task_post(x, true); end loop;
  return v;
end $$;
revoke execute on function task_save(uuid, text, text, date, time, uuid[], text[], text[], boolean) from public, anon;
grant execute on function task_save(uuid, text, text, date, time, uuid[], text[], text[], boolean) to authenticated;

create or replace function task_photo(p_id uuid, p_add text[] default null, p_drop text[] default null) returns text[]
language plpgsql security definer set search_path = public as $$
declare m uuid := me(); a tasks; edit boolean; l text[];
begin
  if m is null then raise exception 'Увійдіть у програму'; end if;
  select * into a from tasks where id = p_id for update;
  if not found then raise exception 'Цього завдання вже немає — його видалили'; end if;
  edit := a.created_by is not distinct from m or (coalesce(is_boss(), false) and not a.personal);
  if not edit and not exists (select 1 from task_people q where q.task_id = p_id and q.staff_id = m) then
    raise exception 'Додати фото може той, хто поставив завдання, або відповідальна'; end if;
  l := nana_priv.task_ph(p_id, p_add, p_drop, edit);
  if not edit and p_drop is not null and exists (select 1 from task_people q where q.task_id = p_id and q.staff_id = m and q.done_at is not null and nana_priv.task_need(q.id)) then
    raise exception 'Це фото результату. Спершу поверніть завдання в роботу'; end if;
  return l;
end $$;
revoke execute on function task_photo(uuid, text[], text[]) from public, anon;
grant execute on function task_photo(uuid, text[], text[]) to authenticated;

create or replace function task_done(p_person uuid, p_done boolean) returns boolean
language plpgsql security definer set search_path = public as $$
declare m uuid := me(); x record;
begin
  if m is null then raise exception 'Увійдіть у програму'; end if;
  select p.staff_id, a.created_by, a.personal into x from task_people p join tasks a on a.id = p.task_id where p.id = p_person;
  if not found then raise exception 'Цього завдання вже немає — його видалили'; end if;
  if x.staff_id <> m and x.created_by is distinct from m and not (coalesce(is_boss(), false) and not x.personal) then
    raise exception 'Позначити може відповідальна або власниця'; end if;
  if p_done and x.staff_id = m and nana_priv.task_need(p_person) then raise exception 'Спершу додайте фото результату'; end if;
  return nana_priv.task_mark(p_person, p_done, m);
end $$;
revoke execute on function task_done(uuid, boolean) from public, anon;
grant execute on function task_done(uuid, boolean) to authenticated;

create or replace function task_done_tg(p_person uuid, p_chat bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
declare x record;
begin
  select p.staff_id, p.done_at, a.title, s.first_name into x
    from task_people p join tasks a on a.id = p.task_id join staff s on s.id = p.staff_id
   where p.id = p_person and s.tg_chat_id = p_chat and s.is_active;
  if not found then return jsonb_build_object('err', 'gone'); end if;
  if x.done_at is not null then return jsonb_build_object('already', true, 'title', x.title, 'name', x.first_name); end if;
  if nana_priv.task_need(p_person) then return jsonb_build_object('err', 'photo'); end if;
  perform nana_priv.task_mark(p_person, true, x.staff_id);
  return jsonb_build_object('ok', true, 'title', x.title, 'name', x.first_name);
end $$;
revoke execute on function task_done_tg(uuid, bigint) from public, anon, authenticated;
grant execute on function task_done_tg(uuid, bigint) to service_role;

-- самоперевірка: пробні завдання створюються й одразу скасовуються, у базі й у Telegram нічого не лишається;
-- якщо щось не так — помилка «test N», і все оновлення скасовується
do $$
declare o staff; w staff; t uuid; pw uuid; po uuid; fo text; fw text; many text[]; n int := 0;
begin
  begin
    select * into o from staff where role = 'owner' and is_active and user_id is not null order by sort limit 1;
    select * into w from staff where role = 'master' and is_active and user_id is not null order by sort limit 1;
    if o.id is null or w.id is null then raise exception 'TASKS_TEST_OK'; end if;
    fo := o.user_id || '/test-46.jpg'; fw := w.user_id || '/test-46.jpg';
    select array_agg(o.user_id || '/test-46-' || g || '.jpg') into many from generate_series(1, (select task_photos from settings where id = 1)) g;
    insert into storage.objects (bucket_id, name) select 'tasks', f from unnest(many || array[fo, fw, w.user_id || '/test-46-2.jpg']) f;
    perform set_config('request.jwt.claim.sub', o.user_id::text, true), set_config('request.jwt.claims', json_build_object('sub', o.user_id, 'role', 'authenticated')::text, true);
    -- 1: вимога діє на відповідальну, але не на того, хто поставив
    t := task_save(null, 'проба', null, null, null, array[w.id, o.id], array[fo], null, true);
    select id into pw from task_people where task_id = t and staff_id = w.id; select id into po from task_people where task_id = t and staff_id = o.id;
    if not nana_priv.task_need(pw) or nana_priv.task_need(po) then raise exception 'test 1'; end if;
    -- 2: зміна без p_need вимогу не чіпає; з false — знімає, з true — повертає
    perform task_save(t, 'проба 2', null, null, null, array[w.id, o.id]);
    if not (select need_photo from tasks where id = t) then raise exception 'test 2'; end if;
    perform task_save(t, 'проба 2', null, null, null, array[w.id, o.id], null, null, false);
    if nana_priv.task_need(pw) then raise exception 'test 2b'; end if;
    perform task_save(t, 'проба 2', null, null, null, array[w.id, o.id], null, null, true);
    -- 3–4: без фото не закрити ні в програмі, ні кнопкою в боті
    perform set_config('request.jwt.claim.sub', w.user_id::text, true), set_config('request.jwt.claims', json_build_object('sub', w.user_id, 'role', 'authenticated')::text, true);
    begin perform task_done(pw, true); exception when others then n := 1; end;
    if n <> 1 or (select done_at from task_people where id = pw) is not null then raise exception 'test 3'; end if;
    if w.tg_chat_id is not null and task_done_tg(pw, w.tg_chat_id)->>'err' is distinct from 'photo' then raise exception 'test 4'; end if;
    -- 5: з фото — закривається; 6: прибрати це фото після «виконано» не можна
    perform task_photo(t, array[fw]);
    if nana_priv.task_need(pw) or not task_done(pw, true) then raise exception 'test 5'; end if;
    n := 0;
    begin perform task_photo(t, null, array[fw]); exception when others then n := 1; end;
    if n <> 1 or not (select fw = any(photos) from tasks where id = t) then raise exception 'test 6'; end if;
    -- 7: місця для фото вже немає — перше фото результату все одно додається, друге ні; 8: власниця закриває за іншу без фото
    perform set_config('request.jwt.claim.sub', o.user_id::text, true), set_config('request.jwt.claims', json_build_object('sub', o.user_id, 'role', 'authenticated')::text, true);
    t := task_save(null, 'проба 3', null, null, null, array[w.id], many, null, true);
    select id into pw from task_people where task_id = t;
    perform set_config('request.jwt.claim.sub', w.user_id::text, true), set_config('request.jwt.claims', json_build_object('sub', w.user_id, 'role', 'authenticated')::text, true);
    perform task_photo(t, array[fw]);
    n := 0;
    begin perform task_photo(t, array[w.user_id || '/test-46-2.jpg']); exception when others then n := 1; end;
    if n <> 1 or (select cardinality(photos) from tasks where id = t) <> cardinality(many) + 1 then raise exception 'test 7'; end if;
    perform task_photo(t, null, array[fw]);
    perform set_config('request.jwt.claim.sub', o.user_id::text, true), set_config('request.jwt.claims', json_build_object('sub', o.user_id, 'role', 'authenticated')::text, true);
    if not nana_priv.task_need(pw) or not task_done(pw, true) then raise exception 'test 8'; end if;
    raise exception 'TASKS_TEST_OK';
  exception when others then
    if sqlerrm <> 'TASKS_TEST_OK' then raise; end if;
  end;
end $$;

notify pgrst, 'reload schema';
select (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'tasks' and column_name = 'need_photo') as need_col, (select count(*) from pg_proc where proname = 'task_save') as save_fn, (select max(pronargs) from pg_proc where proname = 'task_save') as save_args, (select count(*) from tasks where need_photo) as need_now;
