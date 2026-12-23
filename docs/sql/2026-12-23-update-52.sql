-- update-52 (23.12.2026): у вечірньому «Підсумку дня» «Нових записів» — лише візити, створені цього дня.
-- Раніше візит, записаний давніше, рахувався новим і тоді, коли до нього сьогодні лише додали послугу.
-- Замінює одну умову в nana_priv.dsum_text (у schema.sql вже так само). Дані не змінюються, бота оновлювати не треба.
-- Очікуваний результат: was — скільки було б за старим правилом сьогодні, now_text — рядок звіту за новим (число не більше за was).
-- Повторний запуск нічого не робить: помилка «already done».

do $$ declare s text := pg_get_functiondef('nana_priv.dsum_text(date,boolean)'::regprocedure); o text := 'a.created_at >= f and a.created_at < t'; begin if length(s) - length(replace(s, o, '')) <> length(o) then raise exception 'already done'; end if; execute replace(s, o, 'v.created_at >= f and v.created_at < t'); end $$; select (select count(distinct visit_id) from appointments where not demo and created_at >= date_trunc('day', now(), 'Europe/Kyiv')) as was, substring(nana_priv.dsum_text((now() at time zone 'Europe/Kyiv')::date, false) from 'Нових записів: [0-9]+') as now_text;
