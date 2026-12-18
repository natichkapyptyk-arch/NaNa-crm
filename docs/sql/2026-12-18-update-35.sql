-- 2026-12-18 update-35: у списку клієнтів кілька послуг за один день — один візит (а не кілька). Даних не змінює, можна запускати повторно.

create or replace function clients_stats() returns table (
  id uuid, name text, phone text, contact text, instagram text, birthday date, note text, tg boolean, demo boolean,
  created_at timestamptz, visits int, last_visit timestamptz, next_visit timestamptz, spent numeric, cancels int, noshows int)
language sql stable security definer set search_path = public as $$
  select c.id, c.name, c.phone, c.contact, c.instagram, c.birthday, c.note, c.tg_chat_id is not null, c.demo, c.created_at,
    count(distinct (a.starts_at at time zone 'Europe/Kyiv')::date) filter (where a.status = 'done')::int,   -- кілька послуг за один день — один візит (update-35)
    max(a.starts_at) filter (where a.status = 'done'),
    min(a.starts_at) filter (where a.status = 'booked' and a.starts_at > now()),
    case when sees_money() then coalesce((select sum(p.amount) from payments p join appointments x on x.id = p.appointment_id where x.client_id = c.id), 0) end,
    count(a.id) filter (where a.status = 'cancel')::int,
    count(a.id) filter (where a.status = 'noshow')::int
  from clients c left join appointments a on a.client_id = c.id
  where is_staff()
  group by c.id
$$;
