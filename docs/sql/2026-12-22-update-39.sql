-- 2026-12-22 update-39: спосіб чайових (готівка, QR…). Наявних даних не змінює, можна запускати повторно (після update-38).

-- спосіб чайових (22.12.2026, update-39): ті самі способи, що й в оплаті, — щоб каса сходилась. Старі чайові лишаються без способу.
alter table tips add column if not exists method text check (char_length(method) <= 60);

-- те саме, що tip_set(запис, сума), але зі способом; стара функція без способу лишається для сторінок, відкритих до оновлення
create or replace function tip_set(p_appt uuid, p_amount numeric, p_method text) returns void
language plpgsql security definer set search_path = public as $$
declare a appointments; cur tips; w text; l text; o text; n text;
  v numeric := round(coalesce(p_amount, 0), 2); m text := nullif(left(trim(coalesce(p_method, '')), 60), '');
begin
  select * into a from appointments where id = p_appt;
  if a.id is null or not coalesce(is_staff(), false) then raise exception 'Немає доступу'; end if;
  if not (coalesce(is_boss(), false) or a.staff_id = me()) then raise exception 'Чайові можна вносити лише у своїх записах'; end if;
  if a.status not in ('booked', 'done') then raise exception 'Чайові можна внести лише в активний або завершений запис'; end if;
  if a.status = 'done' and not coalesce(is_boss(), false) then raise exception 'Змінити чайові в завершеному візиті може лише власниця або адмін'; end if;
  if v < 0 or v > 100000 then raise exception 'Перевірте суму чайових'; end if;
  if v > 0 and m is null then raise exception 'Оберіть, як залишили чайові'; end if;
  if v = 0 then m := null; end if;
  select * into cur from tips t where t.appointment_id = p_appt;
  if coalesce(cur.amount, 0) = v and (v = 0 or cur.method is not distinct from m) then return; end if;
  insert into tips (appointment_id, amount, method) values (p_appt, v, m)
    on conflict (appointment_id) do update set amount = excluded.amount, method = excluded.method, created_by = auth.uid(), updated_at = now();
  -- у журнал змін (бачить лише власниця)
  if not a.demo then
    select s.first_name into w from staff s where s.user_id = auth.uid() limit 1;
    select c.name || ' · ' || s.name || ' · ' || to_char(a.starts_at at time zone 'Europe/Kyiv', 'DD.MM HH24:MI') into l
      from clients c, services s where c.id = a.client_id and s.id = a.service_id;
    o := trim_scale(cur.amount) || ' ₴' || coalesce(' (' || cur.method || ')', '');
    n := trim_scale(v) || ' ₴' || coalesce(' (' || m || ')', '');
    insert into audit_log (who, area, label, what)
      values (w, 'Оплати', l, case when coalesce(cur.amount, 0) = 0 then 'чайові: ' || n when v = 0 then 'прибрано чайові: ' || o else 'чайові: ' || o || ' → ' || n end);
  end if;
end $$;
revoke execute on function tip_set(uuid, numeric, text) from public, anon;
grant execute on function tip_set(uuid, numeric, text) to authenticated;

notify pgrst, 'reload schema';
