-- 2026-12-22 update-37: поворот фото у фотозвітності. Наявних даних не змінює, можна запускати повторно (після update-36).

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

notify pgrst, 'reload schema';
