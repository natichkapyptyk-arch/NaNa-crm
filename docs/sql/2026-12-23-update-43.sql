update settings set site_url = 'https://nanastudio.com.ua/' where id = 1;
alter table settings alter column site_url set default 'https://nanastudio.com.ua/';
update staff set notify = notify - 'alt' where notify ->> 'alt' = 'true';
select site_url, (select count(*) from staff where notify ->> 'alt' = 'true') as alt_left from settings where id = 1;
