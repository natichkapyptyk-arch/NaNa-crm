-- 2026-12-23 update-50: додати послугу до візиту, який уже почався, не змінюючи його часу. Наявні записи не змінюються; можна запускати повторно.
-- Бота оновлювати не треба. Очікуваний результат: fn 1, staff_can true, anon_can false.

-- додати послугу до візиту, який уже почався, не змінюючи його часу (23.12.2026, update-50): коли фактично зробили більше, а далі вже інша клієнтка.
-- Нова послуга стає в кінець найдовшої послуги цього майстра у візиті й бере частину її часу (не більше половини) — візит лишається «від–до»,
-- накладань немає. Майстриня — у своїх записах, власниця й адмін — у будь-яких
create or replace function visit_extra(p_visit uuid, p_staff uuid, p_service uuid, p_price numeric default null, p_note text default null)
returns uuid language plpgsql volatile security definer set search_path = public as $$
declare a appointments; v_dur int; v_price numeric; v_len int; v_from timestamptz; v_id uuid;
begin
  if not coalesce(is_staff(), false) then raise exception 'Немає доступу'; end if;
  if p_visit is null or p_staff is null or p_service is null then raise exception 'Оберіть майстра й послугу'; end if;
  if not (coalesce(is_boss(), false) or p_staff = me()) then raise exception 'Майстер може змінювати лише свої записи'; end if;
  select coalesce(ms.dur, s.dur), coalesce(p_price, ms.price, s.price) into v_dur, v_price
    from services s join master_services ms on ms.service_id = s.id and ms.staff_id = p_staff and ms.is_active where s.id = p_service;
  if not found then raise exception 'Цей майстер не виконує обрану послугу'; end if;
  if v_price < 0 then raise exception 'Перевірте ціну'; end if;
  perform pg_advisory_xact_lock(hashtext(p_staff::text));
  select * into a from appointments where visit_id = p_visit and staff_id = p_staff and status in ('booked', 'done')
   order by ends_at - starts_at desc, starts_at desc limit 1 for update;
  if not found then raise exception 'У цьому візиті немає послуг цього майстра'; end if;
  if (select min(starts_at) from appointments where visit_id = p_visit and staff_id = p_staff and status in ('booked', 'done')) > now() then
    raise exception 'Візит ще не почався — додайте послугу після попередньої'; end if;
  v_len := extract(epoch from (a.ends_at - a.starts_at))::int / 60;
  if v_len < 2 then raise exception 'Візит закороткий, щоб додати послугу всередину'; end if;
  v_dur := least(v_dur, case when v_len >= 10 then v_len / 2 / 5 * 5 else v_len / 2 end);
  v_from := a.ends_at - make_interval(mins => v_dur);
  update appointments set ends_at = v_from, updated_at = now() where id = a.id;
  insert into appointments (visit_id, client_id, staff_id, service_id, starts_at, ends_at, price, note, demo)
    values (p_visit, a.client_id, p_staff, p_service, v_from, a.ends_at, v_price, nullif(trim(coalesce(p_note, '')), ''), a.demo)
    returning id into v_id;
  return v_id;
end $$;
revoke execute on function visit_extra(uuid, uuid, uuid, numeric, text) from public, anon;
grant execute on function visit_extra(uuid, uuid, uuid, numeric, text) to authenticated;

-- самоперевірка: пробні візити (2001 і 2100 рік) створюються й одразу скасовуються, у базі й у Telegram нічого не лишається;
-- якщо щось не так — помилка «test N», і все оновлення скасовується
do $$
declare o staff; w staff; w2 uuid; sv uuid; c uuid; v uuid; v2 uuid; vf uuid; a uuid; x uuid; r appointments; q appointments; n int; t0 timestamptz := '2001-01-02 10:00+02'; t1 timestamptz := '2001-01-02 12:00+02';
begin
  begin
    select * into o from staff where role = 'owner' and is_active and user_id is not null order by sort limit 1;
    select st.* into w from staff st where st.role = 'master' and st.is_active and st.user_id is not null
       and exists (select 1 from master_services m where m.staff_id = st.id and m.is_active) order by st.sort limit 1;
    select staff_id into w2 from master_services where is_active and staff_id <> w.id limit 1;
    select service_id into sv from master_services where staff_id = w.id and is_active limit 1;
    select id into c from clients limit 1;
    if o.id is null or w.id is null or w2 is null or c is null then raise exception 'EXTRA_TEST_OK'; end if;
    perform set_config('request.jwt.claim.sub', w.user_id::text, true), set_config('request.jwt.claims', json_build_object('sub', w.user_id, 'role', 'authenticated')::text, true);
    insert into visits (client_id) values (c) returning id into v; insert into visits (client_id) values (c) returning id into v2; insert into visits (client_id) values (c) returning id into vf;
    insert into appointments (visit_id, client_id, staff_id, service_id, starts_at, ends_at, price) values (v, c, w.id, sv, t0, t1, 1000) returning id into a;
    insert into appointments (visit_id, client_id, staff_id, service_id, starts_at, ends_at, price) values (v2, c, w.id, sv, t1, t1 + interval '1 hour', 500);   -- наступна клієнтка впритул
    -- 1: додали — візит той самий «від–до», послуги йдуть підряд, ціна своя
    x := visit_extra(v, w.id, sv, 200, ' проба ');
    select * into r from appointments where id = a; select * into q from appointments where id = x;
    if r.starts_at <> t0 or r.ends_at <> q.starts_at or q.ends_at <> t1 or q.ends_at - q.starts_at > interval '1 hour' or q.price <> 200 or q.note <> 'проба' or q.status <> 'booked' or q.visit_id <> v then raise exception 'test 1'; end if;
    -- 2: ще одна — уже до закритого візиту; оплачена послуга лишається оплаченою
    update appointments set status = 'done' where id = a;
    x := visit_extra(v, w.id, sv);
    select count(*) into n from appointments where visit_id = v and starts_at >= t0 and ends_at <= t1;
    if n <> 3 or (select status from appointments where id = a) <> 'done' or (select sum(ends_at - starts_at) from appointments where visit_id = v) <> t1 - t0 then raise exception 'test 2'; end if;
    -- 3: чужий майстер у візиті, якого там немає; візит у майбутньому
    n := 0; begin perform visit_extra(v, w2, sv); exception when others then n := 1; end;
    if n <> 1 then raise exception 'test 3'; end if;
    insert into appointments (visit_id, client_id, staff_id, service_id, starts_at, ends_at, price) values (vf, c, w.id, sv, '2100-01-04 10:00+02', '2100-01-04 12:00+02', 1000);
    n := 0; begin perform visit_extra(vf, w.id, sv); exception when others then n := 1; end;
    if n <> 1 then raise exception 'test 3b'; end if;
    -- 4: зміна послуги з тим самим часом проходить і тоді, коли впритул інша клієнтка
    perform set_config('request.jwt.claim.sub', o.user_id::text, true), set_config('request.jwt.claims', json_build_object('sub', o.user_id, 'role', 'authenticated')::text, true);
    select * into r from appointments where id = x;
    perform appt_service(x, sv, greatest(5, (extract(epoch from (r.ends_at - r.starts_at)) / 60)::int), 300, true);
    select * into q from appointments where id = x;
    if q.starts_at <> r.starts_at or q.ends_at <> r.ends_at or q.price <> 300 then raise exception 'test 4'; end if;
    raise exception 'EXTRA_TEST_OK';
  exception when others then
    if sqlerrm <> 'EXTRA_TEST_OK' then raise; end if;
  end;
end $$;

notify pgrst, 'reload schema';
select (select count(*) from pg_proc where proname = 'visit_extra') as fn, has_function_privilege('authenticated', 'visit_extra(uuid,uuid,uuid,numeric,text)', 'execute') as staff_can, has_function_privilege('anon', 'visit_extra(uuid,uuid,uuid,numeric,text)', 'execute') as anon_can;
