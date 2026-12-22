-- 2026-12-22 update-38: чайові майстрам. Наявних даних не змінює, можна запускати повторно.

-- чайові (22.12.2026, update-38): скільки клієнтка залишила майстрині за цей запис. Належать майстрині повністю (100%):
-- у суму оплати, виторг і відсоток не входять; у зарплату потрапляють за днем закриття візиту (payments.paid_at).
create table if not exists tips (
  appointment_id uuid primary key references appointments(id) on delete cascade,
  amount numeric(10,2) not null check (amount >= 0 and amount <= 100000),
  created_by uuid default auth.uid(),
  updated_at timestamptz not null default now()
);
alter table tips enable row level security;
revoke all on tips from anon, authenticated;
grant select on tips to authenticated;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'tips' and policyname = 'p_tips_read') then
    create policy p_tips_read on tips for select to authenticated
      using ((select is_boss()) or exists (select 1 from appointments a where a.id = tips.appointment_id and a.staff_id = (select me())));
  end if;
end $$;

-- внести / змінити чайові (0 — прибрати): власниця й адмін — будь-де, майстриня — у своєму записі, доки візит не завершено
create or replace function tip_set(p_appt uuid, p_amount numeric) returns void
language plpgsql security definer set search_path = public as $$
declare a appointments; w text; l text; was numeric; v numeric := round(coalesce(p_amount, 0), 2);
begin
  select * into a from appointments where id = p_appt;
  if a.id is null or not coalesce(is_staff(), false) then raise exception 'Немає доступу'; end if;
  if not (coalesce(is_boss(), false) or a.staff_id = me()) then raise exception 'Чайові можна вносити лише у своїх записах'; end if;
  if a.status not in ('booked', 'done') then raise exception 'Чайові можна внести лише в активний або завершений запис'; end if;
  if a.status = 'done' and not coalesce(is_boss(), false) then raise exception 'Змінити чайові в завершеному візиті може лише власниця або адмін'; end if;
  if v < 0 or v > 100000 then raise exception 'Перевірте суму чайових'; end if;
  select t.amount into was from tips t where t.appointment_id = p_appt;
  was := coalesce(was, 0);
  if was = v then return; end if;
  insert into tips (appointment_id, amount) values (p_appt, v)
    on conflict (appointment_id) do update set amount = excluded.amount, created_by = auth.uid(), updated_at = now();
  -- у журнал змін (бачить лише власниця)
  if not a.demo then
    select s.first_name into w from staff s where s.user_id = auth.uid() limit 1;
    select c.name || ' · ' || s.name || ' · ' || to_char(a.starts_at at time zone 'Europe/Kyiv', 'DD.MM HH24:MI') into l
      from clients c, services s where c.id = a.client_id and s.id = a.service_id;
    insert into audit_log (who, area, label, what)
      values (w, 'Оплати', l, case when was = 0 then 'чайові: ' || trim_scale(v) || ' ₴' when v = 0 then 'прибрано чайові: ' || trim_scale(was) || ' ₴'
        else 'чайові: ' || trim_scale(was) || ' → ' || trim_scale(v) || ' ₴' end);
  end if;
end $$;
revoke execute on function tip_set(uuid, numeric) from public, anon;
grant execute on function tip_set(uuid, numeric) to authenticated;

notify pgrst, 'reload schema';
