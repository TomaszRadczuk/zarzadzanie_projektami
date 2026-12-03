-- Administrator aplikacji. Wpisz swój e-mail (ten, którym będziesz się logować) i uruchom.
-- Kolejnych administratorów dodajesz tak samo.
insert into public.admins (email, name)
values (lower('tomasz.radczuk@gmail.com'), 'Tomasz')
on conflict (email) do update set name = excluded.name;
