-- update-30 (08.12.2026): записи на завтра ввечері + незакриті записи зранку в Telegram. Можна запускати повторно.

-- записи на завтра (ввечері) і незакриті записи (зранку) в Telegram (08.12.2026, update-30)
-- майстрині — лише її записи; власниці й адміну — усі. Кілька карток в одному Telegram-чаті — одне повідомлення (пріоритет власниці / адміна)
alter table settings add column if not exists tomorrow_hour int default 22 check (tomorrow_hour between 0 and 23);   -- null — не надсилати
alter table settings add column if not exists tomorrow_sent date;
alter table settings add column if not exists unclosed_hour int default 9 check (unclosed_hour between 0 and 23);    -- null — не надсилати
alter table settings add column if not exists unclosed_sent date;

-- записи на завтра: p_staff = null — усім, хто має отримувати; інакше — лише цій співробітниці (кнопка «Надіслати зараз»)
create or replace function nana_priv.tomorrow_post(p_staff uuid default null) returns int
language plpgsql security definer set search_path = public as $$
declare st settings; k uuid; d date := (now() at time zone 'Europe/Kyiv')::date + 1; x record; t text; n int := 0; site text;
begin
  select * into st from settings where id = 1;
  select hook_key into k from app_secrets where id = 1;
  site := regexp_replace(coalesce(nullif(st.site_url, ''), 'https://nana-studio.pages.dev/'), '#.*$', '');
  for x in select distinct on (s.tg_chat_id) s.* from staff s where s.is_active and s.tg_chat_id is not null
             and ((p_staff is null and coalesce((s.notify->>'tg')::boolean, true) and coalesce((s.notify->>'tomorrow')::boolean, true)) or s.id = p_staff)
             order by s.tg_chat_id, (s.role in ('owner', 'admin')) desc, s.sort loop
    t := nana_priv.daily_text(x.id, x.role in ('owner', 'admin'), d);
    if t is null then
      if p_staff is null then continue; end if;
      t := 'Завтра записів немає.';
    end if;
    t := '🌙 ' || nana_priv.h(x.first_name) || ', добрий вечір!' || chr(10) || regexp_replace(t, 'на сьогодні', 'на завтра')
      || chr(10) || chr(10) || '<a href="' || site || '#/staff/cal/' || d || '">Відкрити календар на завтра</a>';
    perform net.http_post(
      url := 'https://arkwtpihdaqnwhdcjpqf.supabase.co/functions/v1/tg-bot',
      body := jsonb_build_object('action', 'send', 'chat_id', x.tg_chat_id, 'text', t),
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-hook-key', k::text));
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function nana_priv.tomorrow_post(uuid) from public, anon, authenticated;

create or replace function nana_priv.tomorrow_tick() returns int
language plpgsql security definer set search_path = public as $$
declare d date := (now() at time zone 'Europe/Kyiv')::date; hh int := extract(hour from now() at time zone 'Europe/Kyiv');
begin
  update settings set tomorrow_sent = d
   where id = 1 and tomorrow_hour is not null and hh >= tomorrow_hour and tomorrow_sent is distinct from d;
  if not found then return 0; end if;
  return nana_priv.tomorrow_post(null);
end $$;
revoke execute on function nana_priv.tomorrow_tick() from public, anon, authenticated;

-- незакриті записи (минулі дні, за останні 60 днів): текст або null, якщо все закрито
create or replace function nana_priv.unclosed_text(p_staff uuid, p_all boolean) returns text
language sql stable security definer set search_path = public as $$
  with a as (
    select a.starts_at, s.name sname, m.first_name mname, c.name cname,
           row_number() over (order by a.starts_at) rn, count(*) over () cnt
      from appointments a join services s on s.id = a.service_id join staff m on m.id = a.staff_id join clients c on c.id = a.client_id
     where not a.demo and a.status = 'booked'
       and a.starts_at < ((now() at time zone 'Europe/Kyiv')::date)::timestamp at time zone 'Europe/Kyiv'
       and a.starts_at > now() - interval '60 days'
       and (p_all or a.staff_id = p_staff))
  select case when count(*) = 0 then null else
    '⏳ <b>Незакриті записи: ' || max(cnt) || '</b>' || chr(10)
    || string_agg('• ' || to_char(starts_at at time zone 'Europe/Kyiv', 'DD.MM HH24:MI') || ' ' || nana_priv.h(cname) || ' — ' || nana_priv.h(sname)
                  || case when p_all then ' · ' || nana_priv.h(mname) else '' end, chr(10) order by starts_at) filter (where rn <= 20)
    || case when max(cnt) > 20 then chr(10) || '… і ще ' || (max(cnt) - 20) else '' end
    || chr(10) || chr(10) || 'Відкрийте запис у календарі → «Завершити й оплатити» або «Не прийшла».' end
  from a
$$;
revoke execute on function nana_priv.unclosed_text(uuid, boolean) from public, anon, authenticated;

create or replace function nana_priv.unclosed_post(p_staff uuid default null) returns int
language plpgsql security definer set search_path = public as $$
declare st settings; k uuid; x record; t text; n int := 0; site text; d0 date;
begin
  select * into st from settings where id = 1;
  select hook_key into k from app_secrets where id = 1;
  site := regexp_replace(coalesce(nullif(st.site_url, ''), 'https://nana-studio.pages.dev/'), '#.*$', '');
  for x in select distinct on (s.tg_chat_id) s.* from staff s where s.is_active and s.tg_chat_id is not null
             and ((p_staff is null and coalesce((s.notify->>'tg')::boolean, true) and coalesce((s.notify->>'unclosed')::boolean, true)) or s.id = p_staff)
             order by s.tg_chat_id, (s.role in ('owner', 'admin')) desc, s.sort loop
    t := nana_priv.unclosed_text(x.id, x.role in ('owner', 'admin'));
    if t is null then
      if p_staff is null then continue; end if;
      t := '✅ Незакритих записів немає — усе гаразд.';
    else
      select min((a.starts_at at time zone 'Europe/Kyiv')::date) into d0 from appointments a
       where not a.demo and a.status = 'booked' and a.starts_at < ((now() at time zone 'Europe/Kyiv')::date)::timestamp at time zone 'Europe/Kyiv'
         and a.starts_at > now() - interval '60 days' and (x.role in ('owner', 'admin') or a.staff_id = x.id);
      t := '☀️ ' || nana_priv.h(x.first_name) || ', доброго ранку!' || chr(10) || t || chr(10) || '<a href="' || site || '#/staff/cal/' || d0 || '">Відкрити календар</a>';
    end if;
    perform net.http_post(
      url := 'https://arkwtpihdaqnwhdcjpqf.supabase.co/functions/v1/tg-bot',
      body := jsonb_build_object('action', 'send', 'chat_id', x.tg_chat_id, 'text', t),
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-hook-key', k::text));
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function nana_priv.unclosed_post(uuid) from public, anon, authenticated;

create or replace function nana_priv.unclosed_tick() returns int
language plpgsql security definer set search_path = public as $$
declare d date := (now() at time zone 'Europe/Kyiv')::date; hh int := extract(hour from now() at time zone 'Europe/Kyiv');
begin
  update settings set unclosed_sent = d
   where id = 1 and unclosed_hour is not null and hh >= unclosed_hour and hh <= unclosed_hour + 3 and unclosed_sent is distinct from d;
  if not found then return 0; end if;
  return nana_priv.unclosed_post(null);
end $$;
revoke execute on function nana_priv.unclosed_tick() from public, anon, authenticated;

-- «Надіслати зараз» у Налаштуваннях — у бот того, хто натиснув
create or replace function tomorrow_send_now() returns int language plpgsql security definer set search_path = public as $$
declare me staff;
begin
  select * into me from staff where user_id = auth.uid() and is_active;
  if me.id is null then raise exception 'Немає доступу'; end if;
  if me.tg_chat_id is null then raise exception 'Спершу підключіть Telegram-бота у своїй картці («Персонал» → ваша картка)'; end if;
  return nana_priv.tomorrow_post(me.id);
end $$;
create or replace function unclosed_send_now() returns int language plpgsql security definer set search_path = public as $$
declare me staff;
begin
  select * into me from staff where user_id = auth.uid() and is_active;
  if me.id is null then raise exception 'Немає доступу'; end if;
  if me.tg_chat_id is null then raise exception 'Спершу підключіть Telegram-бота у своїй картці («Персонал» → ваша картка)'; end if;
  return nana_priv.unclosed_post(me.id);
end $$;
revoke execute on function tomorrow_send_now() from public, anon;
revoke execute on function unclosed_send_now() from public, anon;
grant execute on function tomorrow_send_now() to authenticated;
grant execute on function unclosed_send_now() to authenticated;

select cron.schedule('nana-tomorrow', '*/15 * * * *', 'select nana_priv.tomorrow_tick()')
 where not exists (select 1 from cron.job where jobname = 'nana-tomorrow');
select cron.schedule('nana-unclosed', '*/15 * * * *', 'select nana_priv.unclosed_tick()')
 where not exists (select 1 from cron.job where jobname = 'nana-unclosed');

-- журнал змін: назви нових налаштувань
create or replace function trg_audit() returns trigger language plpgsql security definer set search_path = public as $$
declare
  o jsonb; n jsonb; r jsonb; w text; l text; area text; d text[] := '{}'; k text;
  skip text[] := array['id', 'created_at', 'updated_at', 'sort', 'tg_link', 'photos', 'photo_url', 'demo',
    'daily_sent', 'close_sent', 'open_sent', 'nudge_sent', 'report_sent', 'weekly_sent', 'backup_sent', 'dsum_sent', 'tomorrow_sent', 'unclosed_sent', 'commission', 'commission_pct', 'paid_at', 'appointment_id', 'staff_id', 'service_id'];
  nm jsonb := '{"name":"назва","price":"ціна","dur":"тривалість, хв","is_active":"увімкнено","category":"категорія","description":"опис",
    "price_from":"ціна «від»","subgroup":"підгрупа","is_addon":"додаткова","role":"роль","first_name":"імʼя","last_name":"прізвище",
    "middle_name":"по батькові","phone":"телефон","email":"пошта","telegram":"Telegram","login":"логін","is_bookable":"онлайн-запис",
    "notify":"сповіщення","tg_chat_id":"Telegram-бот","user_id":"вхід","see_money":"бачить гроші","bio":"про себе","experience":"посада",
    "birth_date":"день народження","start_date":"працює з","amount":"сума","method":"спосіб оплати","day":"дата","note":"коментар",
    "open_time":"відкриття","close_time":"закриття","pay_methods":"способи оплати","salon_name":"назва салону","address":"адреса",
    "remind_hours":"нагадування, год","instagram":"Instagram","about":"про салон","last_start":"останній запис о","step_min":"крок запису, хв",
    "buffer_min":"перерва між записами, хв","lead_min":"запис не раніше ніж за, хв","max_days":"запис наперед, днів","cancel_hours":"скасування не пізніше ніж за, год","pay_link":"посилання на оплату","daily_hour":"розклад о","close_hour":"вечірня перевірка о","open_day":"нагадати відкрити графік з",
    "report_on":"щомісячний звіт","weekly_on":"підсумок тижня","backup_on":"резервна копія в Telegram","tomorrow_hour":"записи на завтра о","unclosed_hour":"незакриті записи зранку о","nudge1_days":"нагадати через, днів","nudge2_days":"«давно не були» через, днів",
    "nudge_pct":"знижка «давно не були», %","stale_days":"застарілі після, днів","site_url":"адреса сайту","tg_bot":"Telegram-бот салону"}';
begin
  if auth.uid() is null then return coalesce(new, old); end if;
  o := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  n := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  r := coalesce(n, o);
  if coalesce((r->>'demo')::boolean, false) then return coalesce(new, old); end if;
  select first_name into w from staff where user_id = auth.uid() limit 1;
  if tg_table_name = 'services' then area := 'Послуги'; l := r->>'name';
  elsif tg_table_name = 'master_services' then area := 'Послуги';
    select s.name || ' — ' || m.first_name into l from services s, staff m where s.id = (r->>'service_id')::uuid and m.id = (r->>'staff_id')::uuid;
  elsif tg_table_name = 'staff' then area := 'Персонал'; l := trim(coalesce(r->>'first_name', '') || ' ' || coalesce(r->>'last_name', ''));
  elsif tg_table_name = 'staff_pay' then area := 'Персонал';
    select trim(first_name || ' ' || last_name) into l from staff where id = (r->>'staff_id')::uuid;
    if tg_op = 'UPDATE' and (o->'commission_pct') is distinct from (n->'commission_pct') then
      d := array['відсоток майстра: ' || nana_priv.av(o->'commission_pct') || ' → ' || nana_priv.av(n->'commission_pct') || '%']; end if;
    if tg_op = 'INSERT' then d := array['відсоток майстра: ' || nana_priv.av(n->'commission_pct') || '%']; end if;
  elsif tg_table_name = 'settings' then area := 'Налаштування'; l := 'Налаштування салону';
  elsif tg_table_name = 'expenses' then area := 'Витрати'; l := coalesce(r->>'category', 'Витрата') || ' · ' || to_char((r->>'day')::date, 'DD.MM.YYYY');
  elsif tg_table_name = 'clients' then area := 'Клієнти'; l := coalesce(r->>'name', '') || ' · ' || coalesce(r->>'phone', '');
  elsif tg_table_name = 'payments' then area := 'Оплати';
    select c.name || ' · ' || s.name || ' · ' || to_char(a.starts_at at time zone 'Europe/Kyiv', 'DD.MM HH24:MI') into l
      from appointments a join clients c on c.id = a.client_id join services s on s.id = a.service_id where a.id = (r->>'appointment_id')::uuid;
  else area := tg_table_name; end if;

  if tg_table_name <> 'staff_pay' then
    if tg_op = 'INSERT' then
      d := array['додано' || case when tg_table_name = 'expenses' then ': ' || nana_priv.av(n->'amount') || ' ₴'
                                  when tg_table_name = 'services' then ': ' || nana_priv.av(n->'price') || ' ₴, ' || nana_priv.av(n->'dur') || ' хв'
                                  when tg_table_name = 'staff' then ', роль: ' || nana_priv.av(n->'role') else '' end];
    elsif tg_op = 'DELETE' then
      d := array['видалено' || case when tg_table_name in ('expenses', 'payments') then ': ' || nana_priv.av(o->'amount') || ' ₴' else '' end];
    else
      for k in select jsonb_object_keys(n) loop
        continue when k = any(skip);
        continue when tg_table_name = 'payments' and k not in ('amount', 'method');
        if (o->k) is distinct from (n->k) then
          d := d || (coalesce(nm->>k, k) || case when k in ('notify', 'bio', 'description', 'about', 'user_id', 'tg_chat_id') then ' змінено'
                     else ': ' || nana_priv.av(o->k) || ' → ' || nana_priv.av(n->k) end);
        end if;
      end loop;
    end if;
  end if;
  if coalesce(cardinality(d), 0) = 0 then return coalesce(new, old); end if;
  insert into audit_log (who, area, label, what) values (w, area, l, left(array_to_string(d, '; '), 1000));
  return coalesce(new, old);
end $$;
revoke execute on function trg_audit() from public, anon, authenticated;
