-- 2026-12-18 update-36: фотозвітність — фото «до» і «після» до записів. Наявних даних не змінює, можна запускати повторно.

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

notify pgrst, 'reload schema';
