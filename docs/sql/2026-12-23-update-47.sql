-- 2026-12-23 update-47: перевірка виконання завдань — «Прийняти» / «Відхилити» у програмі й у боті. Усе, що вже виконано, стає прийнятим; можна запускати повторно.
-- Спершу — Deploy tg-bot, потім цей Run. Очікуваний результат: cols 3, fn 5, waiting 0.

-- перевірка виконання (23.12.2026, update-47): те, що виконала відповідальна, приймає або відхиляє той, хто поставив завдання.
-- task_people: done_at є, checked_at немає — чекає перевірки; checked_at — прийнято; returned_at, returned_note — коли й чому повернули.
-- tasks.done_at — коли прийнято роботу всіх. Без перевірки: завдання собі та те, що за людину закрив сам той, хто поставив.
do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'task_people' and column_name = 'checked_at') then
    alter table task_people add column checked_at timestamptz;
    update task_people set checked_at = done_at where done_at is not null;   -- усе, що вже виконано, вважаємо прийнятим
  end if;
end $$;
alter table task_people add column if not exists returned_at timestamptz;
alter table task_people add column if not exists returned_note text;

create or replace function nana_priv.task_need(p_person uuid) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select a.need_photo and p.staff_id is distinct from a.created_by and (select task_photos from settings where id = 1) > 0
      and not exists (select 1 from unnest(a.photos) f join storage.objects o on o.bucket_id = 'tasks' and o.name = f
        where split_part(f, '/', 1) = s.user_id::text and (p.returned_at is null or o.created_at > p.returned_at))
    from task_people p join tasks a on a.id = p.task_id join staff s on s.id = p.staff_id where p.id = p_person), false)
$$;
revoke execute on function nana_priv.task_need(uuid) from public, anon, authenticated;

-- повідомлення людині про завдання: текст і кнопка «Відкрити завдання»; p_extra — photos, task, review (див. дію send у tg-bot)
create or replace function nana_priv.task_tell(p_staff uuid, p_text text, p_extra jsonb default '{}') returns int
language plpgsql security definer set search_path = public as $$
declare x staff; k uuid; site text;
begin
  select * into x from staff where id = p_staff;
  if not found or not x.is_active or x.tg_chat_id is null
     or not coalesce((x.notify->>'tg')::boolean, true) or not coalesce((x.notify->>'task')::boolean, true) then return 0; end if;
  select hook_key into k from app_secrets where id = 1;
  select regexp_replace(coalesce(nullif(site_url, ''), 'https://nanastudio.com.ua/'), '#.*$', '') into site from settings where id = 1;
  perform net.http_post(
    url := 'https://arkwtpihdaqnwhdcjpqf.supabase.co/functions/v1/tg-bot',
    body := jsonb_build_object('action', 'send', 'chat_id', x.tg_chat_id, 'text', p_text,
      'buttons', jsonb_build_array(jsonb_build_array(jsonb_build_object('text', '📋 Відкрити завдання', 'url', site || '#/staff/tasks')))) || p_extra,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-hook-key', k::text),
    timeout_milliseconds := 30000);
  return 1;
end $$;
revoke execute on function nana_priv.task_tell(uuid, text, jsonb) from public, anon, authenticated;

create or replace function nana_priv.task_post(p_person uuid, p_new boolean) returns int
language plpgsql security definer set search_path = public as $$
declare x record; k uuid; site text; msg text; d date := (now() at time zone 'Europe/Kyiv')::date; late boolean;
begin
  select p.done_at, p.returned_at, p.returned_note, p.staff_id, a.title, a.note, a.photos, a.day, a.at_time, a.created_by, s.first_name, s.tg_chat_id, s.is_active, s.notify, c.first_name as author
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
    || case when x.returned_at is not null and x.returned_note is not null then chr(10) || '↩️ Що доробити: ' || nana_priv.h(x.returned_note) else '' end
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

create or replace function nana_priv.task_mark(p_person uuid, p_done boolean, p_by uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare v uuid; a tasks; q task_people; who staff; n_all int; n_done int; ph text[]; auto boolean;
begin
  select task_id into v from task_people where id = p_person;
  select * into a from tasks where id = v for update;          -- двоє натиснули одночасно — по черзі
  if not found then return false; end if;
  select * into q from task_people where id = p_person;
  select * into who from staff where id = q.staff_id;
  -- без перевірки: закрив сам той, хто поставив (за себе чи за іншу), завдання собі, або того, хто поставив, уже немає
  auto := p_by is not distinct from a.created_by or a.created_by is not distinct from q.staff_id or not exists (select 1 from staff where id = a.created_by and is_active);
  update task_people set done_at = case when p_done then now() end, checked_at = case when p_done and auto then now() end, reminded = 0,
         next_at = case when p_done then null else nana_priv.task_next(a.day, a.at_time, (select task_hour from settings where id = 1)) end
   where id = p_person and (done_at is not null) is distinct from p_done;
  if not found then return false; end if;
  select count(*), count(done_at) into n_all, n_done from task_people where task_id = v;
  update tasks set done_at = case when not exists (select 1 from task_people where task_id = v and checked_at is null) then now() end where id = v;
  if not p_done or a.created_by is null or a.created_by = p_by then return true; end if;
  -- фото, які додала виконавиця (після «Відхилити» — лише нові)
  select coalesce(array_agg(f), '{}') into ph from unnest(a.photos) f join storage.objects o on o.bucket_id = 'tasks' and o.name = f
   where split_part(f, '/', 1) = who.user_id::text and (q.returned_at is null or o.created_at > q.returned_at);
  perform nana_priv.task_tell(a.created_by, '✅ <b>' || nana_priv.h(who.first_name) || ': виконано</b>' || chr(10) || nana_priv.h(a.title)
      || case when n_all > 1 then chr(10) || 'Готово ' || n_done || ' з ' || n_all else '' end
      || case when cardinality(ph) > 0 then chr(10) || '📷 Фото: ' || cardinality(ph) || ' 👇' else '' end
      || case when auto then '' else chr(10) || 'Перевірте й натисніть «Прийняти» або «Відхилити».' end,
    jsonb_build_object('photos', to_jsonb(ph)) || case when auto then '{}'::jsonb else jsonb_build_object('review', p_person) end);
  return true;
end $$;
revoke execute on function nana_priv.task_mark(uuid, boolean, uuid) from public, anon, authenticated;

-- перевірка: прийняти або повернути на доопрацювання; відповідальній пише бот. ok — зроблено, gone — завдання немає, state — уже не чекає перевірки
create or replace function nana_priv.task_review(p_person uuid, p_ok boolean, p_note text, p_by uuid) returns text
language plpgsql security definer set search_path = public as $$
declare v uuid; a tasks; q task_people; nt text := left(nullif(btrim(p_note), ''), 500); nm text; by_nm text;
begin
  select task_id into v from task_people where id = p_person;
  select * into a from tasks where id = v for update;
  if not found then return 'gone'; end if;
  select * into q from task_people where id = p_person;
  if q.done_at is null or (p_ok and q.checked_at is not null) then return 'state'; end if;
  select nana_priv.h(first_name) into nm from staff where id = q.staff_id;
  select chr(10) || '✍️ Від кого: ' || nana_priv.h(first_name) into by_nm from staff where id = p_by;
  if p_ok then
    update task_people set checked_at = now() where id = p_person;
    update tasks set done_at = now() where id = v and not exists (select 1 from task_people where task_id = v and checked_at is null);
    perform nana_priv.task_tell(q.staff_id, '👍 <b>' || nm || ', прийнято</b>' || chr(10) || nana_priv.h(a.title) || coalesce(by_nm, ''));
  else
    update task_people set done_at = null, checked_at = null, returned_at = now(), returned_note = nt, reminded = 0,
           next_at = nana_priv.task_next(a.day, a.at_time, (select task_hour from settings where id = 1)) where id = p_person;
    update tasks set done_at = null where id = v;
    perform nana_priv.task_tell(q.staff_id, '↩️ <b>' || nm || ', завдання повернуто</b>' || chr(10) || nana_priv.h(a.title)
        || case when nt is not null then chr(10) || '💬 Що доробити: ' || nana_priv.h(nt) else '' end
        || case when nana_priv.task_need(p_person) then chr(10) || '📸 Щоб закрити, додайте нове фото результату' else '' end || coalesce(by_nm, ''),
      jsonb_build_object('task', p_person));
  end if;
  return 'ok';
end $$;
revoke execute on function nana_priv.task_review(uuid, boolean, text, uuid) from public, anon, authenticated;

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
  update tasks set done_at = case when exists (select 1 from task_people q where q.task_id = v and q.checked_at is null) then null else coalesce(done_at, now()) end where id = v;
  foreach x in array coalesce(fresh, '{}'::uuid[]) loop perform nana_priv.task_post(x, true); end loop;
  return v;
end $$;
revoke execute on function task_save(uuid, text, text, date, time, uuid[], text[], text[], boolean) from public, anon;
grant execute on function task_save(uuid, text, text, date, time, uuid[], text[], text[], boolean) to authenticated;

create or replace function task_done(p_person uuid, p_done boolean) returns boolean
language plpgsql security definer set search_path = public as $$
declare m uuid := me(); x record;
begin
  if m is null then raise exception 'Увійдіть у програму'; end if;
  select p.staff_id, p.checked_at, a.created_by, a.personal into x from task_people p join tasks a on a.id = p.task_id where p.id = p_person;
  if not found then raise exception 'Цього завдання вже немає — його видалили'; end if;
  if x.staff_id <> m and x.created_by is distinct from m and not (coalesce(is_boss(), false) and not x.personal) then
    raise exception 'Позначити може відповідальна або власниця'; end if;
  if p_done and x.staff_id = m and nana_priv.task_need(p_person) then raise exception 'Спершу додайте фото результату'; end if;
  if not p_done and x.checked_at is not null and x.created_by is distinct from m then
    raise exception 'Роботу вже прийнято. Повернути завдання може той, хто його поставив'; end if;
  return nana_priv.task_mark(p_person, p_done, m);
end $$;
revoke execute on function task_done(uuid, boolean) from public, anon;
grant execute on function task_done(uuid, boolean) to authenticated;

-- «Прийняти» (p_ok) або «Відхилити» у програмі: лише той, хто поставив завдання
create or replace function task_check(p_person uuid, p_ok boolean, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare m uuid := me(); x record; r text;
begin
  if m is null then raise exception 'Увійдіть у програму'; end if;
  select a.created_by into x from task_people p join tasks a on a.id = p.task_id where p.id = p_person;
  if not found then raise exception 'Цього завдання вже немає — його видалили'; end if;
  if x.created_by is distinct from m then raise exception 'Перевіряє той, хто поставив завдання'; end if;
  r := nana_priv.task_review(p_person, coalesce(p_ok, false), p_note, m);
  if r = 'state' then raise exception 'Це завдання вже не чекає перевірки — оновіть сторінку'; end if;
end $$;
revoke execute on function task_check(uuid, boolean, text) from public, anon;
grant execute on function task_check(uuid, boolean, text) to authenticated;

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
  return jsonb_build_object('ok', true, 'title', x.title, 'name', x.first_name, 'review',   -- хто перевірить; null — без перевірки
    (select c.first_name from task_people p join tasks a on a.id = p.task_id join staff c on c.id = a.created_by where p.id = p_person and p.checked_at is null));
end $$;
revoke execute on function task_done_tg(uuid, bigint) from public, anon, authenticated;
grant execute on function task_done_tg(uuid, bigint) to service_role;

-- кнопки «Прийняти» / «Відхилити» в боті та пояснення, що доробити: лише з Telegram того, хто поставив завдання
create or replace function task_check_tg(p_person uuid, p_chat bigint, p_ok boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare x record; r text;
begin
  select a.created_by, a.title, s.first_name into x
    from task_people p join tasks a on a.id = p.task_id join staff s on s.id = p.staff_id join staff c on c.id = a.created_by
   where p.id = p_person and c.tg_chat_id = p_chat and c.is_active;
  if not found then return jsonb_build_object('err', 'gone'); end if;
  r := nana_priv.task_review(p_person, p_ok, null, x.created_by);
  if r <> 'ok' then return jsonb_build_object('err', r); end if;
  return jsonb_build_object('ok', true, 'title', x.title, 'name', x.first_name);
end $$;
create or replace function task_note_tg(p_person uuid, p_chat bigint, p_text text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare x record; nt text := left(nullif(btrim(p_text), ''), 500);
begin
  select p.staff_id, p.done_at, p.returned_at, a.title, s.first_name into x
    from task_people p join tasks a on a.id = p.task_id join staff s on s.id = p.staff_id join staff c on c.id = a.created_by
   where p.id = p_person and c.tg_chat_id = p_chat and c.is_active for update of p;
  if not found or nt is null then return jsonb_build_object('err', 'gone'); end if;
  if x.done_at is not null or x.returned_at is null then return jsonb_build_object('err', 'state'); end if;
  update task_people set returned_note = nt where id = p_person;
  perform nana_priv.task_tell(x.staff_id, '💬 <b>' || nana_priv.h(x.first_name) || ', що доробити</b>' || chr(10) || nana_priv.h(x.title) || chr(10) || nana_priv.h(nt));
  return jsonb_build_object('ok', true, 'name', x.first_name);
end $$;
revoke execute on function task_check_tg(uuid, bigint, boolean), task_note_tg(uuid, bigint, text) from public, anon, authenticated;
grant execute on function task_check_tg(uuid, bigint, boolean), task_note_tg(uuid, bigint, text) to service_role;

-- самоперевірка: пробні завдання створюються й одразу скасовуються, у базі й у Telegram нічого не лишається;
-- якщо щось не так — помилка «test N», і все оновлення скасовується
do $$
declare o staff; w staff; t uuid; pw uuid; r task_people; f1 text; f2 text; n int; j jsonb;
begin
  begin
    select * into o from staff where role = 'owner' and is_active and user_id is not null order by sort limit 1;
    select * into w from staff where role = 'master' and is_active and user_id is not null order by sort limit 1;
    if o.id is null or w.id is null then raise exception 'TASKS_TEST_OK'; end if;
    perform set_config('request.jwt.claim.sub', o.user_id::text, true), set_config('request.jwt.claims', json_build_object('sub', o.user_id, 'role', 'authenticated')::text, true);
    t := task_save(null, 'проба', null, null, null, array[w.id]); select id into pw from task_people where task_id = t;
    -- 1: виконала — чекає перевірки; 2: сама прийняти не може
    perform set_config('request.jwt.claim.sub', w.user_id::text, true), set_config('request.jwt.claims', json_build_object('sub', w.user_id, 'role', 'authenticated')::text, true);
    if not task_done(pw, true) then raise exception 'test 1'; end if;
    select * into r from task_people where id = pw;
    if r.done_at is null or r.checked_at is not null or (select done_at from tasks where id = t) is not null then raise exception 'test 1b'; end if;
    n := 0; begin perform task_check(pw, true); exception when others then n := 1; end;
    if n <> 1 then raise exception 'test 2'; end if;
    -- 3: відхилили з поясненням — знову в роботі
    perform set_config('request.jwt.claim.sub', o.user_id::text, true), set_config('request.jwt.claims', json_build_object('sub', o.user_id, 'role', 'authenticated')::text, true);
    perform task_check(pw, false, ' переробити ');
    select * into r from task_people where id = pw;
    if r.done_at is not null or r.returned_at is null or r.returned_note is distinct from 'переробити' then raise exception 'test 3'; end if;
    n := 0; begin perform task_check(pw, true); exception when others then n := 1; end;
    if n <> 1 then raise exception 'test 3b'; end if;
    -- 4: виконала ще раз, прийняли — завдання закрите; 5: повернути прийняте сама вона не може, той, хто поставив, — може
    perform set_config('request.jwt.claim.sub', w.user_id::text, true), set_config('request.jwt.claims', json_build_object('sub', w.user_id, 'role', 'authenticated')::text, true);
    perform task_done(pw, true);
    perform set_config('request.jwt.claim.sub', o.user_id::text, true), set_config('request.jwt.claims', json_build_object('sub', o.user_id, 'role', 'authenticated')::text, true);
    perform task_check(pw, true);
    if (select checked_at from task_people where id = pw) is null or (select done_at from tasks where id = t) is null then raise exception 'test 4'; end if;
    perform set_config('request.jwt.claim.sub', w.user_id::text, true), set_config('request.jwt.claims', json_build_object('sub', w.user_id, 'role', 'authenticated')::text, true);
    n := 0; begin perform task_done(pw, false); exception when others then n := 1; end;
    if n <> 1 then raise exception 'test 5'; end if;
    perform set_config('request.jwt.claim.sub', o.user_id::text, true), set_config('request.jwt.claims', json_build_object('sub', o.user_id, 'role', 'authenticated')::text, true);
    perform task_check(pw, false);
    if (select done_at from tasks where id = t) is not null or (select returned_note from task_people where id = pw) is not null then raise exception 'test 5b'; end if;
    -- 6: той, хто поставив, закрив за іншу — без перевірки; збереження завдання цього не змінює
    perform task_done(pw, true); perform task_save(t, 'проба 2', null, null, null, array[w.id]);
    if (select checked_at from task_people where id = pw) is null or (select done_at from tasks where id = t) is null then raise exception 'test 6'; end if;
    -- 7: завдання собі — без перевірки
    t := task_save(null, 'проба собі', null, null, null, array[o.id]); perform task_done((select id from task_people where task_id = t), true);
    if (select done_at from tasks where id = t) is null then raise exception 'test 7'; end if;
    -- 8: після «Відхилити» старе фото результату вже не рахується, нове — рахується
    f1 := w.user_id || '/test-47-1.jpg'; f2 := w.user_id || '/test-47-2.jpg';
    insert into storage.objects (bucket_id, name) values ('tasks', f1); insert into storage.objects (bucket_id, name, created_at) values ('tasks', f2, now() + interval '1 minute');
    t := task_save(null, 'проба з фото', null, null, null, array[w.id], null, null, true); select id into pw from task_people where task_id = t;
    perform set_config('request.jwt.claim.sub', w.user_id::text, true), set_config('request.jwt.claims', json_build_object('sub', w.user_id, 'role', 'authenticated')::text, true);
    perform task_photo(t, array[f1]); if not task_done(pw, true) then raise exception 'test 8'; end if;
    perform set_config('request.jwt.claim.sub', o.user_id::text, true), set_config('request.jwt.claims', json_build_object('sub', o.user_id, 'role', 'authenticated')::text, true);
    perform task_check(pw, false);
    if not nana_priv.task_need(pw) then raise exception 'test 8b'; end if;
    perform set_config('request.jwt.claim.sub', w.user_id::text, true), set_config('request.jwt.claims', json_build_object('sub', w.user_id, 'role', 'authenticated')::text, true);
    perform task_photo(t, array[f2]); if nana_priv.task_need(pw) or not task_done(pw, true) then raise exception 'test 8c'; end if;
    -- 9: кнопки в боті — лише з Telegram того, хто поставив
    if o.tg_chat_id is not null then
      if task_check_tg(pw, -1, true)->>'err' is distinct from 'gone' or task_note_tg(pw, o.tg_chat_id, 'рано')->>'err' is distinct from 'state' then raise exception 'test 9'; end if;
      j := task_check_tg(pw, o.tg_chat_id, false);
      if not coalesce((j->>'ok')::boolean, false) or task_check_tg(pw, o.tg_chat_id, true)->>'err' is distinct from 'state' then raise exception 'test 9b'; end if;
      j := task_note_tg(pw, o.tg_chat_id, 'світліше');
      if not coalesce((j->>'ok')::boolean, false) or (select returned_note from task_people where id = pw) is distinct from 'світліше' then raise exception 'test 9c'; end if;
    end if;
    raise exception 'TASKS_TEST_OK';
  exception when others then
    if sqlerrm <> 'TASKS_TEST_OK' then raise; end if;
  end;
end $$;

notify pgrst, 'reload schema';
select (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'task_people' and column_name in ('checked_at', 'returned_at', 'returned_note')) as cols, (select count(*) from pg_proc where proname in ('task_check', 'task_check_tg', 'task_note_tg', 'task_review', 'task_tell')) as fn, (select count(*) from task_people where done_at is not null and checked_at is null) as waiting;
