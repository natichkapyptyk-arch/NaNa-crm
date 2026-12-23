-- 2026-12-23 update-41: щороку 1 грудня бот нагадує Наталії продовжити адресу сайту nanastudio.com.ua. Даних не змінює, можна запускати повторно.
-- Останній рядок одразу надсилає одне перевірне повідомлення (у schema.sql його немає).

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

select nana_priv.domain_post(true) as sent;
