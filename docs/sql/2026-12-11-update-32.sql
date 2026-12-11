-- update-32 (11.12.2026): виплати зарплати за будь-який період — день, тиждень або свої дати (було лише тиждень). Можна запускати повторно.
-- Нічого не видаляє: стовпчик «тиждень з» (week_start) перейменовано на period_from, додано period_to (для вже позначених тижнів — неділя).

-- виплати зарплати (11.12.2026, update-31; update-32 — за будь-який період: день, тиждень, свої дати):
-- власниця позначає в «Зарплаті», що зарплату за період видали. Бачать і змінюють лише власниці; майстриня може бачити лише свої виплати.
create table if not exists salary_payouts (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references staff(id) on delete cascade,
  period_from date not null,                 -- за який період виплата: з…
  period_to date not null,                   -- …по (день — та сама дата, тиждень — пн–нд)
  amount numeric(10,2) not null check (amount >= 0),
  paid_on date not null default ((now() at time zone 'Europe/Kyiv')::date),   -- коли видали
  note text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  constraint salary_payouts_period_check check (period_to >= period_from)
);
-- перехід з update-31 (було лише «тиждень з» — week_start)
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'salary_payouts' and column_name = 'week_start') then
    alter table salary_payouts rename column week_start to period_from;
  end if;
end $$;
alter table salary_payouts add column if not exists period_to date;
update salary_payouts set period_to = period_from + 6 where period_to is null;
alter table salary_payouts alter column period_to set not null;
alter table salary_payouts drop constraint if exists salary_payouts_week_start_check;
alter table salary_payouts drop constraint if exists salary_payouts_period_check;
alter table salary_payouts add constraint salary_payouts_period_check check (period_to >= period_from);
drop index if exists salary_payouts_week;
drop index if exists salary_payouts_staff;
create index if not exists salary_payouts_period on salary_payouts (period_from, period_to);
create index if not exists salary_payouts_staff_period on salary_payouts (staff_id, period_from);
alter table salary_payouts enable row level security;   -- уже ввімкнено з update-31; рядок — щоб Supabase не попереджав

-- журнал змін: виплата «за 11.12.2026» або «за 07.12.2026 – 13.12.2026»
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
    "period_from":"період з","period_to":"період по","paid_on":"дата виплати","nudge_pct":"знижка «давно не були», %","stale_days":"застарілі після, днів","site_url":"адреса сайту","tg_bot":"Telegram-бот салону"}';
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
  elsif tg_table_name = 'salary_payouts' then area := 'Зарплата';
    select trim(first_name || ' ' || coalesce(last_name, '')) || ' · за ' || to_char((r->>'period_from')::date, 'DD.MM.YYYY')
      || case when (r->>'period_to') is distinct from (r->>'period_from') then ' – ' || to_char((r->>'period_to')::date, 'DD.MM.YYYY') else '' end
      into l from staff where id = (r->>'staff_id')::uuid;
  elsif tg_table_name = 'expenses' then area := 'Витрати'; l := coalesce(r->>'category', 'Витрата') || ' · ' || to_char((r->>'day')::date, 'DD.MM.YYYY');
  elsif tg_table_name = 'clients' then area := 'Клієнти'; l := coalesce(r->>'name', '') || ' · ' || coalesce(r->>'phone', '');
  elsif tg_table_name = 'payments' then area := 'Оплати';
    select c.name || ' · ' || s.name || ' · ' || to_char(a.starts_at at time zone 'Europe/Kyiv', 'DD.MM HH24:MI') into l
      from appointments a join clients c on c.id = a.client_id join services s on s.id = a.service_id where a.id = (r->>'appointment_id')::uuid;
  else area := tg_table_name; end if;

  if tg_table_name <> 'staff_pay' then
    if tg_op = 'INSERT' then
      d := array['додано' || case when tg_table_name in ('expenses', 'salary_payouts') then ': ' || nana_priv.av(n->'amount') || ' ₴'
                                  when tg_table_name = 'services' then ': ' || nana_priv.av(n->'price') || ' ₴, ' || nana_priv.av(n->'dur') || ' хв'
                                  when tg_table_name = 'staff' then ', роль: ' || nana_priv.av(n->'role') else '' end];
    elsif tg_op = 'DELETE' then
      d := array['видалено' || case when tg_table_name in ('expenses', 'payments', 'salary_payouts') then ': ' || nana_priv.av(o->'amount') || ' ₴' else '' end];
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

notify pgrst, 'reload schema';
