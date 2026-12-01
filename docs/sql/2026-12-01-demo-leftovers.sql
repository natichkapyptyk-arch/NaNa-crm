-- 01.12.2026: прибрати демо-клієнтів, які лишились після «Прибрати демо-дані» (на них були тестові записи, напр. «Ірина Р.»)
-- Видаляє цих клієнтів разом з усіма їхніми записами, оплатами, сповіщеннями й візитами. Справжніх клієнтів (demo = false) не чіпає.
with cl as (select id from clients where demo),
     ap as (select id from appointments where client_id in (select id from cl)),
     d1 as (delete from notifications where appointment_id in (select id from ap) returning 1),
     d2 as (delete from payments where appointment_id in (select id from ap) returning 1),
     d3 as (delete from appointments where id in (select id from ap) returning 1),
     d4 as (delete from visits where client_id in (select id from cl) returning 1),
     d5 as (delete from clients where id in (select id from cl) returning name)
select (select count(*) from d5) as клієнтів, (select string_agg(name, ', ') from d5) as хто,
       (select count(*) from d3) as записів, (select count(*) from d2) as оплат;
