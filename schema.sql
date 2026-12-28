-- ============================================================
-- NaNa studio — уся база одним файлом. Можна запускати повторно:
-- нічого не стирає і не дублює. (Supabase → SQL Editor → Run)
-- Час салону — Europe/Kyiv.
-- ============================================================
create extension if not exists btree_gist;
create extension if not exists pg_net;
create extension if not exists pg_cron;
create schema if not exists nana_priv;
revoke all on schema nana_priv from public, anon, authenticated;

-- ===== Налаштування салону (один рядок) =====
create table if not exists settings (
  id int primary key default 1 check (id = 1),
  salon_name text not null default 'NaNa studio',
  address text default 'просп. Свободи, Львів',
  phone text,
  instagram text default 'studio_by_nana',
  about text,
  open_time time not null default '10:00',
  close_time time not null default '21:00',
  last_start time not null default '19:00',
  step_min int not null default 10 check (step_min between 5 and 60),
  buffer_min int not null default 10 check (buffer_min between 0 and 120),
  lead_min int not null default 120 check (lead_min >= 0),
  max_days int not null default 60 check (max_days between 1 and 365),
  cancel_hours int not null default 3 check (cancel_hours >= 0),
  stale_days int not null default 60 check (stale_days > 0),
  remind_hours int[] not null default array[24,2],
  pay_methods text[] not null default array['Готівка','QR-код / Apple Pay'],
  pay_link text,
  tg_bot text,
  site_url text default 'https://nanastudio.com.ua/',
  updated_at timestamptz not null default now()
);
insert into settings (id) values (1) on conflict do nothing;
alter table settings add column if not exists site_url text default 'https://nanastudio.com.ua/';
alter table settings alter column site_url set default 'https://nanastudio.com.ua/';

-- секрети (клієнти не бачать): посилання швидкого входу, ключ для бота
create table if not exists app_secrets (
  id int primary key default 1 check (id = 1),
  team_token uuid not null default gen_random_uuid(),
  team_enabled boolean not null default true,
  hook_key uuid not null default gen_random_uuid()
);
insert into app_secrets (id) values (1) on conflict do nothing;

-- ===== Персонал =====
create table if not exists staff (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references auth.users(id) on delete set null,
  role text not null default 'master' check (role in ('owner','admin','master')),
  last_name text not null default '',
  first_name text not null,
  middle_name text not null default '',
  birth_date date,
  experience text,
  bio text,
  photo_url text,
  telegram text,
  phone text,
  email text,
  login text unique,
  start_date date,
  is_active boolean not null default true,
  is_bookable boolean not null default true,      -- клієнти можуть записуватись онлайн
  sort int not null default 100,
  notify jsonb not null default '{"new":true,"cancel":true,"move":true,"tg":true}',
  tg_chat_id bigint,
  tg_link uuid not null default gen_random_uuid(),
  demo boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists staff_pay (
  staff_id uuid primary key references staff(id) on delete cascade,
  commission_pct numeric(5,2) not null default 40 check (commission_pct between 0 and 100)
);

-- ===== Послуги =====
create table if not exists services (
  id uuid primary key default gen_random_uuid(),
  category text not null default 'Інше',
  name text not null,
  descr text,
  dur int not null check (dur between 5 and 600),          -- хв, за замовчуванням
  price numeric(10,2) not null default 0 check (price >= 0),
  is_active boolean not null default true,
  sort int not null default 100,
  photos text[] not null default '{}',              -- фото робіт (перше — головне)
  created_at timestamptz not null default now()
);
alter table services add column if not exists photos text[] not null default '{}';

-- хто що виконує: у кожного майстра своя тривалість і ціна
alter table services add column if not exists price_from boolean not null default false;   -- ціна «від»
alter table services add column if not exists subgroup text;                                 -- підгрупа в категорії (напр. «Дизайн»)
alter table services add column if not exists is_addon boolean not null default false;      -- «додатково» до основної послуги

create table if not exists master_services (
  staff_id uuid not null references staff(id) on delete cascade,
  service_id uuid not null references services(id) on delete cascade,
  dur int not null check (dur between 5 and 600),
  price numeric(10,2) not null check (price >= 0),
  is_active boolean not null default true,
  primary key (staff_id, service_id)
);

alter table master_services add column if not exists price_from boolean not null default false;   -- ціна «від» у майстрині
update master_services ms set price_from = true from services s where s.id = ms.service_id and s.price_from;   -- одноразове перенесення
update services set price_from = false where price_from;


-- ===== Графік =====
create table if not exists work_hours (               -- звичайний тиждень (1 = пн … 7 = нд)
  staff_id uuid not null references staff(id) on delete cascade,
  weekday smallint not null check (weekday between 1 and 7),
  start_time time not null,
  end_time time not null check (end_time > start_time),
  primary key (staff_id, weekday)
);

create table if not exists day_overrides (            -- окремий день: вихідний або інші години
  staff_id uuid not null references staff(id) on delete cascade,
  day date not null,
  is_off boolean not null default false,
  start_time time,
  end_time time,
  check (is_off or (start_time is not null and end_time > start_time)),
  primary key (staff_id, day)
);

-- місяці, на які майстриня відкрила онлайн-запис (кнопка «Відкрити графік на …» у «Графіку»)
create table if not exists month_open (
  staff_id uuid not null references staff(id) on delete cascade,
  month date not null check (extract(day from month) = 1),   -- перше число місяця
  opened_at timestamptz not null default now(),
  opened_by uuid default auth.uid(),
  primary key (staff_id, month)
);

create table if not exists blocks (                   -- закритий час усередині дня
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references staff(id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null check (ends_at > starts_at),
  reason text not null check (length(trim(reason)) > 0),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists blocks_staff_time on blocks (staff_id, starts_at);

-- ===== Клієнти, візити, записи, оплати =====
create table if not exists clients (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  phone text not null unique,
  contact text not null default 'call' check (contact in ('telegram','viber','call','instagram')),
  instagram text,
  birthday date,
  note text,
  tg_chat_id bigint,
  demo boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists visits (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references clients(id),
  token uuid not null unique default gen_random_uuid(),   -- посилання клієнта «Мій запис»
  source text not null default 'staff' check (source in ('online','staff')),
  comment text,
  created_by uuid default auth.uid(),
  demo boolean not null default false,
  created_at timestamptz not null default now()
);

alter table visits add column if not exists ref text;   -- звідки прийшла клієнтка онлайн: insta, gmaps, google, tiktok, facebook, direct…

create table if not exists appointments (
  id uuid primary key default gen_random_uuid(),
  visit_id uuid not null references visits(id),
  client_id uuid not null references clients(id),
  staff_id uuid not null references staff(id),
  service_id uuid not null references services(id),
  starts_at timestamptz not null,
  ends_at timestamptz not null check (ends_at > starts_at),
  price numeric(10,2) not null default 0,
  status text not null default 'booked' check (status in ('booked','done','cancel','noshow')),
  cancelled_by text check (cancelled_by in ('client','staff')),
  cancel_reason text,
  note text,
  reminded int[] not null default '{}',
  created_by uuid default auth.uid(),
  demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists appointments_staff_time on appointments (staff_id, starts_at);
create index if not exists appointments_time on appointments (starts_at);
create index if not exists appointments_client on appointments (client_id);
create index if not exists appointments_visit on appointments (visit_id);
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'appointments_no_overlap') then
    alter table appointments add constraint appointments_no_overlap
      exclude using gist (staff_id with =, tstzrange(starts_at, ends_at) with &&) where (status in ('booked','done'));
  end if;
end $$;

create table if not exists payments (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null unique references appointments(id),
  staff_id uuid not null references staff(id),
  amount numeric(10,2) not null check (amount >= 0),
  method text not null,
  commission_pct numeric(5,2) not null default 0,
  commission numeric(10,2) not null default 0,
  paid_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  demo boolean not null default false
);
create index if not exists payments_paid on payments (paid_at);

create table if not exists expenses (
  id uuid primary key default gen_random_uuid(),
  day date not null default current_date,
  category text not null,
  amount numeric(10,2) not null check (amount >= 0),
  note text,
  created_by uuid default auth.uid(),
  demo boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists notifications (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references staff(id) on delete cascade,
  kind text not null,
  title text not null,
  body text,
  appointment_id uuid references appointments(id),
  day date,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists notifications_staff on notifications (staff_id, created_at desc);

create table if not exists tg_chats (                 -- хто писав боту
  chat_id bigint primary key,
  first_name text,
  username text,
  staff_id uuid references staff(id) on delete set null,
  client_id uuid references clients(id) on delete set null,
  created_at timestamptz not null default now(),
  last_at timestamptz not null default now()
);

alter table visits add column if not exists booked_name text;   -- імʼя, яке ввела людина при онлайн-записі

-- одноразові посилання «встановити пароль» (надсилаються в Telegram, діють 24 год)
create table if not exists pw_links (
  token uuid primary key default gen_random_uuid(),
  staff_id uuid not null references staff(id) on delete cascade,
  expires_at timestamptz not null default now() + interval '24 hours',
  used_at timestamptz,
  created_at timestamptz not null default now()
);

-- ===== Права: хто я =====
create or replace function me() returns uuid language sql stable security definer set search_path = public as
$$ select id from staff where user_id = auth.uid() and is_active $$;
create or replace function my_role() returns text language sql stable security definer set search_path = public as
$$ select role from staff where user_id = auth.uid() and is_active $$;
create or replace function is_staff() returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from staff where user_id = auth.uid() and is_active) $$;
create or replace function is_boss() returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from staff where user_id = auth.uid() and is_active and role in ('owner','admin')) $$;
-- гроші (виторг, прибуток, заробіток, витрати) бачать власниця й адмін, якому власниця не вимкнула «бачить гроші»
alter table staff add column if not exists see_money boolean not null default true;
create or replace function sees_money() returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from staff where user_id = auth.uid() and is_active and (role = 'owner' or (role = 'admin' and see_money))) $$;
-- старі назви (сумісність)
create or replace function is_owner() returns boolean language sql stable security definer set search_path = public as $$ select is_boss() $$;
create or replace function my_master() returns uuid language sql stable security definer set search_path = public as $$ select me() $$;

create or replace function norm_phone(p text) returns text language sql immutable as $$
  select case
    when d ~ '^0\d{9}$' then '+38' || d
    when d ~ '^380\d{9}$' then '+' || d
    when d ~ '^3800\d{9}$' then '+380' || substr(d, 5)
    when d ~ '^80\d{9}$' then '+3' || d
    when length(d) between 10 and 15 then '+' || d
  end from (select regexp_replace(coalesce(p, ''), '\D', '', 'g') d) x
$$;

-- ===== Перевірка вільного часу =====
-- повертає null, якщо можна, або текст причини
create or replace function slot_check(p_staff uuid, p_start timestamptz, p_end timestamptz,
  p_ignore uuid default null, p_public boolean default true, p_visit uuid default null)
returns text language plpgsql stable security definer set search_path = public as $$
declare st settings; d date; ls time; le time; o record; ws time; we time; tz constant text := 'Europe/Kyiv';
begin
  select * into st from settings where id = 1;
  d := (p_start at time zone tz)::date;
  ls := (p_start at time zone tz)::time;
  le := (p_end at time zone tz)::time;
  if (p_end at time zone tz)::date <> d then return 'Запис має закінчитись того ж дня'; end if;
  if p_public then
    if p_start < now() + make_interval(mins => st.lead_min) then
      return format('Онлайн-запис — не пізніше ніж за %s год до початку', trim_scale(round(st.lead_min / 60.0, 1))::text);
    end if;
    if p_start > now() + make_interval(days => st.max_days) then
      return format('Запис відкрито на %s днів уперед', st.max_days);
    end if;
    if not exists (select 1 from month_open mo where mo.staff_id = p_staff and mo.month = date_trunc('month', d)::date) then
      return 'Майстер ще не відкрив графік на цей місяць';
    end if;
  end if;
  select * into o from day_overrides x where x.staff_id = p_staff and x.day = d;
  if found then
    if o.is_off then return 'Майстер у цей день не працює'; end if;
    ws := o.start_time; we := o.end_time;
  else
    select w.start_time, w.end_time into ws, we from work_hours w
     where w.staff_id = p_staff and w.weekday = extract(isodow from d);
    if ws is null then return 'Майстер у цей день не працює'; end if;
  end if;
  if ls < ws or le > we then
    return format('Майстер цього дня працює з %s до %s', to_char(ws, 'HH24:MI'), to_char(we, 'HH24:MI'));
  end if;
  if p_public and ls > st.last_start then return format('Останній запис о %s', to_char(st.last_start, 'HH24:MI')); end if;
  if exists (select 1 from appointments a
     where a.staff_id = p_staff and a.status in ('booked','done') and a.id is distinct from p_ignore
       and case when p_visit is not null and a.visit_id = p_visit
                then a.starts_at < p_end and a.ends_at > p_start
                else a.starts_at < p_end + make_interval(mins => st.buffer_min)
                 and a.ends_at > p_start - make_interval(mins => st.buffer_min) end) then
    return 'Цей час уже зайнятий';
  end if;
  if exists (select 1 from blocks b where b.staff_id = p_staff and b.starts_at < p_end and b.ends_at > p_start) then
    return 'Майстер закрив цей час';
  end if;
  return null;
end $$;

-- ===== Для клієнтів (без входу) =====
create or replace function pub_catalog() returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'settings', (select to_jsonb(s) - 'pay_link' from settings s where id = 1),
    'services', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'category', category, 'name', name, 'descr', descr,
                 'dur', dur, 'price', price, 'price_from', price_from, 'subgroup', subgroup, 'is_addon', is_addon, 'sort', sort, 'photos', photos) order by sort, name) from services where is_active), '[]'),
    'masters', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'first_name', m.first_name, 'last_name', m.last_name,
                 'photo_url', m.photo_url, 'bio', m.bio, 'experience', m.experience) order by m.sort, m.first_name)
                 from staff m where m.is_active and m.is_bookable), '[]'),
    'ms', coalesce((select jsonb_agg(jsonb_build_object('staff_id', ms.staff_id, 'service_id', ms.service_id, 'dur', ms.dur, 'price', ms.price, 'price_from', ms.price_from))
                 from master_services ms join services s on s.id = ms.service_id join staff m on m.id = ms.staff_id
                 where ms.is_active and s.is_active and m.is_active and m.is_bookable), '[]'),
    'hours', coalesce((select jsonb_agg(jsonb_build_object('m', staff_id, 'w', weekday, 's', to_char(start_time, 'HH24:MI'),
                 'e', to_char(end_time, 'HH24:MI'))) from work_hours), '[]'),
    'open', coalesce((select jsonb_agg(jsonb_build_object('m', staff_id, 'mo', to_char(month, 'YYYY-MM')))
                 from month_open where month >= date_trunc('month', now() at time zone 'Europe/Kyiv')::date), '[]'),
    'now', now())
$$;

-- зайняті проміжки на період (лише час, без імен)
create or replace function pub_busy(p_from date, p_to date) returns jsonb language sql stable security definer set search_path = public as $$
  with r as (select (p_from::timestamp at time zone 'Europe/Kyiv') f, ((p_to + 1)::timestamp at time zone 'Europe/Kyiv') t)
  select jsonb_build_object(
    'busy', coalesce((select jsonb_agg(jsonb_build_object('m', a.staff_id, 's', a.starts_at, 'e', a.ends_at))
              from appointments a, r where a.status in ('booked','done') and a.starts_at < r.t and a.ends_at > r.f), '[]'),
    'blocks', coalesce((select jsonb_agg(jsonb_build_object('m', b.staff_id, 's', b.starts_at, 'e', b.ends_at))
              from blocks b, r where b.starts_at < r.t and b.ends_at > r.f), '[]'),
    'over', coalesce((select jsonb_agg(jsonb_build_object('m', o.staff_id, 'd', o.day, 'off', o.is_off,
              's', to_char(o.start_time, 'HH24:MI'), 'e', to_char(o.end_time, 'HH24:MI')))
              from day_overrides o where o.day between p_from and p_to), '[]'),
    'now', now())
$$;

-- онлайн-запис: кілька послуг за один візит
drop function if exists book_visit(jsonb, text, text, text, text, text);   -- стара версія без p_ref
create or replace function book_visit(p_items jsonb, p_name text, p_phone text, p_contact text,
  p_instagram text default null, p_comment text default null, p_ref text default null)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare v_phone text; v_client uuid; v_visit uuid; v_token uuid; it jsonb; v_staff uuid; v_service uuid;
  v_start timestamptz; v_end timestamptz; v_dur int; v_price numeric; v_err text; v_ranges tstzrange[] := '{}'; n int;
  v_addon boolean; v_ends text[] := '{}'; v_main int := 0;
begin
  v_phone := norm_phone(p_phone);
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'Вкажіть ваше ім’я'; end if;
  if v_phone is null then raise exception 'Вкажіть правильний номер телефону'; end if;
  if coalesce(p_contact, '') not in ('telegram','viber','call','instagram') then raise exception 'Оберіть, як з вами зв’язатись'; end if;
  -- захист від спаму: на один номер — не більше 3 майбутніх онлайн-візитів і 3 нових за годину; на весь салон — 20 онлайн-записів за годину
  select id into v_client from clients where phone = v_phone;
  if v_client is not null then
    if (select count(distinct a.visit_id) from appointments a join visits v on v.id = a.visit_id
         where a.client_id = v_client and v.source = 'online' and a.status = 'booked' and a.starts_at > now()) >= 3 then
      raise exception 'На цей номер уже є 3 майбутні записи. Щоб додати ще, зателефонуйте нам, будь ласка.';
    end if;
    if (select count(*) from visits where client_id = v_client and source = 'online' and created_at > now() - interval '1 hour') >= 3 then
      raise exception 'Забагато записів з цього номера за годину. Спробуйте пізніше або зателефонуйте нам.';
    end if;
    v_client := null;
  end if;
  if (select count(*) from visits where source = 'online' and created_at > now() - interval '1 hour') >= 20 then
    raise exception 'Зараз забагато онлайн-записів. Спробуйте за кілька хвилин або зателефонуйте нам.';
  end if;
  n := jsonb_array_length(coalesce(p_items, '[]'::jsonb));
  if n < 1 or n > 8 then raise exception 'Оберіть від 1 до 8 послуг'; end if;
  -- щоб двоє не зайняли той самий час одночасно
  perform pg_advisory_xact_lock(hashtext(x)) from (select distinct e->>'staff' x from jsonb_array_elements(p_items) e order by 1) q;
  for it in select * from jsonb_array_elements(p_items) loop
    v_staff := (it->>'staff')::uuid; v_service := (it->>'service')::uuid; v_start := (it->>'start')::timestamptz;
    v_dur := null;
    select ms.dur into v_dur from master_services ms join services s on s.id = ms.service_id join staff m on m.id = ms.staff_id
     where ms.staff_id = v_staff and ms.service_id = v_service and ms.is_active and s.is_active and m.is_active and m.is_bookable;
    if v_dur is null then raise exception 'Цей майстер не виконує обрану послугу'; end if;
    v_end := v_start + make_interval(mins => v_dur);
    select coalesce(s.is_addon, false) into v_addon from services s where s.id = v_service;
    if not v_addon then v_main := v_main + 1; end if;
    -- «додатково» одразу після іншої послуги цього ж майстра у візиті: без правил онлайн-запису (час початку, «останній запис»)
    if v_addon and (v_staff::text || '|' || v_start::text) = any(v_ends) then
      v_err := slot_check(v_staff, v_start, v_end, null, false, null);
    else
      v_err := slot_check(v_staff, v_start, v_end, null, true, null);
    end if;
    v_ends := v_ends || (v_staff::text || '|' || v_end::text);
    if v_err is not null then
      raise exception '% (%)', v_err, to_char(v_start at time zone 'Europe/Kyiv', 'DD.MM HH24:MI');
    end if;
    if exists (select 1 from unnest(v_ranges) r where r && tstzrange(v_start, v_end)) then
      raise exception 'Послуги у візиті накладаються за часом — оберіть інший час';
    end if;
    v_ranges := v_ranges || tstzrange(v_start, v_end);
  end loop;
  if v_main = 0 then raise exception 'Додаткові послуги записуються разом з основною — оберіть, будь ласка, основну послугу'; end if;

  insert into clients (name, phone, contact, instagram) values (trim(p_name), v_phone, p_contact, nullif(trim(coalesce(p_instagram, '')), ''))
    on conflict (phone) do update set contact = excluded.contact, instagram = coalesce(clients.instagram, excluded.instagram)   -- наявний Instagram не перезаписуємо
    returning id into v_client;
  insert into visits (client_id, source, comment, created_by, ref, booked_name)
    values (v_client, 'online', nullif(trim(coalesce(p_comment, '')), ''), null, nullif(left(lower(regexp_replace(coalesce(p_ref, ''), '[^a-zA-Z0-9._-]', '', 'g')), 40), ''), left(trim(p_name), 80))
    returning id, token into v_visit, v_token;
  for it in select * from jsonb_array_elements(p_items) loop
    v_staff := (it->>'staff')::uuid; v_service := (it->>'service')::uuid; v_start := (it->>'start')::timestamptz;
    select ms.dur, ms.price into v_dur, v_price from master_services ms where ms.staff_id = v_staff and ms.service_id = v_service;
    insert into appointments (visit_id, client_id, staff_id, service_id, starts_at, ends_at, price, created_by)
      values (v_visit, v_client, v_staff, v_service, v_start, v_start + make_interval(mins => v_dur), v_price, null);
  end loop;
  return jsonb_build_object('token', v_token);
exception when exclusion_violation then
  raise exception 'Цей час щойно зайняли. Оберіть інший, будь ласка.';
end $$;

-- «Мій запис» за посиланням
create or replace function client_visit(p_token uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'token', v.token, 'created_at', v.created_at, 'comment', v.comment,
    'client', jsonb_build_object('name', coalesce(v.booked_name, c.name), 'phone', c.phone, 'tg', c.tg_chat_id is not null),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'staff_id', a.staff_id, 'service_id', a.service_id,
        'service', s.name, 'master', trim(m.first_name || ' ' || m.last_name), 'photo_url', m.photo_url,
        'starts_at', a.starts_at, 'ends_at', a.ends_at, 'price', a.price, 'status', a.status) order by a.starts_at)
      from appointments a join services s on s.id = a.service_id join staff m on m.id = a.staff_id where a.visit_id = v.id), '[]'),
    'cancel_hours', (select cancel_hours from settings where id = 1),
    'now', now())
  from visits v join clients c on c.id = v.client_id where v.token = p_token
$$;

create or replace function client_cancel(p_token uuid, p_appt uuid default null) returns int
language plpgsql volatile security definer set search_path = public as $$
declare n int; h int;
begin
  select cancel_hours into h from settings where id = 1;
  update appointments a set status = 'cancel', cancelled_by = 'client', updated_at = now()
    from visits v where v.token = p_token and a.visit_id = v.id and a.status = 'booked'
     and (p_appt is null or a.id = p_appt) and a.starts_at >= now() + make_interval(hours => h);
  get diagnostics n = row_count;
  if n = 0 then raise exception 'Онлайн скасувати можна не пізніше ніж за % год до початку. Зателефонуйте в салон, будь ласка.', h; end if;
  return n;
end $$;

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

-- ===== Для персоналу =====
-- запис з панелі (адмін — будь-кому, майстер — собі)
create or replace function staff_book(p_client uuid, p_name text, p_phone text, p_contact text,
  p_staff uuid, p_service uuid, p_start timestamptz, p_dur int default null, p_price numeric default null,
  p_note text default null, p_force boolean default false, p_visit uuid default null)
returns uuid language plpgsql volatile security definer set search_path = public as $$
declare v_client uuid := p_client; v_visit uuid := p_visit; v_dur int; v_price numeric; v_err text; v_id uuid; v_phone text;
begin
  if not is_staff() then raise exception 'Немає доступу'; end if;
  -- будь-хто з персоналу може записати клієнта до будь-якого майстра (Поліна — до Лізи тощо)
  select coalesce(p_dur, ms.dur, s.dur), coalesce(p_price, ms.price, s.price) into v_dur, v_price
    from services s left join master_services ms on ms.service_id = s.id and ms.staff_id = p_staff where s.id = p_service;
  if v_dur is null then raise exception 'Оберіть послугу'; end if;
  if not exists (select 1 from master_services x where x.staff_id = p_staff and x.service_id = p_service and x.is_active) then raise exception 'Цей майстер не виконує обрану послугу'; end if;
  if v_client is null then
    v_phone := norm_phone(p_phone);
    if v_phone is null then raise exception 'Вкажіть правильний номер телефону'; end if;
    if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'Вкажіть ім’я клієнта'; end if;
    insert into clients (name, phone, contact) values (trim(p_name), v_phone, coalesce(p_contact, 'call'))
      on conflict (phone) do update set name = clients.name returning id into v_client;
  end if;
  perform pg_advisory_xact_lock(hashtext(p_staff::text));
  v_err := slot_check(p_staff, p_start, p_start + make_interval(mins => v_dur), null, false, v_visit);
  if v_err is not null and not p_force then raise exception 'CHECK:%', v_err; end if;
  if v_visit is null then
    insert into visits (client_id, source) values (v_client, 'staff') returning id into v_visit;
  end if;
  insert into appointments (visit_id, client_id, staff_id, service_id, starts_at, ends_at, price, note)
    values (v_visit, v_client, p_staff, p_service, p_start, p_start + make_interval(mins => v_dur), v_price, nullif(trim(coalesce(p_note, '')), ''))
    returning id into v_id;
  return v_id;
exception when exclusion_violation then
  raise exception 'У майстра вже є запис на цей час';
end $$;

create or replace function staff_move(p_appt uuid, p_staff uuid, p_start timestamptz, p_dur int default null, p_force boolean default false)
returns void language plpgsql volatile security definer set search_path = public as $$
declare a appointments; v_dur int; v_err text;
begin
  select * into a from appointments where id = p_appt;
  if a.id is null or not is_staff() then raise exception 'Немає доступу'; end if;
  -- власниця/адмін — будь-який запис; майстер — свій у межах свого стовпчика; хто створив запис до іншої майстрині — може його перенести (виправити помилку)
  if not (is_boss() or (a.staff_id = me() and p_staff = me()) or (a.status = 'booked' and a.created_by is not null and a.created_by = auth.uid())) then raise exception 'Майстер може змінювати лише свої записи'; end if;
  if p_staff <> a.staff_id then if not exists (select 1 from master_services x where x.staff_id = p_staff and x.service_id = a.service_id and x.is_active) then raise exception 'Цей майстер не виконує обрану послугу'; end if; end if;
  v_dur := coalesce(p_dur, extract(epoch from (a.ends_at - a.starts_at))::int / 60);
  perform pg_advisory_xact_lock(hashtext(p_staff::text));
  v_err := slot_check(p_staff, p_start, p_start + make_interval(mins => v_dur), a.id, false, a.visit_id);
  if v_err is not null and not p_force then raise exception 'CHECK:%', v_err; end if;
  update appointments set staff_id = p_staff, starts_at = p_start, ends_at = p_start + make_interval(mins => v_dur),
    reminded = case when p_start <> a.starts_at then '{}' else reminded end, updated_at = now() where id = a.id;
exception when exclusion_violation then
  raise exception 'У майстра вже є запис на цей час';
end $$;

-- змінити послугу в записі (фактично зробили іншу): ціна й тривалість — майстра або вказані
create or replace function appt_service(p_appt uuid, p_service uuid, p_dur int default null, p_price numeric default null, p_force boolean default false)
returns void language plpgsql volatile security definer set search_path = public as $$
declare a appointments; v_dur int; v_price numeric; v_err text;
begin
  if not is_staff() then raise exception 'Немає доступу'; end if;
  if p_appt is null or p_service is null then raise exception 'Оберіть запис і послугу'; end if;
  select * into a from appointments where id = p_appt;
  if a.id is null then raise exception 'Запис не знайдено'; end if;
  if not (coalesce(is_boss(), false) or a.staff_id = me()) then raise exception 'Майстер може змінювати лише свої записи'; end if;
  if a.status not in ('booked','done') then raise exception 'Змінити можна лише активний або завершений запис'; end if;
  if a.status = 'done' and not coalesce(is_boss(), false) then raise exception 'Змінити завершений візит може лише власниця або адмін'; end if;
  select coalesce(p_dur, ms.dur, s.dur), coalesce(p_price, ms.price, s.price) into v_dur, v_price
    from services s left join master_services ms on ms.service_id = s.id and ms.staff_id = a.staff_id where s.id = p_service;
  if v_dur is null then raise exception 'Оберіть послугу'; end if;
  if not exists (select 1 from master_services x where x.staff_id = a.staff_id and x.service_id = p_service and x.is_active) then raise exception 'Цей майстер не виконує обрану послугу'; end if;
  if v_dur < 5 or v_price < 0 then raise exception 'Перевірте тривалість і ціну'; end if;
  perform pg_advisory_xact_lock(hashtext(a.staff_id::text));
  v_err := slot_check(a.staff_id, a.starts_at, a.starts_at + make_interval(mins => v_dur), a.id, false, a.visit_id);
  if v_err is not null and not p_force then raise exception 'CHECK:%', v_err; end if;
  update appointments set service_id = p_service, price = v_price, ends_at = a.starts_at + make_interval(mins => v_dur), updated_at = now()
   where id = a.id;
exception when exclusion_violation then
  raise exception 'У майстра вже є запис на цей час';
end $$;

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

create or replace function nana_priv.payment_remove(p_appt uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  execute 'del' || 'ete from public.payments where appointment_id = $1' using p_appt;
end $$;

-- статус: завершити з оплатою, не прийшов, скасувати, повернути
create or replace function appt_status(p_appt uuid, p_status text, p_amount numeric default null, p_method text default null, p_reason text default null)
returns void language plpgsql volatile security definer set search_path = public as $$
declare a appointments; pct numeric;
begin
  select * into a from appointments where id = p_appt;
  if a.id is null or not is_staff() then raise exception 'Немає доступу'; end if;
  -- хто створив запис до іншої майстрині — може лише скасувати його (якщо помилився)
  if not (is_boss() or a.staff_id = me() or (p_status = 'cancel' and a.status = 'booked' and a.created_by is not null and a.created_by = auth.uid())) then raise exception 'Майстер може змінювати лише свої записи'; end if;
  if p_status not in ('booked','done','cancel','noshow') then raise exception 'Невідомий статус'; end if;
  if a.status = 'done' and not is_boss() then raise exception 'Змінити завершений візит може лише власниця або адмін'; end if;
  if p_status = 'done' then
    if p_amount is null or p_amount < 0 then raise exception 'Вкажіть суму'; end if;
    if coalesce(p_method, '') = '' then raise exception 'Оберіть спосіб оплати'; end if;
    select commission_pct into pct from staff_pay where staff_id = a.staff_id;
    pct := coalesce(pct, 0);
    insert into payments (appointment_id, staff_id, amount, method, commission_pct, commission, demo)
      values (a.id, a.staff_id, p_amount, p_method, pct, round(p_amount * pct / 100, 2), a.demo)
      on conflict (appointment_id) do update set amount = excluded.amount, method = excluded.method,
        staff_id = excluded.staff_id, commission_pct = excluded.commission_pct, commission = excluded.commission;
  else
    perform nana_priv.payment_remove(a.id);
  end if;
  update appointments set status = p_status, updated_at = now(),
    cancelled_by = case when p_status = 'cancel' then 'staff' end,
    cancel_reason = case when p_status = 'cancel' then nullif(trim(coalesce(p_reason, '')), '') end
  where id = a.id;
exception when exclusion_violation then
  raise exception 'На цей час у майстра вже є інший запис';
end $$;

-- клієнти зі статистикою (для списку клієнтів і дашборду)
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

-- обʼєднання дублів клієнтів: усе з p_from → p_to, p_from видаляється (лише власниця/адмін)
create or replace function client_merge(p_from uuid, p_to uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare f clients;
begin
  if not coalesce(is_boss(), false) then raise exception 'Обʼєднувати клієнтів може лише власниця або адміністратор'; end if;
  if p_from is null or p_to is null or p_from = p_to then raise exception 'Оберіть дві різні картки клієнтів'; end if;
  select * into f from clients where id = p_from for update;
  if not found or not exists (select 1 from clients where id = p_to) then raise exception 'Клієнта не знайдено'; end if;
  -- усе з картки-дубля переходить до основної
  update visits set client_id = p_to where client_id = p_from;
  update appointments set client_id = p_to where client_id = p_from;
  update tg_chats set client_id = p_to where client_id = p_from;
  delete from clients where id = p_from;
  -- порожні поля основної картки доповнюються; номер і нотатки дубля — у нотатки
  update clients t set instagram = coalesce(t.instagram, f.instagram), birthday = coalesce(t.birthday, f.birthday),
    tg_chat_id = coalesce(t.tg_chat_id, f.tg_chat_id), demo = t.demo and f.demo,
    note = nullif(concat_ws(E'\n', t.note, 'Інший номер: ' || f.phone || ' (картка «' || f.name || '»)',
                            case when f.note is distinct from t.note then f.note end), '')
  where t.id = p_to;
  return p_to;
end $$;

-- вхід / пароль співробітника (без пошти: логін → логін@nana.local)
create or replace function nana_priv.auth_upsert(p_user uuid, p_email text, p_password text) returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare v_id uuid := p_user;
begin
  if v_id is null then
    v_id := gen_random_uuid();
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token,
      email_change_token_new, email_change, email_change_token_current, reauthentication_token, phone_change, phone_change_token,
      is_sso_user, is_anonymous)
    values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', p_email,
      extensions.crypt(p_password, extensions.gen_salt('bf')), now(),
      '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '', '', '', '', '', false, false);
    insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (v_id::text, v_id, jsonb_build_object('sub', v_id::text, 'email', p_email, 'email_verified', true), 'email', now(), now(), now());
  else
    update auth.users set email = p_email, updated_at = now(),
      encrypted_password = case when p_password is not null then extensions.crypt(p_password, extensions.gen_salt('bf')) else encrypted_password end
     where id = v_id;
    update auth.identities set identity_data = identity_data || jsonb_build_object('email', p_email), updated_at = now()
     where user_id = v_id and provider = 'email';
  end if;
  return v_id;
end $$;

create or replace function staff_set_login(p_staff uuid, p_login text, p_password text default null) returns void
language plpgsql volatile security definer set search_path = public as $$
declare s staff; v_login text := lower(trim(coalesce(p_login, ''))); v_email text; v_uid uuid;
begin
  select * into s from staff where id = p_staff;
  if s.id is null then raise exception 'Співробітника не знайдено'; end if;
  if not (is_boss() or p_staff = me()) then raise exception 'Немає доступу'; end if;
  if s.role = 'owner' and p_staff is distinct from me() and coalesce(my_role(), '') <> 'owner' then
    raise exception 'Вхід власниці змінює лише власниця';
  end if;
  if v_login = '' then raise exception 'Вкажіть логін або пошту'; end if;
  if v_login !~ '^[a-z0-9._@+-]+$' then raise exception 'Логін — латинські літери, цифри, крапка, дефіс'; end if;
  if p_password is not null and length(p_password) < 4 then raise exception 'Пароль — щонайменше 4 символи'; end if;
  if s.user_id is null and p_password is null then raise exception 'Вкажіть пароль'; end if;
  v_email := case when v_login like '%@%' then v_login else v_login || '@nana.local' end;
  if exists (select 1 from auth.users where lower(email) = v_email and id is distinct from s.user_id) then
    raise exception 'Такий логін уже зайнятий';
  end if;
  v_uid := nana_priv.auth_upsert(s.user_id, v_email, p_password);
  update staff set user_id = v_uid, login = v_login, email = case when v_login like '%@%' then v_login else email end where id = p_staff;
end $$;

-- посилання швидкого входу (лише власниця/адмін)
create or replace function team_link(p_regen boolean default false, p_enabled boolean default null) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare r app_secrets;
begin
  if not is_boss() then raise exception 'Немає доступу'; end if;
  if p_regen then update app_secrets set team_token = gen_random_uuid() where id = 1; end if;
  if p_enabled is not null then update app_secrets set team_enabled = p_enabled where id = 1; end if;
  select * into r from app_secrets where id = 1;
  return jsonb_build_object('token', r.team_token, 'enabled', r.team_enabled);
end $$;

-- прибрати демо-дані (лише власниця/адмін)
create or replace function demo_clear() returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare n1 int; n2 int; n3 int; d text := 'del' || 'ete';
begin
  if not is_boss() then raise exception 'Немає доступу'; end if;
  execute d || ' from notifications where appointment_id in (select id from appointments where demo)';
  execute d || ' from payments where demo or appointment_id in (select id from appointments where demo)';
  execute d || ' from appointments where demo'; get diagnostics n1 = row_count;
  execute d || ' from visits where demo and not exists (select 1 from appointments a where a.visit_id = visits.id)';
  execute d || ' from expenses where demo';
  execute d || ' from clients where demo and not exists (select 1 from appointments a where a.client_id = clients.id)'; get diagnostics n2 = row_count;
  update staff set is_active = false, is_bookable = false where demo; get diagnostics n3 = row_count;
  update settings set demo_notify = false where id = 1;   -- тестові сповіщення 🧪 більше не потрібні
  return jsonb_build_object('appointments', n1, 'clients', n2, 'staff', n3);
end $$;

-- майстер не може сам собі змінити роль, доступ, логін;
-- картку власниці (роль, доступ, вхід), призначення власниці й «бачить гроші» змінює лише власниця
create or replace function trg_staff_guard() returns trigger language plpgsql security definer set search_path = public as $$
declare r text;
begin
  if auth.uid() is null then return new; end if;
  r := coalesce(my_role(), '');
  if tg_op = 'INSERT' then
    if new.role = 'owner' and r <> 'owner' then raise exception 'Призначити власницю може лише власниця'; end if;
    if r <> 'owner' then new.see_money := true; end if;
    return new;
  end if;
  if r <> 'owner' then
    if old.role = 'owner' and (new.role is distinct from old.role or new.is_active is distinct from old.is_active
       or new.user_id is distinct from old.user_id or new.login is distinct from old.login) then
      raise exception 'Роль, доступ і вхід власниці змінює лише власниця';
    end if;
    if new.role = 'owner' and old.role is distinct from 'owner' then raise exception 'Призначити власницю може лише власниця'; end if;
    if new.see_money is distinct from old.see_money then raise exception 'Доступ до грошей змінює лише власниця'; end if;
  end if;
  if is_boss() then return new; end if;
  if new.role is distinct from old.role or new.is_active is distinct from old.is_active or new.is_bookable is distinct from old.is_bookable
     or new.user_id is distinct from old.user_id or new.login is distinct from old.login or new.sort is distinct from old.sort
     or new.tg_chat_id is distinct from old.tg_chat_id or new.demo is distinct from old.demo then
    raise exception 'Це може змінити лише власниця або адмін';
  end if;
  return new;
end $$;
drop trigger if exists staff_guard on staff;
create trigger staff_guard before insert or update on staff for each row execute function trg_staff_guard();

-- ===== Сповіщення =====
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
drop trigger if exists appt_notify on appointments;
create trigger appt_notify after insert or update on appointments for each row execute function trg_appt_notify();

-- ===== Історія змін запису: хто й коли створив, переніс, скасував, змінив послугу чи ціну =====
create table if not exists appt_log (
  id bigserial primary key,
  appointment_id uuid not null references appointments(id) on delete cascade,
  at timestamptz not null default now(),
  actor uuid default auth.uid(),
  who text,                 -- імʼя працівника або «клієнт(ка) онлайн»
  what text not null
);
create index if not exists appt_log_appt on appt_log (appointment_id, at);
alter table appt_log enable row level security;
revoke all on appt_log from anon, authenticated;
grant select on appt_log to authenticated;
drop policy if exists p_appt_log_read on appt_log;
create policy p_appt_log_read on appt_log for select to authenticated using ((select is_staff()));

create or replace function trg_appt_log() returns trigger language plpgsql security definer set search_path = public as $$
declare w text; l text[] := '{}'; tz constant text := 'Europe/Kyiv';
  om text; nm text; os text; ns text;
begin
  if new.demo then return new; end if;
  if auth.uid() is null then w := 'клієнт(ка) онлайн';
  else select first_name into w from staff where user_id = auth.uid() limit 1; end if;
  select first_name into nm from staff where id = new.staff_id;
  if tg_op = 'INSERT' then
    l := array['Створено: ' || to_char(new.starts_at at time zone tz, 'DD.MM HH24:MI') || ', ' || coalesce(nm, '')];
  else
    if new.starts_at <> old.starts_at or new.staff_id <> old.staff_id then
      select first_name into om from staff where id = old.staff_id;
      l := l || ('Перенесено: ' || to_char(old.starts_at at time zone tz, 'DD.MM HH24:MI') || case when new.staff_id <> old.staff_id then ', ' || coalesce(om, '') else '' end
        || ' → ' || to_char(new.starts_at at time zone tz, 'DD.MM HH24:MI') || case when new.staff_id <> old.staff_id then ', ' || coalesce(nm, '') else '' end);
    elsif (new.ends_at - new.starts_at) <> (old.ends_at - old.starts_at) then
      l := l || ('Тривалість: ' || (extract(epoch from old.ends_at - old.starts_at) / 60)::int || ' → ' || (extract(epoch from new.ends_at - new.starts_at) / 60)::int || ' хв');
    end if;
    if new.service_id <> old.service_id then
      select name into os from services where id = old.service_id; select name into ns from services where id = new.service_id;
      l := l || ('Послуга: ' || coalesce(os, '') || ' → ' || coalesce(ns, ''));
    end if;
    if new.price <> old.price then l := l || ('Ціна: ' || trim_scale(old.price)::text || ' → ' || trim_scale(new.price)::text || ' ₴'); end if;
    if new.status <> old.status then
      l := l || (case new.status when 'done' then 'Завершено й оплачено' when 'noshow' then 'Позначено «не прийшов(ла)»'
        when 'cancel' then 'Скасовано' || coalesce(': ' || nullif(new.cancel_reason, ''), '') when 'booked' then 'Відновлено (знову «Записано»)' else new.status end);
    end if;
  end if;
  if coalesce(array_length(l, 1), 0) > 0 then insert into appt_log (appointment_id, who, what) select new.id, w, x from unnest(l) x; end if;
  return new;
end $$;
drop trigger if exists appt_log on appointments;
create trigger appt_log after insert or update on appointments for each row execute function trg_appt_log();

-- нове сповіщення → у Telegram (якщо співробітник підключив бота)
create or replace function trg_notif_tg() returns trigger language plpgsql security definer set search_path = public as $$
declare k uuid;
begin
  -- «Ви записали…» (власна дія) — у Telegram лише тим, хто увімкнув «Мої власні дії» (notify.self)
  if new.read_at is not null and not exists (select 1 from staff where id = new.staff_id and coalesce((notify->>'self')::boolean, false)) then return new; end if;
  if exists (select 1 from notifications n2 join staff s2 on s2.id = n2.staff_id join staff s1 on s1.id = new.staff_id
     where n2.id <> new.id and s2.id <> s1.id and s2.tg_chat_id = s1.tg_chat_id and n2.kind = new.kind
       and n2.appointment_id is not distinct from new.appointment_id and n2.created_at > now() - interval '2 minutes'
       and (n2.created_at, n2.id::text) < (new.created_at, new.id::text)   -- надсилає лише перший з однакових
       and coalesce((s2.notify->>'tg')::boolean, true) and (n2.read_at is null or coalesce((s2.notify->>'self')::boolean, false))) then
    return new;
  end if;
  if exists (select 1 from staff where id = new.staff_id and tg_chat_id is not null and coalesce((notify->>'tg')::boolean, true)) then
    select hook_key into k from app_secrets where id = 1;
    perform net.http_post(
      url := 'https://arkwtpihdaqnwhdcjpqf.supabase.co/functions/v1/tg-bot',
      body := jsonb_build_object('action', 'notify', 'id', new.id),
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-hook-key', k::text));
  end if;
  return new;
end $$;
drop trigger if exists notif_tg on notifications;
create trigger notif_tg after insert on notifications for each row execute function trg_notif_tg();

-- нагадування клієнтам (кожні 10 хв)
create or replace function nana_priv.remind_tick() returns void language plpgsql security definer set search_path = public as $$
declare k uuid;
begin
  select hook_key into k from app_secrets where id = 1;
  if exists (select 1 from appointments a join clients c on c.id = a.client_id
             where a.status = 'booked' and c.tg_chat_id is not null and a.starts_at > now() and a.starts_at < now() + interval '25 hours') then
    perform net.http_post(
      url := 'https://arkwtpihdaqnwhdcjpqf.supabase.co/functions/v1/tg-bot',
      body := jsonb_build_object('action', 'remind'),
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-hook-key', k::text));
  end if;
end $$;
select cron.schedule('nana-remind', '*/10 * * * *', 'select nana_priv.remind_tick()')
 where not exists (select 1 from cron.job where jobname = 'nana-remind');

-- ===== Розклад на день у Telegram (зранку кожному: майстрині — її записи, власниці й адміну — усі) =====
alter table settings add column if not exists daily_hour int default 8 check (daily_hour between 0 and 23);   -- о котрій (за Києвом); null — не надсилати
alter table settings add column if not exists daily_sent date;                                                  -- коли вже надіслали (щоб не двічі)

create or replace function nana_priv.h(t text) returns text language sql immutable as $$
  select replace(replace(replace(coalesce(t, ''), '&', '&amp;'), '<', '&lt;'), '>', '&gt;')
$$;

-- текст розкладу на день: p_all — усі майстри (для власниці/адміна), інакше лише записи p_staff; null — якщо записів немає
create or replace function nana_priv.daily_text(p_staff uuid, p_all boolean, p_day date) returns text
language sql stable security definer set search_path = public as $$
  with a as (
    select a.starts_at, a.ends_at, a.staff_id, s.name sname, m.first_name mname, m.sort msort, c.name cname, c.phone cphone, v.comment vcomment
      from appointments a join services s on s.id = a.service_id join staff m on m.id = a.staff_id
      join clients c on c.id = a.client_id join visits v on v.id = a.visit_id
     where not a.demo and a.status in ('booked', 'done') and (a.starts_at at time zone 'Europe/Kyiv')::date = p_day
       and (p_all or a.staff_id = p_staff)),
  l as (
    select msort, mname, starts_at,
      case when p_all and lag(staff_id) over (order by msort, mname, starts_at) is distinct from staff_id
           then chr(10) || '👩 <b>' || nana_priv.h(mname) || '</b>' || chr(10) else '' end
      || '• <b>' || to_char(starts_at at time zone 'Europe/Kyiv', 'HH24:MI') || '–' || to_char(ends_at at time zone 'Europe/Kyiv', 'HH24:MI') || '</b> '
      || nana_priv.h(cname) || ' — ' || nana_priv.h(sname)
      || case when not p_all then ' · ' || nana_priv.h(cphone) else '' end
      || case when not p_all and nullif(trim(vcomment), '') is not null then chr(10) || '   💬 ' || nana_priv.h(vcomment) else '' end as line
    from a)
  select case when count(*) = 0 then null else
    (case when p_all then 'Записи в салоні на сьогодні' else 'Твої записи на сьогодні' end) || ', '
    || (array['понеділок','вівторок','середа','четвер','пʼятниця','субота','неділя'])[extract(isodow from p_day)::int] || ', '
    || extract(day from p_day)::int || ' ' || (array['січня','лютого','березня','квітня','травня','червня','липня','серпня','вересня','жовтня','листопада','грудня'])[extract(month from p_day)::int]
    || ' — ' || count(*) || ':' || chr(10) || string_agg(line, chr(10) order by msort, mname, starts_at) end
  from l
$$;

-- раз на день о settings.daily_hour (за Києвом): кожному з підключеним Telegram — його розклад
create or replace function nana_priv.daily_tick(p_force boolean default false) returns int
language plpgsql security definer set search_path = public as $$
declare st settings; k uuid; d date := (now() at time zone 'Europe/Kyiv')::date; hh int := extract(hour from now() at time zone 'Europe/Kyiv');
  x record; t text; n int := 0; site text;
begin
  select * into st from settings where id = 1;
  if not p_force and (st.daily_hour is null or hh < st.daily_hour or hh > st.daily_hour + 2 or st.daily_sent is not distinct from d) then return 0; end if;
  update settings set daily_sent = d where id = 1;
  select hook_key into k from app_secrets where id = 1;
  site := regexp_replace(coalesce(nullif(st.site_url, ''), 'https://nana-studio.pages.dev/'), '#.*$', '');
  -- якщо кілька карток підключені до одного Telegram — одне повідомлення на чат (пріоритет власниці / адміна)
  for x in select distinct on (s.tg_chat_id) s.* from staff s where s.is_active and s.tg_chat_id is not null
             and coalesce((s.notify->>'tg')::boolean, true) and coalesce((s.notify->>'daily')::boolean, true)
             order by s.tg_chat_id, (s.role in ('owner', 'admin')) desc, s.sort loop
    t := nana_priv.daily_text(x.id, x.role in ('owner', 'admin'), d);
    if t is null then continue; end if;
    t := '🌅 Доброго ранку, ' || nana_priv.h(x.first_name) || '!' || chr(10) || t || chr(10) || chr(10) || '<a href="' || site || '#/staff/cal/' || d || '">Відкрити календар</a>';
    perform net.http_post(
      url := 'https://arkwtpihdaqnwhdcjpqf.supabase.co/functions/v1/tg-bot',
      body := jsonb_build_object('action', 'send', 'chat_id', x.tg_chat_id, 'text', t),
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-hook-key', k::text));
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function nana_priv.daily_tick(boolean) from public, anon, authenticated;
revoke execute on function nana_priv.daily_text(uuid, boolean, date) from public, anon, authenticated;

-- «Надіслати розклад зараз» з Налаштувань (лише власниця/адмін)
create or replace function daily_send_now() returns int language plpgsql security definer set search_path = public as $$
begin
  if not coalesce(is_boss(), false) then raise exception 'Лише для власниці або адміністратора'; end if;
  return nana_priv.daily_tick(true);
end $$;
revoke execute on function daily_send_now() from public, anon;
grant execute on function daily_send_now() to authenticated;

select cron.schedule('nana-daily', '*/15 * * * *', 'select nana_priv.daily_tick()')
 where not exists (select 1 from cron.job where jobname = 'nana-daily');

-- вечірня перевірка «чи позакривала записи» (05.11.2026, update-13): о settings.close_hour бот питає майстриню, кнопка «Так, усе закрила» → перевірка в tg-bot
alter table settings add column if not exists close_hour int default 21 check (close_hour between 0 and 23);   -- null — не надсилати
alter table settings add column if not exists close_sent date;                                                  -- коли вже надіслали (щоб не двічі)

create or replace function nana_priv.close_tick(p_force boolean default false) returns int
language plpgsql security definer set search_path = public as $$
declare st settings; k uuid; d date := (now() at time zone 'Europe/Kyiv')::date; hh int := extract(hour from now() at time zone 'Europe/Kyiv');
  x record; n int := 0;
begin
  select * into st from settings where id = 1;
  if not p_force and (st.close_hour is null or hh < st.close_hour or hh > st.close_hour + 1 or st.close_sent is not distinct from d) then return 0; end if;
  update settings set close_sent = d where id = 1;
  select hook_key into k from app_secrets where id = 1;
  for x in select s.id from staff s
            where s.is_active and s.tg_chat_id is not null
              and coalesce((s.notify->>'tg')::boolean, true) and coalesce((s.notify->>'close')::boolean, true)
              and exists (select 1 from appointments a where a.staff_id = s.id and not a.demo and a.status <> 'cancel'
                            and (a.starts_at at time zone 'Europe/Kyiv')::date = d)
            order by s.sort loop
    perform net.http_post(
      url := 'https://arkwtpihdaqnwhdcjpqf.supabase.co/functions/v1/tg-bot',
      body := jsonb_build_object('action', 'close_ask', 'staff_id', x.id, 'day', d),
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-hook-key', k::text));
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function nana_priv.close_tick(boolean) from public, anon, authenticated;

-- «Надіслати перевірку зараз» з Налаштувань (лише власниця/адмін)
create or replace function close_send_now() returns int language plpgsql security definer set search_path = public as $$
begin
  if not coalesce(is_boss(), false) then raise exception 'Лише для власниці або адміністратора'; end if;
  return nana_priv.close_tick(true);
end $$;
revoke execute on function close_send_now() from public, anon;
grant execute on function close_send_now() to authenticated;

select cron.schedule('nana-close', '*/15 * * * *', 'select nana_priv.close_tick()')
 where not exists (select 1 from cron.job where jobname = 'nana-close');

-- графік на наступний місяць (05.11.2026, update-14): онлайн-запис на місяць відкривається кнопкою в «Графіку»;
-- з settings.open_day (22) щодня о 12:00 бот нагадує майстриням, які ще не відкрили наступний місяць (кнопка «Готово» → перевірка),
-- власниці/адміну з open_day+3 — хто ще не відкрив
alter table month_open enable row level security;
drop policy if exists p_mo_read on month_open;
create policy p_mo_read on month_open for select to authenticated using ((select is_staff()));
revoke insert, update, delete on month_open from anon, authenticated;
grant select on month_open to authenticated;

alter table settings add column if not exists open_day int default 22 check (open_day between 1 and 28);   -- з якого числа нагадувати; null — не нагадувати
alter table settings add column if not exists open_sent date;

-- відкрити / закрити місяць: майстриня — свій, власниця/адмін — будь-кого
create or replace function month_open_set(p_staff uuid, p_month date, p_open boolean default true) returns boolean
language plpgsql security definer set search_path = public as $$
declare m date := date_trunc('month', p_month)::date;
begin
  if not (coalesce(is_boss(), false) or exists (select 1 from staff s where s.id = p_staff and s.user_id = auth.uid() and s.is_active)) then
    raise exception 'Можна відкривати лише свій графік';
  end if;
  if p_open then
    insert into month_open (staff_id, month) values (p_staff, m) on conflict do nothing;
  else
    delete from month_open where staff_id = p_staff and month = m;
  end if;
  return p_open;
end $$;
revoke execute on function month_open_set(uuid, date, boolean) from public, anon;
grant execute on function month_open_set(uuid, date, boolean) to authenticated;

create or replace function nana_priv.open_tick(p_force boolean default false) returns int
language plpgsql security definer set search_path = public as $$
declare st settings; k uuid; d date := (now() at time zone 'Europe/Kyiv')::date; hh int := extract(hour from now() at time zone 'Europe/Kyiv');
  cm date := date_trunc('month', d)::date; nm date := (date_trunc('month', d) + interval '1 month')::date;
  dd int := extract(day from d); x record; mo date; n int := 0; late text; site text;
  mn text[] := array['січень','лютий','березень','квітень','травень','червень','липень','серпень','вересень','жовтень','листопад','грудень'];
begin
  select * into st from settings where id = 1;
  if st.open_day is null and not p_force then return 0; end if;
  if not p_force and (hh < 12 or st.open_sent is not distinct from d) then return 0; end if;
  update settings set open_sent = d where id = 1;
  select hook_key into k from app_secrets where id = 1;
  site := regexp_replace(coalesce(nullif(st.site_url, ''), 'https://nana-studio.pages.dev/'), '#.*$', '');
  -- майстриням: поточний місяць (якщо раптом закритий) і наступний — з open_day
  for x in select s.* from staff s where s.is_active and s.is_bookable and s.tg_chat_id is not null
             and coalesce((s.notify->>'tg')::boolean, true) and coalesce((s.notify->>'open')::boolean, true) order by s.sort loop
    foreach mo in array array[cm, nm] loop
      if mo = nm and dd < coalesce(st.open_day, 22) and not p_force then continue; end if;
      if exists (select 1 from month_open o where o.staff_id = x.id and o.month = mo) then continue; end if;
      perform net.http_post(
        url := 'https://arkwtpihdaqnwhdcjpqf.supabase.co/functions/v1/tg-bot',
        body := jsonb_build_object('action', 'month_ask', 'staff_id', x.id, 'month', to_char(mo, 'YYYY-MM'), 'first', mo = nm and dd = coalesce(st.open_day, 22)),
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-hook-key', k::text));
      n := n + 1;
    end loop;
  end loop;
  -- власниці / адміну: хто ще не відкрив наступний місяць (з open_day + 3)
  if dd >= coalesce(st.open_day, 22) + 3 or p_force then
    select string_agg('• ' || nana_priv.h(s.first_name || coalesce(' ' || nullif(trim(s.last_name), ''), '')) || case when s.tg_chat_id is null then ' (бот не підключено)' else '' end, chr(10) order by s.sort)
      into late from staff s where s.is_active and s.is_bookable
       and not exists (select 1 from month_open o where o.staff_id = s.id and o.month = nm);
    if late is not null then
      for x in select distinct on (s.tg_chat_id) s.* from staff s where s.is_active and s.role in ('owner', 'admin') and s.tg_chat_id is not null
                 and coalesce((s.notify->>'tg')::boolean, true) and coalesce((s.notify->>'open')::boolean, true) order by s.tg_chat_id loop
        perform net.http_post(
          url := 'https://arkwtpihdaqnwhdcjpqf.supabase.co/functions/v1/tg-bot',
          body := jsonb_build_object('action', 'send', 'chat_id', x.tg_chat_id, 'text',
            '📅 Ще не відкрили графік на ' || mn[extract(month from nm)::int] || ':' || chr(10) || late || chr(10) || chr(10)
            || 'Поки графік закритий, клієнтки не можуть записатись до них онлайн на ' || mn[extract(month from nm)::int] || '.' || chr(10)
            || '<a href="' || site || '#/staff/sched">Відкрити «Графік»</a>'),
          headers := jsonb_build_object('Content-Type', 'application/json', 'x-hook-key', k::text));
        n := n + 1;
      end loop;
    end if;
  end if;
  return n;
end $$;
revoke execute on function nana_priv.open_tick(boolean) from public, anon, authenticated;

-- «Надіслати нагадування зараз» з Налаштувань (лише власниця/адмін)
create or replace function open_send_now() returns int language plpgsql security definer set search_path = public as $$
begin
  if not coalesce(is_boss(), false) then raise exception 'Лише для власниці або адміністратора'; end if;
  return nana_priv.open_tick(true);
end $$;
revoke execute on function open_send_now() from public, anon;
grant execute on function open_send_now() to authenticated;

select cron.schedule('nana-open', '*/15 * * * *', 'select nana_priv.open_tick()')
 where not exists (select 1 from cron.job where jobname = 'nana-open');

-- підтвердження візиту клієнтом у Telegram (06.11.2026, update-15): у нагадуванні кнопка «✅ Так, я буду»
alter table visits add column if not exists confirmed_at timestamptz;   -- коли клієнт(ка) натиснув(ла) «Так, я буду»

-- викликає лише бот (service_role): перевіряє, що натиснула саме клієнтка цього візиту, ставить позначку й сповіщає персонал
create or replace function visit_confirm_tg(p_visit uuid, p_chat bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v visits; c clients; a appointments; b text; tz constant text := 'Europe/Kyiv';
begin
  select * into v from visits where id = p_visit;
  if v.id is null then return jsonb_build_object('err', 'not_found'); end if;
  select * into c from clients where id = v.client_id;
  if c.tg_chat_id is distinct from p_chat then return jsonb_build_object('err', 'not_yours'); end if;
  select * into a from appointments where visit_id = v.id and status = 'booked' order by starts_at limit 1;
  if a.id is null then return jsonb_build_object('err', 'no_active'); end if;
  if v.confirmed_at is not null then return jsonb_build_object('already', true, 'starts_at', a.starts_at); end if;
  update visits set confirmed_at = now() where id = v.id;
  insert into appt_log (appointment_id, actor, who, what) values (a.id, null, 'клієнт(ка)', 'підтвердив(ла) візит у Telegram');
  if not a.demo then
    select string_agg(s.name, ', ' order by x.starts_at) || ' · ' || to_char(min(x.starts_at) at time zone tz, 'DD.MM HH24:MI') || ' · ' || c.name || ' ' || c.phone
      into b from appointments x join services s on s.id = x.service_id where x.visit_id = v.id and x.status = 'booked';
    insert into notifications (staff_id, kind, title, body, appointment_id, day)
    select m.id, 'confirm', 'Клієнт підтвердив візит', b, a.id, (a.starts_at at time zone tz)::date
      from staff m
     where m.is_active and coalesce((m.notify->>'confirm')::boolean, true)
       and (m.role in ('owner', 'admin') or m.id in (select staff_id from appointments where visit_id = v.id and status = 'booked'));
  end if;
  return jsonb_build_object('ok', true, 'starts_at', a.starts_at);
end $$;
revoke execute on function visit_confirm_tg(uuid, bigint) from public, anon, authenticated;
grant execute on function visit_confirm_tg(uuid, bigint) to service_role;

-- перенесли час — підтвердження знімається (нове нагадування знову попросить підтвердити)
create or replace function trg_visit_unconfirm() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.starts_at <> old.starts_at then update visits set confirmed_at = null where id = new.visit_id and confirmed_at is not null; end if;
  return new;
end $$;
drop trigger if exists visit_unconfirm on appointments;
create trigger visit_unconfirm after update of starts_at on appointments for each row execute function trg_visit_unconfirm();

-- повторні візити через бота (10.11.2026, update-16): клієнткам з підключеним ботом
-- через settings.nudge1_days (28) днів після останнього візиту — «час оновити манікюр / брівки / вії» з кнопкою «Записатися»,
-- через settings.nudge2_days (60) — «давно не були, знижка nudge_pct (10%)» з кнопкою; знижка зберігається в clients.promo_* на 30 днів
alter table clients add column if not exists promo_pct int check (promo_pct between 1 and 90);   -- активна знижка, %
alter table clients add column if not exists promo_until date;                                    -- до якого дня діє
alter table clients add column if not exists nudge1_for timestamptz;   -- для якого останнього візиту вже надіслали «час оновити»
alter table clients add column if not exists nudge2_for timestamptz;   -- … і «знижку»
alter table settings add column if not exists nudge1_days int default 28 check (nudge1_days between 7 and 180);   -- null — не надсилати
alter table settings add column if not exists nudge2_days int default 60 check (nudge2_days between 14 and 365);
alter table settings add column if not exists nudge_pct int default 10 check (nudge_pct between 1 and 50);
alter table settings add column if not exists nudge_sent date;

-- nana_priv.nudge_tick — див. нижче (update-17)

select cron.schedule('nana-nudge', '*/15 * * * *', 'select nana_priv.nudge_tick()')
 where not exists (select 1 from cron.job where jobname = 'nana-nudge');

-- повторні візити через бота, доповнення (10.11.2026, update-17): журнал надісланого (для статистики на дашборді),
-- тест у Налаштуваннях (обидва повідомлення собі в бот), без знижки тим, хто часто скасовує або не приходить
create table if not exists nudge_log (
  id bigserial primary key,
  client_id uuid not null references clients(id) on delete cascade,
  kind text not null check (kind in ('renew', 'promo', 'back')),   -- «час оновити» / знижка / «скучили» (без знижки)
  sent_at timestamptz not null default now()
);
create index if not exists nudge_log_sent on nudge_log (sent_at);
alter table nudge_log enable row level security;
revoke all on nudge_log from anon, authenticated;

-- текст і кнопка одного повідомлення; надсилає бот
create or replace function nana_priv.nudge_send(p_chat bigint, p_kind text, p_name text, p_what text, p_days int, p_pct int, p_until date)
returns void language plpgsql security definer set search_path = public as $$
declare st settings; k uuid; site text; txt text; btn text; url text;
begin
  select * into st from settings where id = 1;
  select hook_key into k from app_secrets where id = 1;
  site := regexp_replace(coalesce(nullif(st.site_url, ''), 'https://nana-studio.pages.dev/'), '[?#].*$', '');
  if p_kind = 'promo' then
    txt := '💛 ' || p_name || ', ми помітили, що ви давно не відвідували нашу студію 🥺' || chr(10)
        || 'Тому хочемо запропонувати вам знижку <b>' || p_pct || '%</b> на будь-яку послугу студії 🎁' || chr(10) || chr(10)
        || 'Знижка діє до ' || to_char(p_until, 'DD.MM') || '. Запишіться зручним часом — майстриня врахує її під час оплати.';
    btn := '📅 Записатися зі знижкою'; url := site || '?from=telegram&promo=' || p_pct;
  elsif p_kind = 'back' then
    txt := '💛 ' || p_name || ', ми скучили за вами в NaNa studio — давно не бачились 🥺' || chr(10) || chr(10)
        || 'Запишіться зручним часом, будемо раді вам 👇';
    btn := '📅 Записатися'; url := site || '?from=telegram';
  else
    txt := '💛 ' || p_name || ', від вашої останньої процедури в NaNa studio минуло вже ' || p_days || ' днів.' || chr(10)
        || 'Саме зараз найкращий час, щоб оновити ' || p_what || ' ✨' || chr(10) || chr(10)
        || 'Записуйтесь, поки є зручні віконця 👇';
    btn := '📅 Записатися'; url := site || '?from=telegram';
  end if;
  perform net.http_post(
    url := 'https://arkwtpihdaqnwhdcjpqf.supabase.co/functions/v1/tg-bot',
    body := jsonb_build_object('action', 'send', 'chat_id', p_chat, 'text', txt,
      'buttons', jsonb_build_array(jsonb_build_array(jsonb_build_object('text', btn, 'url', url)))),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-hook-key', k::text));
end $$;
revoke execute on function nana_priv.nudge_send(bigint, text, text, text, int, int, date) from public, anon, authenticated;

create or replace function nana_priv.nudge_tick(p_force boolean default false) returns int
language plpgsql security definer set search_path = public as $$
declare st settings; tz constant text := 'Europe/Kyiv';
  d date := (now() at time zone 'Europe/Kyiv')::date; hh int := extract(hour from now() at time zone 'Europe/Kyiv');
  x record; n int := 0; days int; what text; nm text; until date;
begin
  select * into st from settings where id = 1;
  if st.nudge1_days is null and st.nudge2_days is null then return 0; end if;
  if not p_force and (hh < 11 or hh >= 20 or st.nudge_sent is not distinct from d) then return 0; end if;
  update settings set nudge_sent = d where id = 1;
  for x in
    select c.id, c.name, c.tg_chat_id, c.nudge1_for, c.nudge2_for, l.last_at, l.cancels, l.noshows
      from clients c
      join lateral (select max(a.starts_at) filter (where a.status = 'done') as last_at,
                           count(*) filter (where a.status = 'cancel') as cancels, count(*) filter (where a.status = 'noshow') as noshows
                      from appointments a where a.client_id = c.id) l on true
     where c.tg_chat_id is not null and not c.demo and l.last_at is not null
       and not exists (select 1 from appointments b where b.client_id = c.id and b.status = 'booked' and b.starts_at > now())
  loop
    days := d - (x.last_at at time zone tz)::date;
    nm := nana_priv.h(split_part(trim(x.name), ' ', 1));
    if st.nudge2_days is not null and days >= st.nudge2_days and days <= st.nudge2_days + 30 and x.nudge2_for is distinct from x.last_at then
      if x.noshows >= 2 or x.cancels >= 3 then   -- часто не приходить / скасовує — без знижки
        update clients set nudge2_for = x.last_at, nudge1_for = x.last_at where id = x.id;
        perform nana_priv.nudge_send(x.tg_chat_id, 'back', nm, null, days, null, null);
        insert into nudge_log (client_id, kind) values (x.id, 'back');
      else
        until := d + 30;
        update clients set promo_pct = st.nudge_pct, promo_until = until, nudge2_for = x.last_at, nudge1_for = x.last_at where id = x.id;
        perform nana_priv.nudge_send(x.tg_chat_id, 'promo', nm, null, days, st.nudge_pct, until);
        insert into nudge_log (client_id, kind) values (x.id, 'promo');
      end if;
      n := n + 1;
    elsif st.nudge1_days is not null and days >= st.nudge1_days and days < coalesce(st.nudge2_days, 100000) and days <= st.nudge1_days + 14
          and x.nudge1_for is distinct from x.last_at then
      update clients set nudge1_for = x.last_at where id = x.id;
      select string_agg(w, ' та ' order by array_position(array['манікюр', 'педикюр', 'брівки', 'нарощення вій'], w)) into what from (
        select distinct case s.category when 'Манікюр' then 'манікюр' when 'Педикюр' then 'педикюр' when 'Брови та ламі вій' then 'брівки'
                                        when 'Нарощення вій' then 'нарощення вій' end as w
          from appointments a join services s on s.id = a.service_id
         where a.client_id = x.id and a.status = 'done' and (a.starts_at at time zone tz)::date = (x.last_at at time zone tz)::date) q
       where w is not null;
      if what is null then continue; end if;
      perform nana_priv.nudge_send(x.tg_chat_id, 'renew', nm, what, days, null, null);
      insert into nudge_log (client_id, kind) values (x.id, 'renew');
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;
revoke execute on function nana_priv.nudge_tick(boolean) from public, anon, authenticated;

-- «Тест» у Налаштуваннях: усі три повідомлення — у бот того, хто натиснув (власниця/адмін)
create or replace function nudge_test() returns int language plpgsql security definer set search_path = public as $$
declare st settings; me staff; nm text;
begin
  if not coalesce(is_boss(), false) then raise exception 'Лише для власниці або адміністратора'; end if;
  select * into me from staff where user_id = auth.uid() and is_active;
  if me.tg_chat_id is null then raise exception 'Спершу підключіть Telegram-бота у своїй картці («Персонал» → ваша картка)'; end if;
  select * into st from settings where id = 1;
  nm := nana_priv.h(me.first_name);
  perform nana_priv.nudge_send(me.tg_chat_id, 'renew', nm, 'манікюр та брівки', coalesce(st.nudge1_days, 28), null, null);
  perform nana_priv.nudge_send(me.tg_chat_id, 'promo', nm, null, coalesce(st.nudge2_days, 60), coalesce(st.nudge_pct, 10), (now() at time zone 'Europe/Kyiv')::date + 30);
  perform nana_priv.nudge_send(me.tg_chat_id, 'back', nm, null, coalesce(st.nudge2_days, 60), null, null);
  return 3;
end $$;
revoke execute on function nudge_test() from public, anon;
grant execute on function nudge_test() to authenticated;

-- статистика для дашборду: скільки надіслано за період і скільки після цього записались (протягом 30 днів)
create or replace function nudge_stats(p_from date, p_to date) returns jsonb
language sql stable security definer set search_path = public as $$
  with l as (
    select n.*, c.name, c.phone,
      (select min(a.created_at) from appointments a where a.client_id = n.client_id and a.created_at > n.sent_at
          and a.created_at < n.sent_at + interval '30 days' and a.status <> 'cancel') as booked_at
      from nudge_log n join clients c on c.id = n.client_id
     where coalesce(is_boss(), false)
       and (n.sent_at at time zone 'Europe/Kyiv')::date between p_from and p_to)
  select jsonb_build_object(
    'sent', count(*), 'booked', count(booked_at),
    'renew', count(*) filter (where kind = 'renew'), 'promo', count(*) filter (where kind = 'promo'), 'back', count(*) filter (where kind = 'back'),
    'list', coalesce(jsonb_agg(jsonb_build_object('client_id', client_id, 'name', name, 'phone', phone, 'kind', kind, 'sent_at', sent_at, 'booked_at', booked_at)
                     order by sent_at desc), '[]'))
  from l
$$;
revoke execute on function nudge_stats(date, date) from public, anon;
grant execute on function nudge_stats(date, date) to authenticated;

-- щомісячний звіт у Telegram (10.11.2026, update-18): 1 числа о 10:00 власниці й адміну — Excel з клієнтками за минулий місяць + цифри
alter table settings add column if not exists report_on boolean not null default true;
alter table settings add column if not exists report_sent date;

create or replace function nana_priv.report_post(p_from date, p_to date, p_chats bigint[]) returns void
language plpgsql security definer set search_path = public as $$
declare k uuid;
begin
  if coalesce(array_length(p_chats, 1), 0) = 0 then return; end if;
  select hook_key into k from app_secrets where id = 1;
  perform net.http_post(
    url := 'https://arkwtpihdaqnwhdcjpqf.supabase.co/functions/v1/tg-bot',
    body := jsonb_build_object('action', 'monthly_report', 'from', p_from, 'to', p_to, 'chats', to_jsonb(p_chats)),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-hook-key', k::text),
    timeout_milliseconds := 60000);
end $$;
revoke execute on function nana_priv.report_post(date, date, bigint[]) from public, anon, authenticated;

create or replace function nana_priv.report_tick() returns int
language plpgsql security definer set search_path = public as $$
declare st settings; d date := (now() at time zone 'Europe/Kyiv')::date; hh int := extract(hour from now() at time zone 'Europe/Kyiv');
  pm date := (date_trunc('month', (now() at time zone 'Europe/Kyiv')::date) - interval '1 month')::date; ch bigint[];
begin
  select * into st from settings where id = 1;
  if not st.report_on or extract(day from d) <> 1 or hh < 10 or st.report_sent is not distinct from d then return 0; end if;
  update settings set report_sent = d where id = 1;
  select array_agg(distinct tg_chat_id) into ch from staff
   where is_active and (role = 'owner' or (role = 'admin' and see_money)) and tg_chat_id is not null
     and coalesce((notify->>'tg')::boolean, true) and coalesce((notify->>'report')::boolean, true);
  perform nana_priv.report_post(pm, (pm + interval '1 month' - interval '1 day')::date, ch);
  return coalesce(array_length(ch, 1), 0);
end $$;
revoke execute on function nana_priv.report_tick() from public, anon, authenticated;

-- «Надіслати звіт зараз» у Налаштуваннях: за цей місяць (з 1 числа по сьогодні) — у бот того, хто натиснув
create or replace function report_send_now() returns int language plpgsql security definer set search_path = public as $$
declare me staff; d date := (now() at time zone 'Europe/Kyiv')::date;
begin
  if not coalesce(sees_money(), false) then raise exception 'Звіт бачать лише власниця або адмін з доступом до грошей'; end if;
  select * into me from staff where user_id = auth.uid() and is_active;
  if me.tg_chat_id is null then raise exception 'Спершу підключіть Telegram-бота у своїй картці («Персонал» → ваша картка)'; end if;
  perform nana_priv.report_post(date_trunc('month', d)::date, d, array[me.tg_chat_id]);
  return 1;
end $$;
revoke execute on function report_send_now() from public, anon;
grant execute on function report_send_now() to authenticated;

select cron.schedule('nana-report', '*/15 * * * *', 'select nana_priv.report_tick()')
 where not exists (select 1 from cron.job where jobname = 'nana-report');

-- тижневий підсумок у Telegram (10.11.2026, update-19): щопонеділка о 10:00 власниці й адміну — цифри за минулий тиждень
alter table settings add column if not exists weekly_on boolean not null default true;
alter table settings add column if not exists weekly_sent date;

create or replace function nana_priv.weekly_post(p_from date, p_to date, p_chats bigint[]) returns void
language plpgsql security definer set search_path = public as $$
declare k uuid;
begin
  if coalesce(array_length(p_chats, 1), 0) = 0 then return; end if;
  select hook_key into k from app_secrets where id = 1;
  perform net.http_post(
    url := 'https://arkwtpihdaqnwhdcjpqf.supabase.co/functions/v1/tg-bot',
    body := jsonb_build_object('action', 'weekly_summary', 'from', p_from, 'to', p_to, 'chats', to_jsonb(p_chats)),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-hook-key', k::text),
    timeout_milliseconds := 30000);
end $$;
revoke execute on function nana_priv.weekly_post(date, date, bigint[]) from public, anon, authenticated;

create or replace function nana_priv.weekly_tick() returns int
language plpgsql security definer set search_path = public as $$
declare st settings; d date := (now() at time zone 'Europe/Kyiv')::date; hh int := extract(hour from now() at time zone 'Europe/Kyiv'); ch bigint[];
begin
  select * into st from settings where id = 1;
  if not st.weekly_on or extract(isodow from d) <> 1 or hh < 10 or st.weekly_sent is not distinct from d then return 0; end if;
  update settings set weekly_sent = d where id = 1;
  select array_agg(distinct tg_chat_id) into ch from staff
   where is_active and (role = 'owner' or (role = 'admin' and see_money)) and tg_chat_id is not null
     and coalesce((notify->>'tg')::boolean, true) and coalesce((notify->>'weekly')::boolean, true);
  perform nana_priv.weekly_post(d - 7, d - 1, ch);
  return coalesce(array_length(ch, 1), 0);
end $$;
revoke execute on function nana_priv.weekly_tick() from public, anon, authenticated;

-- «Тиждень зараз» у Налаштуваннях: за минулий тиждень (пн–нд) — у бот того, хто натиснув
create or replace function weekly_send_now() returns int language plpgsql security definer set search_path = public as $$
declare me staff; d date := (now() at time zone 'Europe/Kyiv')::date; mon date;
begin
  if not coalesce(sees_money(), false) then raise exception 'Підсумок бачать лише власниця або адмін з доступом до грошей'; end if;
  select * into me from staff where user_id = auth.uid() and is_active;
  if me.tg_chat_id is null then raise exception 'Спершу підключіть Telegram-бота у своїй картці («Персонал» → ваша картка)'; end if;
  mon := d - (extract(isodow from d)::int - 1);   -- понеділок цього тижня
  perform nana_priv.weekly_post(mon - 7, mon - 1, array[me.tg_chat_id]);
  return 1;
end $$;
revoke execute on function weekly_send_now() from public, anon;
grant execute on function weekly_send_now() to authenticated;

select cron.schedule('nana-weekly', '*/15 * * * *', 'select nana_priv.weekly_tick()')
 where not exists (select 1 from cron.job where jobname = 'nana-weekly');

-- резервна копія в Telegram (16.11.2026, update-28): щонеділі о 21:00 власниці й адміну з доступом до грошей — Excel з усіма основними таблицями
alter table settings add column if not exists backup_on boolean not null default true;
alter table settings add column if not exists backup_sent date;

create or replace function nana_priv.backup_post(p_chats bigint[]) returns void
language plpgsql security definer set search_path = public as $$
declare k uuid;
begin
  if coalesce(array_length(p_chats, 1), 0) = 0 then return; end if;
  select hook_key into k from app_secrets where id = 1;
  perform net.http_post(
    url := 'https://arkwtpihdaqnwhdcjpqf.supabase.co/functions/v1/tg-bot',
    body := jsonb_build_object('action', 'backup', 'chats', to_jsonb(p_chats)),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-hook-key', k::text),
    timeout_milliseconds := 60000);
end $$;
revoke execute on function nana_priv.backup_post(bigint[]) from public, anon, authenticated;

create or replace function nana_priv.backup_tick() returns int
language plpgsql security definer set search_path = public as $$
declare d date := (now() at time zone 'Europe/Kyiv')::date; hh int := extract(hour from now() at time zone 'Europe/Kyiv'); ch bigint[];
begin
  if extract(isodow from d) <> 7 or hh < 21 then return 0; end if;
  -- позначка «надіслано сьогодні» ставиться одним оновленням — двічі не надішле
  update settings set backup_sent = d where id = 1 and backup_on and backup_sent is distinct from d;
  if not found then return 0; end if;
  select array_agg(distinct tg_chat_id) into ch from staff
   where is_active and (role = 'owner' or (role = 'admin' and see_money)) and tg_chat_id is not null
     and coalesce((notify->>'tg')::boolean, true) and coalesce((notify->>'backup')::boolean, true);
  perform nana_priv.backup_post(ch);
  return coalesce(array_length(ch, 1), 0);
end $$;
revoke execute on function nana_priv.backup_tick() from public, anon, authenticated;

-- «Копія зараз» у Налаштуваннях: свіжа копія — у бот того, хто натиснув
create or replace function backup_send_now() returns int language plpgsql security definer set search_path = public as $$
declare me staff;
begin
  if not coalesce(sees_money(), false) then raise exception 'Резервну копію отримують лише власниця або адмін з доступом до грошей'; end if;
  select * into me from staff where user_id = auth.uid() and is_active;
  if me.tg_chat_id is null then raise exception 'Спершу підключіть Telegram-бота у своїй картці («Персонал» → ваша картка)'; end if;
  perform nana_priv.backup_post(array[me.tg_chat_id]);
  return 1;
end $$;
revoke execute on function backup_send_now() from public, anon;
grant execute on function backup_send_now() to authenticated;

select cron.schedule('nana-backup', '*/15 * * * *', 'select nana_priv.backup_tick()')
 where not exists (select 1 from cron.job where jobname = 'nana-backup');

-- місце в базі (16.11.2026, update-29): картка «Місце в базі» в Налаштуваннях — скільки зайнято з безкоштовного тарифу Supabase
create or replace function db_usage() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not coalesce(is_boss(), false) then raise exception 'Лише для власниці або адміністратора'; end if;
  return jsonb_build_object(
    'db', pg_database_size(current_database()),                                   -- уся база (разом зі службовим Supabase)
    'own', (select coalesce(sum(pg_total_relation_size(c.oid)), 0) from pg_class c join pg_namespace n on n.oid = c.relnamespace
             where n.nspname = 'public' and c.relkind in ('r', 'm')),               -- лише таблиці салону
    'files', (select coalesce(sum((o.metadata->>'size')::bigint), 0) from storage.objects o),
    'files_n', (select count(*) from storage.objects),
    'clients', (select count(*) from clients where not demo),
    'appts', (select count(*) from appointments where not demo));
end $$;
revoke execute on function db_usage() from public, anon;
grant execute on function db_usage() to authenticated;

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

-- підсумок дня в Telegram (13.11.2026, update-25): увечері власниці й адміну — скільки записів, скасувань, перенесень за сьогодні
alter table settings add column if not exists dsum_hour int check (dsum_hour between 0 and 23) default 22;   -- null — не надсилати
alter table settings add column if not exists dsum_sent date;
-- тестові сповіщення 🧪 для демо-записів; кнопка «Прибрати демо-дані» вимикає їх разом з даними
alter table settings add column if not exists demo_notify boolean not null default true;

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
    from appointments a join visits v on v.id = a.visit_id where not a.demo and v.created_at >= f and v.created_at < t;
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
                 || 'візитів ' || g.n || ' (' || g.who || ')'
                 || case when p_money then coalesce(E'\n   ' || nana_priv.cash_text(g.day, case when g.ev then since else f end, case when g.ev then f else t end, true), '') else '' end as line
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
    || E'\n✅ Завершено візитів: ' || n_done || case when p_money then E'\n💰 За ' || wd[extract(isodow from d)::int] || ': ' || replace(trim(to_char(rev, 'FM999G999G990')), ',', ' ') || ' ₴'
         || coalesce(nana_priv.cash_text(d, null, null, false), '') else '' end   -- каса: готівка, QR… разом із чайовими (update-40)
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

-- рядки підсумку про завдання (23.12.2026, update-48, 49); кожен — лише коли є що показати, null — немає жодного:
-- «чекають перевірки» — ті, що поставила людина з цього чату (тільки вона може їх прийняти);
-- «прострочені» — невиконані, у яких минув день або година (як tkLate у js/admin.js): власниці й адміну — усі, крім чужих особистих нагадувань
create or replace function nana_priv.dsum_tasks(p_chat bigint) returns text
language plpgsql stable security definer set search_path = public as $$
declare n int; who text; lnk text; txt text;
begin
  select '<a href="' || nana_priv.h(regexp_replace(coalesce(nullif(site_url, ''), 'https://nanastudio.com.ua/'), '#.*$', '')) || '#/staff/tasks">' into lnk from settings where id = 1;
  select count(distinct p.task_id), string_agg(distinct nana_priv.h(s.first_name), ', ') into n, who
    from task_people p join tasks a on a.id = p.task_id join staff s on s.id = p.staff_id join staff c on c.id = a.created_by
   where p.done_at is not null and p.checked_at is null and c.is_active and c.tg_chat_id = p_chat;
  if n > 0 then txt := '👀 ' || lnk || 'Завдання чекають перевірки: ' || n || '</a> (' || who || ')'; end if;
  select count(distinct p.task_id), string_agg(distinct nana_priv.h(s.first_name), ', ') into n, who
    from task_people p join tasks a on a.id = p.task_id join staff s on s.id = p.staff_id
   where p.done_at is null and a.day + coalesce(a.at_time, time '24:00') <= now() at time zone 'Europe/Kyiv'
     and exists (select 1 from staff c where c.is_active and c.tg_chat_id = p_chat and (c.id = a.created_by or (c.role in ('owner', 'admin') and not a.personal)));
  if n > 0 then txt := concat_ws(E'\n', txt, '⏰ ' || lnk || 'Прострочені завдання: ' || n || '</a> (' || who || ')'); end if;
  return txt;
end $$;
revoke execute on function nana_priv.dsum_tasks(bigint) from public, anon, authenticated;

-- надіслати підсумок: p_staff = null — усім, хто має отримувати; інакше — лише цьому співробітнику
create or replace function nana_priv.dsum_post(d date, p_staff uuid default null) returns int
language plpgsql security definer set search_path = public as $$
declare k uuid; r record; n int := 0; tm text; tn text;
begin
  select hook_key into k from app_secrets where id = 1;
  -- один чат — одне повідомлення (якщо кілька карток підключені до того самого Telegram)
  for r in select distinct on (tg_chat_id) id, tg_chat_id, (role = 'owner' or (role = 'admin' and see_money)) as money from staff
    where is_active and tg_chat_id is not null and (
      (p_staff is null and role in ('owner', 'admin') and coalesce((notify->>'tg')::boolean, true) and coalesce((notify->>'dsum')::boolean, true))
      or id = p_staff)
    order by tg_chat_id, (role = 'owner' or (role = 'admin' and see_money)) desc
  loop
    if r.money then tm := coalesce(tm, nana_priv.dsum_text(d, true)); else tn := coalesce(tn, nana_priv.dsum_text(d, false)); end if;
    -- нічого не було: автоматично — не надсилаємо; «Підсумок зараз» (p_staff) — коротке повідомлення
    if coalesce(case when r.money then tm else tn end, '') = '' then
      if p_staff is null then continue; end if;
      tm := '📋 <b>Підсумок дня, ' || to_char(d, 'DD.MM') || E'</b>\nСьогодні без записів, скасувань і перенесень.'; tn := tm;
    end if;
    perform net.http_post(
      url := 'https://arkwtpihdaqnwhdcjpqf.supabase.co/functions/v1/tg-bot',
      body := jsonb_build_object('action', 'send', 'chat_id', r.tg_chat_id, 'text',
        case when r.money then tm else tn end || coalesce(E'\n\n' || nana_priv.dsum_tasks(r.tg_chat_id), '')),
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-hook-key', k::text));
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function nana_priv.dsum_post(date, uuid) from public, anon, authenticated;

create or replace function nana_priv.dsum_tick() returns int
language plpgsql security definer set search_path = public as $$
declare st settings; d date := (now() at time zone 'Europe/Kyiv')::date; hh int := extract(hour from now() at time zone 'Europe/Kyiv');
begin
  select * into st from settings where id = 1;
  if st.dsum_hour is null or hh < st.dsum_hour or st.dsum_sent is not distinct from d then return 0; end if;
  update settings set dsum_sent = d where id = 1 and dsum_sent is distinct from d;   -- атомарно: двічі за день не надішле
  if not found then return 0; end if;
  return nana_priv.dsum_post(d);
end $$;
revoke execute on function nana_priv.dsum_tick() from public, anon, authenticated;

-- «Підсумок зараз» у Налаштуваннях: за сьогодні — у бот того, хто натиснув
create or replace function dsum_send_now() returns int language plpgsql security definer set search_path = public as $$
declare me staff;
begin
  if not coalesce(is_boss(), false) then raise exception 'Лише для власниці або адміністратора'; end if;
  select * into me from staff where user_id = auth.uid() and is_active;
  if me.tg_chat_id is null then raise exception 'Спершу підключіть Telegram-бота у своїй картці («Персонал» → ваша картка)'; end if;
  return nana_priv.dsum_post((now() at time zone 'Europe/Kyiv')::date, me.id);
end $$;
revoke execute on function dsum_send_now() from public, anon;
grant execute on function dsum_send_now() to authenticated;

select cron.schedule('nana-dsum', '*/15 * * * *', 'select nana_priv.dsum_tick()')
 where not exists (select 1 from cron.job where jobname = 'nana-dsum');

-- знижка при оплаті (10.11.2026, update-20): відсоток і коментар «за що» зберігаються в оплаті
alter table payments add column if not exists discount_pct numeric(5,2) check (discount_pct > 0 and discount_pct <= 100);
alter table payments add column if not exists discount_note text;

-- записати / прибрати знижку оплаченої послуги: власниця/адмін — будь-яку, майстриня — свою
create or replace function payment_discount(p_appt uuid, p_pct numeric, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare a appointments; me staff; p numeric := nullif(round(coalesce(p_pct, 0), 2), 0); n text := nullif(trim(coalesce(p_note, '')), '');
begin
  select * into a from appointments where id = p_appt;
  select * into me from staff where user_id = auth.uid() and is_active;
  if a.id is null or me.id is null then raise exception 'Немає доступу'; end if;
  if not (coalesce(is_boss(), false) or a.staff_id = me.id) then raise exception 'Можна змінювати лише свої оплати'; end if;
  if p is not null and (p < 0 or p > 100) then raise exception 'Знижка має бути від 0 до 100%%'; end if;
  if p is not null and n is null then raise exception 'Напишіть, за що знижка'; end if;
  update payments set discount_pct = p, discount_note = case when p is null then null else left(n, 200) end where appointment_id = p_appt;
  if not found then raise exception 'Оплату не знайдено'; end if;
  insert into appt_log (appointment_id, who, what)
  values (p_appt, me.first_name, case when p is null then 'прибрав(ла) знижку' else 'знижка ' || trim(to_char(p, 'FM990.##')) || '%: ' || left(n, 200) end);
end $$;
revoke execute on function payment_discount(uuid, numeric, text) from public, anon;
grant execute on function payment_discount(uuid, numeric, text) to authenticated;

-- ===== Журнал змін (бачить лише власниця): хто й коли змінював послуги, ціни, персонал, ролі, налаштування, оплати, витрати, видаляв клієнтів =====
-- записи (скасування, ціна, знижка…) беруться з appt_log; сюди пишуть тригери нижче. Дії бота / cron (без входу) не пишуться.
create table if not exists audit_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  actor uuid default auth.uid(),
  who text,
  area text not null,      -- Послуги / Персонал / Налаштування / Оплати / Витрати / Клієнти
  label text,              -- що саме: «Корекція брів», «Поліна Краснопольська»…
  what text not null       -- зміни: «ціна: 400 → 450; тривалість, хв: 30 → 45»
);
create index if not exists audit_log_at on audit_log (at desc);
alter table audit_log enable row level security;
revoke all on audit_log from anon, authenticated;
grant select on audit_log to authenticated;
drop policy if exists p_audit_read on audit_log;
create policy p_audit_read on audit_log for select to authenticated using ((select my_role()) = 'owner');

-- значення для журналу: так/ні, «—», обрізаний текст
create or replace function nana_priv.av(v jsonb) returns text language sql immutable as $$
  select case
    when v is null or v = 'null'::jsonb then '—'
    when jsonb_typeof(v) = 'boolean' then case when v::text = 'true' then 'так' else 'ні' end
    when jsonb_typeof(v) = 'number' then trim_scale((v #>> '{}')::numeric)::text
    when v #>> '{}' in ('owner', 'admin', 'master') then case v #>> '{}' when 'owner' then 'власниця' when 'admin' then 'адмін' else 'майстер' end
    when jsonb_typeof(v) = 'string' then case when length(v #>> '{}') > 60 then left(v #>> '{}', 57) || '…' else coalesce(nullif(v #>> '{}', ''), '—') end
    when jsonb_typeof(v) = 'array' then left((select string_agg(x, ', ') from jsonb_array_elements_text(v) x), 80)
    else left(v::text, 60) end
$$;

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

drop trigger if exists audit on services;
create trigger audit after insert or update or delete on services for each row execute function trg_audit();
drop trigger if exists audit on master_services;
create trigger audit after insert or update or delete on master_services for each row execute function trg_audit();
drop trigger if exists audit on staff;
create trigger audit after insert or update on staff for each row execute function trg_audit();
drop trigger if exists audit on staff_pay;
create trigger audit after insert or update on staff_pay for each row execute function trg_audit();
drop trigger if exists audit on settings;
create trigger audit after update on settings for each row execute function trg_audit();
drop trigger if exists audit on expenses;
create trigger audit after insert or update or delete on expenses for each row execute function trg_audit();
drop trigger if exists audit on clients;
create trigger audit after delete on clients for each row execute function trg_audit();
drop trigger if exists audit on payments;
create trigger audit after update or delete on payments for each row execute function trg_audit();

-- стрічка журналу за період: зміни з audit_log + важливі дії із записами (скасування, відновлення, ціна, послуга, знижка, неявка)
create or replace function audit_feed(p_from date, p_to date) returns table (at timestamptz, who text, area text, label text, what text)
language sql stable security definer set search_path = public as $$
  select * from (
    select l.at, l.who, l.area, l.label, l.what from audit_log l
     where l.at >= (p_from::timestamp at time zone 'Europe/Kyiv') and l.at < ((p_to + 1)::timestamp at time zone 'Europe/Kyiv')
    union all
    select l.at, l.who, 'Записи', c.name || ' · ' || s.name || ' · ' || to_char(a.starts_at at time zone 'Europe/Kyiv', 'DD.MM HH24:MI'), l.what
      from appt_log l join appointments a on a.id = l.appointment_id join clients c on c.id = a.client_id join services s on s.id = a.service_id
     where l.actor is not null and not a.demo
       and (l.what like 'Скасовано%' or l.what like 'Відновлено%' or l.what like 'Ціна:%' or l.what like 'Послуга:%'
            or l.what like 'знижка%' or l.what like 'прибрав(ла) знижку%' or l.what like 'Позначено%')
       and l.at >= (p_from::timestamp at time zone 'Europe/Kyiv') and l.at < ((p_to + 1)::timestamp at time zone 'Europe/Kyiv')
  ) x
  where coalesce(my_role(), '') = 'owner'
  order by x.at desc limit 2000
$$;

-- ===== RLS і доступ =====
do $$ declare t text; begin
  foreach t in array array['settings','app_secrets','staff','staff_pay','services','master_services','work_hours','day_overrides',
    'blocks','clients','visits','appointments','payments','expenses','notifications','tg_chats','pw_links'] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on %I from anon, authenticated', t);
  end loop;
end $$;

grant usage on schema public to anon, authenticated;
grant select on settings, services, master_services, work_hours to anon;
grant select, update on settings, app_secrets to authenticated;
grant select, insert, update on staff, staff_pay, services, master_services, clients, expenses to authenticated;
grant select, insert, update, delete on work_hours, day_overrides, blocks to authenticated;
grant delete on master_services, expenses to authenticated;
grant select on visits, appointments, payments, notifications, tg_chats to authenticated;
grant update (comment) on visits to authenticated;
grant update (note) on appointments to authenticated;
grant update (read_at) on notifications to authenticated;

drop policy if exists p_settings_read on settings;
create policy p_settings_read on settings for select to anon, authenticated using (true);
drop policy if exists p_settings_boss on settings;
create policy p_settings_boss on settings for update to authenticated using ((select is_boss())) with check ((select is_boss()));

drop policy if exists p_secrets_boss on app_secrets;
create policy p_secrets_boss on app_secrets for all to authenticated using ((select is_boss())) with check ((select is_boss()));

drop policy if exists p_staff_read on staff;
create policy p_staff_read on staff for select to authenticated using ((select is_staff()));
drop policy if exists p_staff_boss on staff;
create policy p_staff_boss on staff for insert to authenticated with check ((select is_boss()));
drop policy if exists p_staff_upd on staff;
create policy p_staff_upd on staff for update to authenticated using ((select is_boss()) or id = (select me())) with check ((select is_boss()) or id = (select me()));

drop policy if exists p_pay_read on staff_pay;
create policy p_pay_read on staff_pay for select to authenticated using ((select sees_money()) or staff_id = (select me()));
drop policy if exists p_pay_ins on staff_pay;
create policy p_pay_ins on staff_pay for insert to authenticated with check ((select sees_money()));
drop policy if exists p_pay_upd on staff_pay;
create policy p_pay_upd on staff_pay for update to authenticated using ((select sees_money())) with check ((select sees_money()));

drop policy if exists p_services_read on services;
create policy p_services_read on services for select to anon, authenticated using (is_active or (select is_staff()));
drop policy if exists p_services_ins on services;
create policy p_services_ins on services for insert to authenticated with check ((select is_boss()));
drop policy if exists p_services_upd on services;
create policy p_services_upd on services for update to authenticated using ((select is_boss())) with check ((select is_boss()));

drop policy if exists p_ms_read on master_services;
create policy p_ms_read on master_services for select to anon, authenticated using (true);
drop policy if exists p_ms_ins on master_services;
create policy p_ms_ins on master_services for insert to authenticated with check ((select is_boss()));
drop policy if exists p_ms_upd on master_services;
create policy p_ms_upd on master_services for update to authenticated using ((select is_boss())) with check ((select is_boss()));
drop policy if exists p_ms_del on master_services;
create policy p_ms_del on master_services for delete to authenticated using ((select is_boss()));

drop policy if exists p_wh_read on work_hours;
create policy p_wh_read on work_hours for select to anon, authenticated using (true);
drop policy if exists p_wh_write on work_hours;
create policy p_wh_write on work_hours for all to authenticated
  using ((select is_boss()) or staff_id = (select me())) with check ((select is_boss()) or staff_id = (select me()));

drop policy if exists p_do_read on day_overrides;
create policy p_do_read on day_overrides for select to authenticated using ((select is_staff()));
drop policy if exists p_do_write on day_overrides;
create policy p_do_write on day_overrides for all to authenticated
  using ((select is_boss()) or staff_id = (select me())) with check ((select is_boss()) or staff_id = (select me()));

drop policy if exists p_blocks_read on blocks;
create policy p_blocks_read on blocks for select to authenticated using ((select is_staff()));
drop policy if exists p_blocks_write on blocks;
create policy p_blocks_write on blocks for all to authenticated
  using ((select is_boss()) or staff_id = (select me())) with check ((select is_boss()) or staff_id = (select me()));

drop policy if exists p_clients_read on clients;
create policy p_clients_read on clients for select to authenticated using ((select is_staff()));
drop policy if exists p_clients_ins on clients;
create policy p_clients_ins on clients for insert to authenticated with check ((select is_staff()));
drop policy if exists p_clients_upd on clients;
create policy p_clients_upd on clients for update to authenticated using ((select is_staff())) with check ((select is_staff()));

drop policy if exists p_visits_read on visits;
create policy p_visits_read on visits for select to authenticated using ((select is_staff()));
drop policy if exists p_visits_upd on visits;
create policy p_visits_upd on visits for update to authenticated using ((select is_staff())) with check ((select is_staff()));

drop policy if exists p_appt_read on appointments;
create policy p_appt_read on appointments for select to authenticated using ((select is_staff()));
drop policy if exists p_appt_upd on appointments;
create policy p_appt_upd on appointments for update to authenticated
  using ((select is_boss()) or staff_id = (select me())) with check ((select is_boss()) or staff_id = (select me()));

drop policy if exists p_payments_read on payments;
create policy p_payments_read on payments for select to authenticated using ((select sees_money()) or staff_id = (select me()));

drop policy if exists p_expenses_boss on expenses;
create policy p_expenses_boss on expenses for all to authenticated using ((select sees_money())) with check ((select sees_money()));

drop policy if exists p_notif_own on notifications;
create policy p_notif_own on notifications for all to authenticated using (staff_id = (select me())) with check (staff_id = (select me()));

drop policy if exists p_tgchats_boss on tg_chats;
create policy p_tgchats_boss on tg_chats for select to authenticated using ((select is_boss()));

-- функції: клієнтам — лише запис; решта перевіряє права всередині
revoke execute on all functions in schema nana_priv from public, anon, authenticated;
do $$ declare f text; begin
  foreach f in array array['slot_check(uuid,timestamptz,timestamptz,uuid,boolean,uuid)','staff_book(uuid,text,text,text,uuid,uuid,timestamptz,int,numeric,text,boolean,uuid)',
    'staff_move(uuid,uuid,timestamptz,int,boolean)','appt_service(uuid,uuid,int,numeric,boolean)','appt_status(uuid,text,numeric,text,text)','clients_stats()','client_merge(uuid,uuid)','staff_set_login(uuid,text,text)',
    'team_link(boolean,boolean)','demo_clear()','daily_send_now()','me()','my_role()','is_boss()','is_owner()','my_master()','sees_money()','audit_feed(date,date)'] loop
    execute 'revoke execute on function ' || f || ' from public, anon';
    execute 'grant execute on function ' || f || ' to authenticated';
  end loop;
  foreach f in array array['pub_catalog()','pub_busy(date,date)','book_visit(jsonb,text,text,text,text,text,text)',
    'client_visit(uuid)','client_cancel(uuid,uuid)','client_move(uuid,uuid,timestamptz)','is_staff()','norm_phone(text)'] loop
    execute 'grant execute on function ' || f || ' to anon, authenticated';
  end loop;
end $$;

-- ===== Фото персоналу =====
insert into storage.buckets (id, name, public) values ('photos', 'photos', true) on conflict (id) do nothing;

-- ===== Захист (update-22): посилання Telegram співробітників, ліміти онлайн-запису =====
-- посилання «підключити Telegram» (tg_link) не читається через API: його видає staff_tg_link() — собі, власниці,
-- адміну — лише для не-власниць. Після підключення бот міняє посилання (одноразове).
revoke select on staff from anon, authenticated;
grant select (id, user_id, role, last_name, first_name, middle_name, birth_date, experience, bio, photo_url, telegram, phone, email,
  login, start_date, is_active, is_bookable, sort, notify, tg_chat_id, demo, created_at, see_money) on staff to authenticated;
-- ⚠ нова колонка в staff → додати її в цей grant, інакше сайт її не побачить

create or replace function staff_tg_link(p_staff uuid, p_regen boolean default false) returns uuid
language plpgsql volatile security definer set search_path = public as $$
declare s staff;
begin
  select * into s from staff where id = p_staff;
  if s.id is null then raise exception 'Співробітника не знайдено'; end if;
  if not (p_staff = me() or coalesce(my_role(), '') = 'owner' or (coalesce(is_boss(), false) and s.role <> 'owner')) then
    raise exception 'Немає доступу';
  end if;
  if p_regen then update staff set tg_link = gen_random_uuid() where id = p_staff returning tg_link into s.tg_link; end if;
  return s.tg_link;
end $$;
revoke execute on function staff_tg_link(uuid, boolean) from public, anon;
grant execute on function staff_tg_link(uuid, boolean) to authenticated;


-- фото: до 5 МБ і лише картинки
update storage.buckets set file_size_limit = 5242880,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif'] where id = 'photos';

drop policy if exists p_photos_ins on storage.objects;
create policy p_photos_ins on storage.objects for insert to authenticated with check (bucket_id = 'photos' and (select public.is_staff()));
drop policy if exists p_photos_read on storage.objects;
create policy p_photos_read on storage.objects for select to authenticated using (bucket_id = 'photos');
drop policy if exists p_photos_upd on storage.objects;
create policy p_photos_upd on storage.objects for update to authenticated using (bucket_id = 'photos' and (select public.is_staff()));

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
alter table salary_payouts enable row level security;
revoke all on salary_payouts from anon, authenticated;
grant select, insert, update, delete on salary_payouts to authenticated;
drop policy if exists p_payouts_read on salary_payouts;
create policy p_payouts_read on salary_payouts for select to authenticated
  using (coalesce((select my_role()), '') = 'owner' or staff_id = (select me()));
drop policy if exists p_payouts_owner on salary_payouts;
create policy p_payouts_owner on salary_payouts for all to authenticated
  using (coalesce((select my_role()), '') = 'owner') with check (coalesce((select my_role()), '') = 'owner');
drop trigger if exists audit on salary_payouts;
create trigger audit after insert or update or delete on salary_payouts for each row execute function trg_audit();

-- облік матеріалів студії (11.12.2026, update-33): список матеріалів із залишком і мінімумом,
-- рух — «купили» / «використали» / «перерахунок» (інвентаризація), нагадування в Telegram, коли щось закінчується.
-- Бачать і змінюють власниця й адмін. Залишок змінюється лише через рух (історія не редагується й не видаляється).
create table if not exists materials (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 80),
  area text not null default 'Загальне',          -- Манікюр / Брови / Вії / Загальне
  unit text not null default 'шт',                -- шт, уп., фл., пара, банка, г, мл
  qty numeric(10,2) not null default 0,           -- скільки є зараз (рахує база з руху)
  min_qty numeric(10,2) check (min_qty >= 0),     -- залишок ≤ мінімуму — «треба купити»; null — не стежити
  price numeric(10,2) check (price >= 0),         -- ціна за одиницю (з останньої закупівлі)
  note text,
  is_active boolean not null default true,        -- прибрано з обліку — ховається, історія лишається
  low_sent_at timestamptz,                        -- коли нагадали в Telegram «закінчується» (скидається, коли докупили)
  created_at timestamptz not null default now()
);
create table if not exists material_moves (
  id uuid primary key default gen_random_uuid(),
  material_id uuid not null references materials(id) on delete cascade,
  kind text not null check (kind in ('in', 'out', 'count')),   -- купили / використали / перерахунок
  qty numeric(10,2) not null check (qty >= 0),                 -- скільки купили чи використали; для перерахунку — скільки є насправді
  delta numeric(10,2) not null default 0,                      -- на скільки змінився залишок (рахує база)
  price numeric(10,2) check (price >= 0),                      -- для «купили» — ціна за одиницю
  note text,
  staff_id uuid references staff(id) on delete set null,       -- хто вніс
  created_at timestamptz not null default now()
);
create index if not exists material_moves_mat on material_moves (material_id, created_at desc);

-- рух → залишок: «купили» +, «використали» −, «перерахунок» — залишок стає таким, як порахували
create or replace function trg_material_move() returns trigger
language plpgsql security definer set search_path = public as $$
declare cur numeric;
begin
  select qty into cur from materials where id = new.material_id for update;
  if not found then raise exception 'Матеріал не знайдено'; end if;
  if new.kind = 'out' and new.qty > cur then
    raise exception 'Стільки немає: за обліком лишилось %. Якщо насправді більше — зробіть «Перерахунок».', replace(rtrim(to_char(cur, 'FM999990.99'), '.'), '.', ',');
  end if;
  new.delta := case new.kind when 'in' then new.qty when 'out' then -new.qty else new.qty - cur end;
  new.staff_id := coalesce(new.staff_id, me());
  update materials set qty = qty + new.delta,
         price = case when new.kind = 'in' and new.price is not null then new.price else price end
   where id = new.material_id;
  return new;
end $$;
revoke execute on function trg_material_move() from public, anon, authenticated;
drop trigger if exists material_move on material_moves;
create trigger material_move before insert on material_moves for each row execute function trg_material_move();

-- докупили (залишок вище мінімуму) або прибрали мінімум — нагадування можна буде надіслати знову
create or replace function trg_material_low() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.low_sent_at is not null and (new.min_qty is null or new.qty > new.min_qty or not new.is_active) then new.low_sent_at := null; end if;
  return new;
end $$;
drop trigger if exists material_low on materials;
create trigger material_low before update on materials for each row execute function trg_material_low();

alter table materials enable row level security;
alter table material_moves enable row level security;
revoke all on materials, material_moves from anon, authenticated;
grant select on materials, material_moves to authenticated;
-- залишок (qty) напряму не змінити — лише через рух
grant insert (id, name, area, unit, min_qty, price, note) on materials to authenticated;
grant update (name, area, unit, min_qty, price, note, is_active) on materials to authenticated;
grant insert (id, material_id, kind, qty, price, note) on material_moves to authenticated;
drop policy if exists p_materials_boss on materials;
create policy p_materials_boss on materials for all to authenticated using ((select is_boss())) with check ((select is_boss()));
drop policy if exists p_material_moves_boss on material_moves;
create policy p_material_moves_boss on material_moves for all to authenticated using ((select is_boss())) with check ((select is_boss()));

-- нагадування в Telegram: щодня о settings.stock_hour (10:00) власниці й адміну — що закінчується (кожен матеріал — один раз, доки не докуплять)
alter table settings add column if not exists stock_hour int check (stock_hour between 0 and 23) default 10;   -- null — не надсилати
alter table settings add column if not exists stock_sent date;

-- p_all = true — усе, що закінчується («Надіслати зараз»); false — лише те, про що ще не нагадували
create or replace function nana_priv.stock_text(p_all boolean) returns text
language plpgsql stable security definer set search_path = public as $$
declare l text;
begin
  select string_agg('• ' || replace(replace(replace(name, '&', '&amp;'), '<', '&lt;'), '>', '&gt;')
           || ' — ' || case when qty <= 0 then 'немає' else 'є ' || replace(rtrim(to_char(qty, 'FM999990.99'), '.'), '.', ',') || ' ' || unit end
           || ' (мінімум ' || replace(rtrim(to_char(min_qty, 'FM999990.99'), '.'), '.', ',') || ')', E'\n' order by area, name)
    into l
    from materials
   where is_active and min_qty is not null and qty <= min_qty and (p_all or low_sent_at is null);
  if l is null then return ''; end if;
  return '🧴 <b>Закінчуються матеріали — треба купити</b>' || E'\n' || l || E'\n\nПовний список — у СРМ, розділ «Матеріали».';
end $$;
revoke execute on function nana_priv.stock_text(boolean) from public, anon, authenticated;

-- p_staff = null — усім, хто має отримувати (власниця, адмін); інакше — лише цьому співробітнику (усе, що закінчується)
create or replace function nana_priv.stock_post(p_staff uuid default null) returns int
language plpgsql security definer set search_path = public as $$
declare k uuid; r record; n int := 0; txt text;
begin
  txt := nana_priv.stock_text(p_staff is not null);
  if txt = '' then
    if p_staff is null then return 0; end if;
    txt := E'🧴 <b>Матеріали</b>\nЗараз нічого не закінчується ✅';
  end if;
  select hook_key into k from app_secrets where id = 1;
  for r in select distinct on (tg_chat_id) id, tg_chat_id from staff
    where is_active and tg_chat_id is not null and (
      (p_staff is null and role in ('owner', 'admin') and coalesce((notify->>'tg')::boolean, true) and coalesce((notify->>'stock')::boolean, true))
      or id = p_staff)
    order by tg_chat_id
  loop
    perform net.http_post(
      url := 'https://arkwtpihdaqnwhdcjpqf.supabase.co/functions/v1/tg-bot',
      body := jsonb_build_object('action', 'send', 'chat_id', r.tg_chat_id, 'text', txt),
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-hook-key', k::text));
    n := n + 1;
  end loop;
  if p_staff is null and n > 0 then
    update materials set low_sent_at = now() where is_active and min_qty is not null and qty <= min_qty and low_sent_at is null;
  end if;
  return n;
end $$;
revoke execute on function nana_priv.stock_post(uuid) from public, anon, authenticated;

create or replace function nana_priv.stock_tick() returns int
language plpgsql security definer set search_path = public as $$
declare d date := (now() at time zone 'Europe/Kyiv')::date; hh int := extract(hour from now() at time zone 'Europe/Kyiv');
begin
  update settings set stock_sent = d
   where id = 1 and stock_hour is not null and hh >= stock_hour and hh <= stock_hour + 3 and stock_sent is distinct from d;
  if not found then return 0; end if;
  return nana_priv.stock_post(null);
end $$;
revoke execute on function nana_priv.stock_tick() from public, anon, authenticated;

-- «Надіслати зараз» — у бот того, хто натиснув: усе, що закінчується
create or replace function stock_send_now() returns int language plpgsql security definer set search_path = public as $$
declare m staff;
begin
  if not coalesce(is_boss(), false) then raise exception 'Лише для власниці або адміністратора'; end if;
  select * into m from staff where user_id = auth.uid() and is_active;
  if m.tg_chat_id is null then raise exception 'Спершу підключіть Telegram-бота у своїй картці («Персонал» → ваша картка)'; end if;
  return nana_priv.stock_post(m.id);
end $$;
revoke execute on function stock_send_now() from public, anon;
grant execute on function stock_send_now() to authenticated;

select cron.schedule('nana-stock', '*/15 * * * *', 'select nana_priv.stock_tick()')
 where not exists (select 1 from cron.job where jobname = 'nana-stock');

-- фотозвітність (18.12.2026, update-36): фото роботи до / після. Фото лежать у закритому сховищі work (без входу не відкрити, на сайт не потрапляють).
-- Бачать і додають: власниця й адмін — усі, майстриня — лише своїх робіт. Видаляє лише власниця. Один набір фото — на прихід клієнтки до майстрині.
create table if not exists appt_photos (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null references appointments(id) on delete cascade,
  kind text not null check (kind in ('before', 'after')),   -- до / після
  path text not null unique,                                -- файл у сховищі work: <id запису>/<kind>-<час>-<код>.jpg
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists appt_photos_appt on appt_photos (appointment_id);

-- чому візит закрили без фото «до» чи «після»
alter table appointments add column if not exists photo_skip text check (length(photo_skip) <= 200);
-- чи питати фото при оплаті; з якого дня рахувати візити без фото
alter table settings add column if not exists photo_on boolean not null default true;
alter table settings add column if not exists photo_since date not null default (now() at time zone 'Europe/Kyiv')::date;

-- чи має людина доступ до фото цього запису: власниця / адмін — до всіх, майстриня — до своїх записів
create or replace function work_mine(p_appt text) returns boolean language sql stable security definer set search_path = public as
$$ select coalesce(is_boss(), false) or exists (select 1 from appointments a where a.id::text = p_appt and a.staff_id = me()) $$;
revoke execute on function work_mine(text) from public, anon;
grant execute on function work_mine(text) to authenticated;

alter table appt_photos enable row level security;
revoke all on appt_photos from anon, authenticated;
grant select, delete on appt_photos to authenticated;
grant insert (appointment_id, kind, path) on appt_photos to authenticated;
grant update (photo_skip) on appointments to authenticated;

-- закрите сховище: лише JPEG до 5 МБ (сайт сам зменшує фото перед збереженням)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('work', 'work', false, 5242880, array['image/jpeg']) on conflict (id) do nothing;

do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'appt_photos' and policyname = 'p_appt_photos_read') then
    create policy p_appt_photos_read on appt_photos for select to authenticated using (work_mine(appointment_id::text));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'appt_photos' and policyname = 'p_appt_photos_ins') then
    create policy p_appt_photos_ins on appt_photos for insert to authenticated
      with check (work_mine(appointment_id::text) and split_part(path, '/', 1) = appointment_id::text);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'appt_photos' and policyname = 'p_appt_photos_del') then
    create policy p_appt_photos_del on appt_photos for delete to authenticated using ((select my_role()) = 'owner');
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'p_work_read') then
    create policy p_work_read on storage.objects for select to authenticated using (bucket_id = 'work' and public.work_mine(split_part(name, '/', 1)));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'p_work_ins') then
    create policy p_work_ins on storage.objects for insert to authenticated with check (bucket_id = 'work' and public.work_mine(split_part(name, '/', 1)));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'p_work_del') then
    create policy p_work_del on storage.objects for delete to authenticated using (bucket_id = 'work' and (select public.my_role()) = 'owner');
  end if;
end $$;

-- журнал змін: хто й яке фото видалив
create or replace function trg_photo_del() returns trigger language plpgsql security definer set search_path = public as $$
declare w text; l text;
begin
  if auth.uid() is null then return old; end if;
  select first_name into w from staff where user_id = auth.uid() limit 1;
  select c.name || ' · ' || s.name || ' · ' || to_char(a.starts_at at time zone 'Europe/Kyiv', 'DD.MM HH24:MI') into l
    from appointments a join clients c on c.id = a.client_id join services s on s.id = a.service_id where a.id = old.appointment_id;
  if l is not null then
    insert into audit_log (who, area, label, what) values (w, 'Фото', l, 'видалено фото ' || case old.kind when 'before' then '«до»' else '«після»' end);
  end if;
  return old;
end $$;
revoke execute on function trg_photo_del() from public, anon, authenticated;
do $$ begin
  if not exists (select 1 from pg_trigger where tgname = 'photo_del' and tgrelid = 'public.appt_photos'::regclass) then
    create trigger photo_del after delete on appt_photos for each row execute function trg_photo_del();
  end if;
end $$;

-- поворот фото (22.12.2026, update-37): на скільки градусів показувати фото поверненим. Сам файл у сховищі не змінюється.
-- Повертати можуть ті, хто бачить фото: власниця й адмін — усі, майстриня — лише своїх робіт. Інші поля фото змінювати не можна.
alter table appt_photos add column if not exists rot smallint not null default 0 check (rot in (0, 90, 180, 270));
grant update (rot) on appt_photos to authenticated;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'appt_photos' and policyname = 'p_appt_photos_upd') then
    create policy p_appt_photos_upd on appt_photos for update to authenticated
      using (work_mine(appointment_id::text)) with check (work_mine(appointment_id::text));
  end if;
end $$;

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

-- каса дня для «Підсумку дня» (22.12.2026, update-40): скільки отримано кожним способом, разом із чайовими, — за візити дня p_day,
-- закриті в проміжку p_from…p_to (null — будь-коли). p_line = true — одним рядком (для закритого за минулі дні); null — грошей не було.
create or replace function nana_priv.cash_text(p_day date, p_from timestamptz, p_to timestamptz, p_line boolean) returns text
language sql stable security definer set search_path = public as $$
  with x as (
    select p.method as m, p.amount as pay, 0::numeric as tip
      from payments p join appointments a on a.id = p.appointment_id
     where not a.demo and (a.starts_at at time zone 'Europe/Kyiv')::date = p_day
       and p.paid_at >= coalesce(p_from, '-infinity') and p.paid_at < coalesce(p_to, 'infinity')
    union all
    select tp.method, 0::numeric, tp.amount
      from tips tp join payments p on p.appointment_id = tp.appointment_id join appointments a on a.id = tp.appointment_id
     where not a.demo and (a.starts_at at time zone 'Europe/Kyiv')::date = p_day
       and p.paid_at >= coalesce(p_from, '-infinity') and p.paid_at < coalesce(p_to, 'infinity')
  ), g as (
    select x.m, sum(x.pay + x.tip) as s, sum(x.tip) as tip,
           replace(trim(to_char(sum(x.pay + x.tip), 'FM999G999G990')), ',', ' ') || ' ₴' as st,
           replace(trim(to_char(sum(x.tip), 'FM999G999G990')), ',', ' ') || ' ₴' as tt
      from x group by x.m having sum(x.pay + x.tip) > 0
  )
  select case when p_line then
      string_agg(case when g.m is null then 'чайові, спосіб не вказано' else nana_priv.h(g.m) end || ' ' || g.st, ', ' order by (g.m is null), g.s desc)
        || case when sum(g.tip) > 0 then ' (разом із чайовими)' else '' end
    else
      case when sum(g.tip) > 0 then E'\n💵 Разом із чайовими: ' || replace(trim(to_char(sum(g.s), 'FM999G999G990')), ',', ' ') || ' ₴' else '' end
        || string_agg(E'\n   • ' || case when g.m is null then 'Чайові, спосіб не вказано' else nana_priv.h(g.m) end || ': ' || g.st
             || case when g.tip > 0 and g.m is not null then ' (з них чайові ' || g.tt || ')' else '' end, '' order by (g.m is null), g.s desc)
    end
  from g
$$;
revoke execute on function nana_priv.cash_text(date, timestamptz, timestamptz, boolean) from public, anon, authenticated;

-- нагадування продовжити адресу сайту nanastudio.com.ua (23.12.2026, update-41): щороку 1 грудня о 10:00 за Києвом — у Telegram Наталії,
-- адреса оплачена до 23 грудня (nic.ua, акаунт Наталії). p_test = true — перевірне повідомлення. Повертає, скільком надіслано.
create or replace function nana_priv.domain_post(p_test boolean default false) returns int
language plpgsql security definer set search_path = public as $$
declare k uuid; x record; t text; n int := 0;
begin
  select hook_key into k from app_secrets where id = 1;
  t := case when p_test then '🔔 <b>Перевірка.</b> Таке нагадування приходитиме щороку 1 грудня:' || chr(10) || chr(10) else '' end
    || '🌐 <b>Час продовжити адресу сайту nanastudio.com.ua</b>' || chr(10)
    || 'Термін закінчується 23 грудня. Якщо не продовжити, сайт, онлайн-запис і СРМ за цією адресою перестануть відкриватися.' || chr(10) || chr(10)
    || 'Що зробити: увійти на nic.ua, біля nanastudio.com.ua натиснути «Подовжити», вибрати 1 рік і оплатити.' || chr(10) || chr(10)
    || 'Якщо там уже стоїть наступний рік, нічого робити не треба.';
  for x in select distinct on (s.tg_chat_id) s.tg_chat_id from staff s
            where s.is_active and s.tg_chat_id is not null and s.role = 'owner' and s.first_name = 'Наталія'
            order by s.tg_chat_id loop
    perform net.http_post(
      url := 'https://arkwtpihdaqnwhdcjpqf.supabase.co/functions/v1/tg-bot',
      body := jsonb_build_object('action', 'send', 'chat_id', x.tg_chat_id, 'text', t,
        'buttons', jsonb_build_array(jsonb_build_array(jsonb_build_object('text', '🌐 Відкрити nic.ua', 'url', 'https://nic.ua/uk/my/domains')))),
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-hook-key', k::text));
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function nana_priv.domain_post(boolean) from public, anon, authenticated;
select cron.schedule('nana-domain', '0 8 1 12 *', 'select nana_priv.domain_post()')
 where not exists (select 1 from cron.job where jobname = 'nana-domain');

-- ===== Завдання й нагадування (23.12.2026, update-42) =====
-- tasks — що зробити й до коли; task_people — хто відповідає (кожна позначає своє «виконано») і коли боту нагадати наступного разу.
-- Власниця й адмін ставлять завдання всім; майстриня — лише нагадування собі. Нагадування самій собі (personal) бачить лише вона.
-- Зміни — тільки через функції task_save / task_done / task_delete; кнопка «Виконано» в боті — task_done_tg.
alter table settings add column if not exists task_hour int not null default 10 check (task_hour between 0 and 23);   -- о котрій нагадувати про завдання без часу й про невиконані

create table if not exists tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(btrim(title)) between 1 and 200),
  note text check (length(note) <= 2000),
  day date,                                   -- до якого дня; null — без дати (бот не нагадує)
  at_time time,                               -- о котрій нагадати; null — о settings.task_hour
  personal boolean not null default false,    -- нагадування самій собі
  created_by uuid references staff(id) on delete set null,
  created_at timestamptz not null default now(),
  done_at timestamptz,                        -- коли виконали всі відповідальні
  constraint tasks_time_needs_day check (at_time is null or day is not null)
);
create table if not exists task_people (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references tasks(id) on delete cascade,
  staff_id uuid not null references staff(id) on delete cascade,
  done_at timestamptz,
  next_at timestamptz,                        -- наступне нагадування в боті; null — більше не нагадувати
  reminded int not null default 0,            -- скільки разів уже нагадали
  unique (task_id, staff_id)
);
create index if not exists tasks_open on tasks (day) where done_at is null;
create index if not exists task_people_staff on task_people (staff_id) where done_at is null;
create index if not exists task_people_next on task_people (next_at) where done_at is null;

-- хто бачить завдання: хто поставив, хто відповідає, а власниця й адмін — усі, крім чужих нагадувань собі
create or replace function task_visible(p_task uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from tasks t where t.id = p_task
    and (t.created_by = me() or (is_boss() and not t.personal)
         or exists (select 1 from task_people p where p.task_id = t.id and p.staff_id = me())))
$$;
revoke execute on function task_visible(uuid) from public, anon;
grant execute on function task_visible(uuid) to authenticated;

alter table tasks enable row level security;
alter table task_people enable row level security;
revoke all on tasks, task_people from anon, authenticated;
grant select on tasks, task_people to authenticated;
drop policy if exists p_tasks_read on tasks;
create policy p_tasks_read on tasks for select to authenticated using (task_visible(id));
drop policy if exists p_task_people_read on task_people;
create policy p_task_people_read on task_people for select to authenticated using (task_visible(task_id));

-- фото до завдання (23.12.2026, update-45): необовʼязкові, до settings.task_photos штук разом (0 — вимкнути). Лежать у закритому сховищі tasks:
-- <хто додав>/<час>-<код>.jpg; tasks.photos — шляхи. Відкрити може лише той, хто бачить саме завдання; додати — хто поставив і хто відповідає.
alter table settings add column if not exists task_photos int not null default 10 check (task_photos between 0 and 20);
alter table tasks add column if not exists photos text[] not null default '{}';
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('tasks', 'tasks', false, 5242880, array['image/jpeg']) on conflict (id) do nothing;

-- p_del = false — чи можна відкрити файл; true — чи можна стерти: лише той, що вже не належить жодному завданню
create or replace function task_file(p_name text, p_del boolean) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(is_staff(), false) and case when exists (select 1 from tasks t where p_name = any(t.photos))
    then not p_del and exists (select 1 from tasks t where p_name = any(t.photos) and task_visible(t.id))
    else split_part(p_name, '/', 1) = auth.uid()::text or coalesce(is_boss(), false) end
$$;
revoke execute on function task_file(text, boolean) from public, anon;
grant execute on function task_file(text, boolean) to authenticated;

drop policy if exists p_tasks_file_read on storage.objects;
create policy p_tasks_file_read on storage.objects for select to authenticated using (bucket_id = 'tasks' and public.task_file(name, false));
drop policy if exists p_tasks_file_ins on storage.objects;
create policy p_tasks_file_ins on storage.objects for insert to authenticated
  with check (bucket_id = 'tasks' and (select public.is_staff()) and split_part(name, '/', 1) = (select auth.uid())::text);
drop policy if exists p_tasks_file_del on storage.objects;
create policy p_tasks_file_del on storage.objects for delete to authenticated using (bucket_id = 'tasks' and public.task_file(name, true));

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

-- «потрібне фото результату» (23.12.2026, update-46): без свого фото відповідальна не може закрити завдання.
-- На того, хто поставив завдання, вимога не діє; власниця може закрити за іншу й без фото. true — ця відповідальна фото ще не додала;
-- після «Відхилити» потрібне нове фото
alter table tasks add column if not exists need_photo boolean not null default false;
create or replace function nana_priv.task_need(p_person uuid) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select a.need_photo and p.staff_id is distinct from a.created_by and (select task_photos from settings where id = 1) > 0
      and not exists (select 1 from unnest(a.photos) f join storage.objects o on o.bucket_id = 'tasks' and o.name = f
        where split_part(f, '/', 1) = s.user_id::text and (p.returned_at is null or o.created_at > p.returned_at))
    from task_people p join tasks a on a.id = p.task_id join staff s on s.id = p.staff_id where p.id = p_person), false)
$$;
revoke execute on function nana_priv.task_need(uuid) from public, anon, authenticated;

-- коли нагадати: у день завдання о вказаній годині; якщо цей час уже минув — завтра зранку
create or replace function nana_priv.task_next(p_day date, p_time time, p_hour int) returns timestamptz language sql stable set search_path = public as $$
  select case
    when p_day is null then null
    when (p_day + coalesce(p_time, make_time(p_hour, 0, 0))) at time zone 'Europe/Kyiv' > now()
      then (p_day + coalesce(p_time, make_time(p_hour, 0, 0))) at time zone 'Europe/Kyiv'
    else ((now() at time zone 'Europe/Kyiv')::date + 1 + make_time(p_hour, 0, 0)) at time zone 'Europe/Kyiv' end
$$;
revoke execute on function nana_priv.task_next(date, time, int) from public, anon, authenticated;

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

-- повідомлення відповідальній: p_new — щойно поставили; інакше нагадування або «ще не виконано». Повертає 1, якщо надіслано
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

-- позначити «виконано» або повернути в роботу; p_by — хто натиснув. Тому, хто поставив завдання, приходить «Поліна: виконано» з кнопками «Прийняти» й «Відхилити»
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

-- нове завдання (p_id = null) або зміна наявного; новим відповідальним одразу пише бот (собі теж, update-44)
-- додати й прибрати фото завдання; шлемо лише зміни, тож двоє одночасно нічого не зітруть одне одному. p_any — можна прибрати й чуже фото
create or replace function nana_priv.task_ph(p_id uuid, p_add text[], p_drop text[], p_any boolean) returns text[]
language plpgsql security definer set search_path = public as $$
declare mx int; l text[];
begin
  select task_photos into mx from settings where id = 1;
  if exists (select 1 from unnest(p_add) f where f is null or split_part(f, '/', 1) is distinct from auth.uid()::text
       or not exists (select 1 from storage.objects o where o.bucket_id = 'tasks' and o.name = f)) then raise exception 'Фото не збереглося — додайте його ще раз'; end if;
  if not p_any and exists (select 1 from unnest(p_drop) f where split_part(f, '/', 1) is distinct from auth.uid()::text) then raise exception 'Прибрати можна лише своє фото'; end if;
  update tasks t set photos = coalesce((select array_agg(u.f order by u.n)
      from unnest(t.photos || array(select f from unnest(p_add) f where f <> all(t.photos))) with ordinality u(f, n) where u.f <> all(coalesce(p_drop, '{}'))), '{}')
   where t.id = p_id returning t.photos into l;
  -- перше фото результату, якщо воно обовʼязкове, проходить і понад ліміт — інакше завдання не закрити
  if cardinality(p_add) > 0 and cardinality(l) > mx and not (cardinality(l) = mx + 1 and (select need_photo from tasks where id = p_id)
       and (select count(*) from unnest(l) f where split_part(f, '/', 1) = auth.uid()::text) = 1) then raise exception 'До завдання можна додати не більше % фото', mx; end if;
  return l;
end $$;
revoke execute on function nana_priv.task_ph(uuid, text[], text[], boolean) from public, anon, authenticated;

-- p_add, p_drop — які фото додати й прибрати (null — фото не чіпати); нові мають уже лежати у сховищі в папці того, хто зберігає
-- p_need — чи потрібне фото результату (null — не змінювати)
drop function if exists task_save(uuid, text, text, date, time, uuid[]);
drop function if exists task_save(uuid, text, text, date, time, uuid[], text[], text[]);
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

-- фото з вікна завдання: відповідальна додає фото й прибирає свої; хто може змінити завдання — будь-які. Повертає всі фото завдання
create or replace function task_photo(p_id uuid, p_add text[] default null, p_drop text[] default null) returns text[]
language plpgsql security definer set search_path = public as $$
declare m uuid := me(); a tasks; edit boolean; l text[];
begin
  if m is null then raise exception 'Увійдіть у програму'; end if;
  select * into a from tasks where id = p_id for update;
  if not found then raise exception 'Цього завдання вже немає — його видалили'; end if;
  edit := a.created_by is not distinct from m or (coalesce(is_boss(), false) and not a.personal);
  if not edit and not exists (select 1 from task_people q where q.task_id = p_id and q.staff_id = m) then
    raise exception 'Додати фото може той, хто поставив завдання, або відповідальна'; end if;
  l := nana_priv.task_ph(p_id, p_add, p_drop, edit);
  if not edit and p_drop is not null and exists (select 1 from task_people q where q.task_id = p_id and q.staff_id = m and q.done_at is not null and nana_priv.task_need(q.id)) then
    raise exception 'Це фото результату. Спершу поверніть завдання в роботу'; end if;
  return l;
end $$;
revoke execute on function task_photo(uuid, text[], text[]) from public, anon;
grant execute on function task_photo(uuid, text[], text[]) to authenticated;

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

create or replace function task_delete(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m uuid := me(); a tasks;
begin
  if m is null then raise exception 'Увійдіть у програму'; end if;
  select * into a from tasks where id = p_id;
  if not found then return; end if;
  if a.created_by is distinct from m and not (coalesce(is_boss(), false) and not a.personal) then raise exception 'Видалити завдання може той, хто його поставив, або власниця'; end if;
  delete from tasks where id = p_id;
end $$;
revoke execute on function task_delete(uuid) from public, anon;
grant execute on function task_delete(uuid) to authenticated;

-- кнопка «✅ Виконано» в боті: лише з того Telegram, до якого підключена відповідальна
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

-- кожні 5 хвилин: нагадати про те, чий час настав; не виконано — ще раз зранку, до трьох днів поспіль
create or replace function nana_priv.task_tick() returns int
language plpgsql security definer set search_path = public as $$
declare ids uuid[]; x uuid; n int := 0; hh int; d date := (now() at time zone 'Europe/Kyiv')::date;
begin
  select task_hour into hh from settings where id = 1;
  with u as (
    update task_people p set reminded = p.reminded + 1,
           next_at = case when p.reminded < 3 then (d + 1 + make_time(hh, 0, 0)) at time zone 'Europe/Kyiv' end
     where p.done_at is null and p.next_at <= now() returning p.id)
  select array_agg(u.id) into ids from u;
  foreach x in array coalesce(ids, '{}'::uuid[]) loop n := n + nana_priv.task_post(x, false); end loop;
  return n;
end $$;
revoke execute on function nana_priv.task_tick() from public, anon, authenticated;
select cron.schedule('nana-tasks', '*/5 * * * *', 'select nana_priv.task_tick()')
 where not exists (select 1 from cron.job where jobname = 'nana-tasks');

notify pgrst, 'reload schema';
