-- update-53 (28.12.2026): клієнтка переносить основну послугу в «Моєму записі» — її «додатково» (одразу після неї) переноситься разом.
-- Також «Донарощення більше 2-ох нігтів» і «Донарощеня нігтя» — додаткові (самі онлайн не записуються).
-- Блок do $$ — самоперевірка на тимчасовому записі: усе, що він створює, сам і повертає; якщо щось не так — помилка «TEST…», і база лишається як була.
-- Очікуваний результат: dodatkovi — дві назви (повторний запуск — порожньо), test_left = 0, perenesennia = ok.
-- Запускалось одним рядком без коментарів (те саме).

create or replace function client_move(p_token uuid, p_appt uuid, p_start timestamptz) returns void
language plpgsql volatile security definer set search_path = public as $$
declare a appointments; x record; h int; v_end timestamptz; v_err text; v_ids uuid[]; n int; v_add boolean; v_cat text;
begin
  select cancel_hours into h from settings where id = 1;
  select y.* into a from appointments y join visits v on v.id = y.visit_id where v.token = p_token and y.id = p_appt and y.status = 'booked';
  if a.id is null then raise exception 'Запис не знайдено'; end if;
  if a.starts_at < now() + make_interval(hours => h) then
    raise exception 'Онлайн перенести можна не пізніше ніж за % год до початку. Зателефонуйте в салон, будь ласка.', h;
  end if;
  perform pg_advisory_xact_lock(hashtext(a.staff_id::text));
  -- «додатково», що йде одразу після основної (той самий майстер і розділ), переноситься разом з нею (update-53)
  v_ids := array[a.id]; v_end := a.ends_at;
  select s.is_addon, s.category into v_add, v_cat from services s where s.id = a.service_id;
  if not v_add then
    for x in select y.id, y.starts_at, y.ends_at from appointments y join services s on s.id = y.service_id
        where y.visit_id = a.visit_id and y.staff_id = a.staff_id and y.status = 'booked' and s.is_addon and s.category = v_cat and y.starts_at >= a.ends_at
        order by y.starts_at loop
      exit when x.starts_at <> v_end;
      v_ids := v_ids || x.id; v_end := x.ends_at;
    end loop;
  end if;
  v_end := p_start + (v_end - a.starts_at); n := cardinality(v_ids);
  if exists (select 1 from appointments y where y.visit_id = a.visit_id and y.id <> all(v_ids) and y.status = 'booked'
              and y.starts_at < v_end and y.ends_at > p_start) then
    raise exception 'Цей час накладається на іншу вашу послугу';
  end if;
  -- пізніше — рухаємо з останньої, раніше — з першої, щоб послуги не зачіпали одна одну; перевірка часу — після (помилка все повертає)
  for i in 1 .. n loop
    update appointments set starts_at = p_start + (starts_at - a.starts_at), ends_at = p_start + (ends_at - a.starts_at), reminded = '{}', updated_at = now()
     where id = v_ids[case when p_start > a.starts_at then n + 1 - i else i end];
  end loop;
  for x in select y.id, y.starts_at, y.ends_at from appointments y where y.id = any(v_ids) order by y.starts_at loop
    v_err := slot_check(a.staff_id, x.starts_at, x.ends_at, x.id, x.id = a.id, a.visit_id);
    if v_err is not null then raise exception '%', v_err; end if;
  end loop;
exception when exclusion_violation then
  raise exception 'Цей час щойно зайняли. Оберіть інший, будь ласка.';
end $$;

do $$
declare m record; c uuid; v uuid; t uuid; a1 uuid; a2 uuid; s timestamptz; q interval := interval '15 minutes'; k int;
begin
  begin
    select o.staff_id st, o.service_id s1, o.dur d1, e.service_id s2, e.dur d2 into m
      from master_services o join services p on p.id = o.service_id and p.is_active and not p.is_addon
      join master_services e on e.staff_id = o.staff_id and e.is_active join services r on r.id = e.service_id and r.is_active and r.is_addon and r.category = p.category
     where o.is_active and exists (select 1 from month_open mo where mo.staff_id = o.staff_id and mo.month > now()) order by o.dur, e.dur limit 1;
    select g into s from generate_series(date_trunc('hour', now()) + interval '2 days', now() + interval '28 days', q) g
     where slot_check(m.st, g, g + make_interval(mins => m.d1 + m.d2 + 60), null, true, null) is null
       and slot_check(m.st, g + q, g + q + make_interval(mins => m.d1), null, true, null) is null limit 1;
    assert s is not null, 'TEST: немає вільного місця';
    insert into clients (name, phone) values ('Перевірка', '+380000005353') returning id into c;
    insert into visits (client_id, source) values (c, 'online') returning id, token into v, t;
    insert into appointments (visit_id, client_id, staff_id, service_id, starts_at, ends_at) values (v, c, m.st, m.s1, s, s + make_interval(mins => m.d1)) returning id into a1;
    insert into appointments (visit_id, client_id, staff_id, service_id, starts_at, ends_at) values (v, c, m.st, m.s2, s + make_interval(mins => m.d1), s + make_interval(mins => m.d1 + m.d2)) returning id into a2;
    perform client_move(t, a1, s + q);
    select count(*) into k from appointments where (id = a1 and starts_at = s + q) or (id = a2 and starts_at = s + q + make_interval(mins => m.d1) and ends_at = s + q + make_interval(mins => m.d1 + m.d2));
    assert k = 2, 'TEST: пізніше';
    perform client_move(t, a1, s);
    select count(*) into k from appointments where (id = a1 and starts_at = s) or (id = a2 and starts_at = s + make_interval(mins => m.d1));
    assert k = 2, 'TEST: раніше';
    insert into blocks (staff_id, starts_at, ends_at, reason) values (m.st, s + make_interval(mins => m.d1 + m.d2 + 5), s + make_interval(mins => m.d1 + m.d2 + 35), 'Перевірка');
    begin perform client_move(t, a1, s + q); assert false, 'TEST: закритий час'; exception when raise_exception then assert sqlerrm = 'Майстер закрив цей час', sqlerrm; end;
    select count(*) into k from appointments where (id = a1 and starts_at = s) or (id = a2 and starts_at = s + make_interval(mins => m.d1));
    assert k = 2, 'TEST: після відмови';
    raise exception 'probe ok';
  exception when raise_exception then if sqlerrm <> 'probe ok' then raise; end if;
  end;
end $$;

with u as (update services set is_addon = true where id in ('c8b292e8-a90e-4c2b-b09b-b5cc28384fff', 'f24a1604-9650-4e63-829a-2ca242ff80a3') and not is_addon returning name)
select (select string_agg(name, ', ' order by name) from u) as dodatkovi, (select count(*) from clients where phone = '+380000005353') as test_left, 'ok' as perenesennia;
