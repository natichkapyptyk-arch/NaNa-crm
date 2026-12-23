-- update-51 (23.12.2026): послуга, додана до візиту, який уже був, приходить як «Додано послугу до візиту», а не «Новий запис».
-- Запускати один раз у Supabase → SQL Editor → Run. Записи, ціни й старі сповіщення не змінюються.

create or replace function trg_appt_notify() returns trigger language plpgsql security definer set search_path = public as $$
declare k text; t text; ts text; b text; v_src text; v_old uuid; v_client boolean := false; v_actor text; p text;   -- p — перемикач у «Сповіщеннях» працівника
begin
  -- демо-записи теж сповіщають (поки сайт у тесті), з позначкою «🧪»; «Прибрати демо-дані» вимикає це (settings.demo_notify)
  if new.demo and not coalesce((select demo_notify from settings where id = 1), true) then return new; end if;
  if tg_op = 'INSERT' then
    select source into v_src from visits where id = new.visit_id;
    k := 'new'; t := case when v_src = 'online' then 'Новий онлайн-запис' else 'Новий запис' end; ts := 'Ви записали';
    v_client := v_src = 'online';
    -- послуга до візиту, який уже був (23.12.2026, update-51): не «Новий запис», а «Додано послугу до візиту».
    -- Послуги одного запису зберігаються за лічені секунди — вони й далі «Новий запис» (бот зводить їх за ті самі 20 секунд)
    if auth.uid() is not null and exists (select 1 from appointments x where x.visit_id = new.visit_id and x.id <> new.id
         and x.status in ('booked', 'done') and x.created_at < new.created_at - interval '20 seconds') then
      k := 'add'; p := 'new'; t := 'Додано послугу до візиту'; ts := 'Ви додали послугу до візиту'; v_client := false;
    end if;
  elsif new.status = 'cancel' and old.status <> 'cancel' then
    k := 'cancel'; t := case when new.cancelled_by = 'client' then 'Клієнт скасував запис' else 'Запис скасовано' end; ts := 'Ви скасували запис';
    v_client := new.cancelled_by = 'client';
  elsif new.starts_at <> old.starts_at or new.staff_id <> old.staff_id then
    k := 'move'; t := 'Запис перенесено'; ts := 'Ви перенесли запис'; v_old := old.staff_id;
  else
    return new;
  end if;
  if new.demo then t := '🧪 ' || t; ts := '🧪 ' || ts; end if;
  -- хто зробив зміну в панелі (для інших — «Запис перенесено — Поліна»)
  if not v_client and auth.uid() is not null then select first_name into v_actor from staff where user_id = auth.uid() limit 1; end if;
  select s.name || ' · ' || to_char(new.starts_at at time zone 'Europe/Kyiv', 'DD.MM HH24:MI') || '–'
         || to_char(new.ends_at at time zone 'Europe/Kyiv', 'HH24:MI') || ' · ' || m.first_name || ' · ' || c.name || ' ' || c.phone
    into b from services s, staff m, clients c where s.id = new.service_id and m.id = new.staff_id and c.id = new.client_id;
  -- онлайн-запис і скасування клієнтом — сповіщення всім (навіть якщо робили з пристрою, де відкрита панель);
  -- дія з панелі — автору сірий рядок «Ви записали…» (одразу прочитаний, без Telegram), іншим — звичайне сповіщення
  insert into notifications (staff_id, kind, title, body, appointment_id, day, read_at)
  select x.id, k, case when me then ts when v_actor is not null then t || ' — ' || v_actor else t end, b, new.id, (new.starts_at at time zone 'Europe/Kyiv')::date, case when me then now() end
  from (select x.*, (not v_client and x.user_id is not null and x.user_id = auth.uid()) as me from staff x) x
   where x.is_active and (x.id = new.staff_id or x.id = v_old or x.role in ('owner','admin') or x.me)
     and coalesce((x.notify->>coalesce(p, k))::boolean, true);
  return new;
end $$;

-- самоперевірка: пробні візити (2001 рік) створюються й одразу скасовуються, у базі й у Telegram нічого не лишається;
-- якщо щось не так — помилка «test N», і все оновлення скасовується
do $$
declare o staff; w staff; sv uuid; c uuid; v uuid; v2 uuid; a uuid; x uuid; y uuid; n int; t0 timestamptz := '2001-01-02 10:00+02'; h interval := '1 hour';
begin
  begin
    select * into o from staff where role = 'owner' and is_active and user_id is not null order by sort limit 1;
    select * into w from staff where role = 'master' and is_active and user_id is not null order by sort limit 1;
    select id into sv from services limit 1; select id into c from clients limit 1;
    if o.id is null or w.id is null or sv is null or c is null then raise exception 'ADD_TEST_OK'; end if;
    update staff set notify = coalesce(notify, '{}'::jsonb) || '{"new": true, "self": false}'::jsonb where id in (o.id, w.id);
    perform set_config('request.jwt.claim.sub', w.user_id::text, true), set_config('request.jwt.claims', json_build_object('sub', w.user_id, 'role', 'authenticated')::text, true);
    -- 1: новий запис і друга послуга того самого запису — обидва «Новий запис»
    insert into visits (client_id) values (c) returning id into v;
    insert into appointments (visit_id, client_id, staff_id, service_id, starts_at, ends_at, price) values (v, c, w.id, sv, t0, t0 + h, 1000) returning id into a;
    insert into appointments (visit_id, client_id, staff_id, service_id, starts_at, ends_at, price) values (v, c, w.id, sv, t0 + h, t0 + 2 * h, 200) returning id into x;
    if (select count(*) from notifications where appointment_id in (a, x) and staff_id = o.id and kind = 'new' and title = 'Новий запис — ' || w.first_name) <> 2 then raise exception 'test 1'; end if;
    -- 2: послуга до візиту, створеного раніше, — «Додано…» власниці, автору сірий рядок «Ви додали…» (одразу прочитаний)
    update appointments set created_at = now() - interval '1 day' where id in (a, x);
    insert into appointments (visit_id, client_id, staff_id, service_id, starts_at, ends_at, price) values (v, c, w.id, sv, t0 + 2 * h, t0 + 3 * h, 300) returning id into y;
    if (select count(*) from notifications where appointment_id = y and staff_id = o.id and kind = 'add' and title = 'Додано послугу до візиту — ' || w.first_name and read_at is null) <> 1
       or (select count(*) from notifications where appointment_id = y and staff_id = w.id and kind = 'add' and title = 'Ви додали послугу до візиту' and read_at is not null) <> 1
       or exists (select 1 from notifications where appointment_id = y and kind <> 'add') then raise exception 'test 2'; end if;
    -- 3: до онлайн-візиту послугу додала студія — це теж «Додано…», а не «Новий онлайн-запис»
    insert into visits (client_id, source) values (c, 'online') returning id into v2;
    insert into appointments (visit_id, client_id, staff_id, service_id, starts_at, ends_at, price) values (v2, c, w.id, sv, t0 + 4 * h, t0 + 5 * h, 1000) returning id into a;
    if (select title from notifications where appointment_id = a and staff_id = o.id) <> 'Новий онлайн-запис' then raise exception 'test 3a'; end if;
    update appointments set created_at = now() - interval '1 day' where id = a;
    insert into appointments (visit_id, client_id, staff_id, service_id, starts_at, ends_at, price) values (v2, c, w.id, sv, t0 + 5 * h, t0 + 6 * h, 200) returning id into y;
    if (select kind || title from notifications where appointment_id = y and staff_id = o.id) <> 'addДодано послугу до візиту — ' || w.first_name then raise exception 'test 3'; end if;
    -- 4: хто вимкнув «Нові записи», той і про додані послуги не отримує; решту скасували — це знову «Новий запис»
    update staff set notify = notify || '{"new": false}'::jsonb where id = o.id;
    insert into appointments (visit_id, client_id, staff_id, service_id, starts_at, ends_at, price) values (v2, c, w.id, sv, t0 + 6 * h, t0 + 7 * h, 200) returning id into y;
    if exists (select 1 from notifications where appointment_id = y and staff_id = o.id) then raise exception 'test 4'; end if;
    update staff set notify = notify || '{"new": true}'::jsonb where id = o.id;
    update appointments set status = 'cancel' where visit_id = v;
    insert into appointments (visit_id, client_id, staff_id, service_id, starts_at, ends_at, price) values (v, c, w.id, sv, t0, t0 + h, 200) returning id into y;
    if (select kind from notifications where appointment_id = y and staff_id = o.id) <> 'new' then raise exception 'test 4b'; end if;
    raise exception 'ADD_TEST_OK';
  exception when others then
    if sqlerrm <> 'ADD_TEST_OK' then raise; end if;
  end;
end $$;

notify pgrst, 'reload schema';
select position('Додано послугу до візиту' in prosrc) > 0 as add_text, (select count(*) from notifications where kind = 'add') as add_now from pg_proc where proname = 'trg_appt_notify';
