-- update-33 (11.12.2026): облік матеріалів студії — «Матеріали» в СРМ (залишки, мінімум, купили / використали / перерахунок)
-- і нагадування в Telegram, коли щось закінчується. Нічого не видаляє, можна запускати повторно.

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

notify pgrst, 'reload schema';
