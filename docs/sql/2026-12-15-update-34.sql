-- 2026-12-15 update-34: «Підсумок дня» в Telegram — гроші за візити саме цього дня; закрите сьогодні за минулі дні — окремо, по днях. Даних не змінює, можна запускати повторно.

create or replace function nana_priv.dsum_text(d date, p_money boolean) returns text
language plpgsql stable security definer set search_path = public as $$
declare
  f timestamptz := d::timestamp at time zone 'Europe/Kyiv'; t timestamptz := (d + 1)::timestamp at time zone 'Europe/Kyiv';
  n_new int; n_online int; n_cancel int; n_ccl int; n_move int; n_done int; n_noshow int; n_open int; rev numeric;
  dn int; dc int; dm int; demo_on boolean; txt text; per text;
  wd text[] := array['понеділок', 'вівторок', 'середу', 'четвер', 'пʼятницю', 'суботу', 'неділю'];   -- «за …»
  since timestamptz; late text; eve text;
begin
  -- нові записи (візити), створені сьогодні
  select count(distinct a.visit_id), count(distinct a.visit_id) filter (where v.source = 'online') into n_new, n_online
    from appointments a join visits v on v.id = a.visit_id where not a.demo and a.created_at >= f and a.created_at < t;
  -- скасування й перенесення сьогодні (з історії записів)
  select count(distinct l.appointment_id) filter (where l.what like 'Скасовано%'),
         count(distinct l.appointment_id) filter (where l.what like 'Скасовано%' and a.cancelled_by = 'client'),
         count(distinct l.appointment_id) filter (where l.what like 'Перенесено%')
    into n_cancel, n_ccl, n_move
    from appt_log l join appointments a on a.id = l.appointment_id where not a.demo and l.at >= f and l.at < t;
  -- візити сьогодні: завершено, не прийшли, не закрито
  select count(distinct a.client_id) filter (where a.status = 'done'), count(*) filter (where a.status = 'noshow'),
         count(*) filter (where a.status = 'booked' and a.ends_at < now())
    into n_done, n_noshow, n_open
    from appointments a where not a.demo and a.starts_at >= f and a.starts_at < t;
  -- гроші — за візити саме цього дня (update-34), а не все, що сьогодні внесли в програму
  select coalesce(sum(p.amount), 0) into rev from payments p join appointments a on a.id = p.appointment_id where not a.demo and a.starts_at >= f and a.starts_at < t;
  -- закрито сьогодні за минулі дні — окремо, по днях візиту; eve — закрито вчора вже після вчорашнього підсумку (інакше ці гроші не потрапили б у жоден)
  select coalesce(demo_notify, true), case when dsum_hour is null then f else ((d - 1)::timestamp + make_interval(hours => dsum_hour)) at time zone 'Europe/Kyiv' end
    into demo_on, since from settings where id = 1;
  select string_agg(x.line, E'\n' order by x.day) filter (where not x.ev), string_agg(x.line, E'\n' order by x.day) filter (where x.ev)
    into late, eve
    from (select g.day, g.ev, '• за ' || wd[extract(isodow from g.day)::int] || ', ' || to_char(g.day, 'DD.MM') || ': '
                 || case when p_money then replace(trim(to_char(g.s, 'FM999G999G990')), ',', ' ') || ' ₴ · ' else '' end
                 || 'візитів ' || g.n || ' (' || g.who || ')' as line
            from (select (a.starts_at at time zone 'Europe/Kyiv')::date as day, p.paid_at < f as ev, count(distinct a.client_id) as n, sum(p.amount) as s,
                         string_agg(distinct m.first_name, ', ') as who
                    from payments p join appointments a on a.id = p.appointment_id join staff m on m.id = a.staff_id
                   where not a.demo and a.starts_at < f and p.paid_at >= since and p.paid_at < t
                   group by 1, 2) g) x;
  -- тестові (демо) — поки увімкнені тестові сповіщення
  dn := 0; dc := 0; dm := 0;
  if demo_on then
    select count(distinct n.appointment_id) filter (where n.kind = 'new'), count(distinct n.appointment_id) filter (where n.kind = 'cancel'),
           count(distinct n.appointment_id) filter (where n.kind = 'move')
      into dn, dc, dm
      from notifications n join appointments a on a.id = n.appointment_id where a.demo and n.created_at >= f and n.created_at < t;
  end if;
  -- за день нічого не було — порожньо (автоматичний підсумок тоді не надсилається)
  if n_new + n_cancel + n_move + n_done + n_noshow + n_open = 0 and rev = 0 and dn + dc + dm = 0 and late is null and eve is null then return ''; end if;
  txt := '📋 <b>Підсумок дня, ' || to_char(d, 'DD.MM') || '</b>'
    || E'\n✅ Завершено візитів: ' || n_done || case when p_money then E'\n💰 За ' || wd[extract(isodow from d)::int] || ': ' || replace(trim(to_char(rev, 'FM999G999G990')), ',', ' ') || ' ₴' else '' end
    || E'\n🆕 Нових записів: ' || n_new || case when n_online > 0 then ' (онлайн ' || n_online || ')' else '' end
    || E'\n🔁 Перенесено: ' || n_move
    || E'\n❌ Скасовано: ' || n_cancel || case when n_ccl > 0 then ' (клієнтом ' || n_ccl || ')' else '' end
    || case when n_noshow > 0 then E'\n🚫 Не прийшли: ' || n_noshow else '' end
    || case when n_open > 0 then E'\n⏳ Не закрито: ' || n_open || ' — закрийте в календарі' else '' end;
  -- по майстрах (лише ті, в кого щось було)
  select string_agg('• ' || m.first_name || ': ' || concat_ws(', ',
           nullif(x.done, 0) || ' зав.', nullif(x.canc, 0) || ' скас.', nullif(x.mv, 0) || ' перен.'), E'\n' order by m.sort, m.first_name)
    into per
    from staff m join lateral (
      select (select count(distinct a.client_id) from appointments a where a.staff_id = m.id and not a.demo and a.status = 'done' and a.starts_at >= f and a.starts_at < t) done,
             (select count(distinct l.appointment_id) from appt_log l join appointments a on a.id = l.appointment_id where a.staff_id = m.id and not a.demo and l.what like 'Скасовано%' and l.at >= f and l.at < t) canc,
             (select count(distinct l.appointment_id) from appt_log l join appointments a on a.id = l.appointment_id where a.staff_id = m.id and not a.demo and l.what like 'Перенесено%' and l.at >= f and l.at < t) mv
    ) x on true
   where m.is_active and not m.demo and (x.done + x.canc + x.mv) > 0;
  if per is not null then txt := txt || E'\n\n' || per; end if;
  if late is not null then txt := txt || E'\n\n🕓 <b>Закрито сьогодні за минулі дні</b>' || case when p_money then ' (окремо, не входить у суму за ' || wd[extract(isodow from d)::int] || ')' else '' end || E':\n' || late; end if;
  if eve is not null then txt := txt || E'\n\n🌙 <b>Закрито вчора вже після звіту</b>:\n' || eve; end if;
  if dn + dc + dm > 0 then txt := txt || E'\n\n🧪 Тестові (демо): нових ' || dn || ', скасовано ' || dc || ', перенесено ' || dm; end if;
  return txt;
end $$;
revoke execute on function nana_priv.dsum_text(date, boolean) from public, anon, authenticated;
