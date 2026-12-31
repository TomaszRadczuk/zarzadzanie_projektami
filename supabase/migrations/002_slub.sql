-- =====================================================================
-- Ślub i wesele (strona /slub/). Osobne tabele "wesele_*" – nie zmienia niczego w projektach mebli.
-- Uruchom raz: Supabase → SQL Editor → New query → wklej → Run. Można uruchomić ponownie.
-- Edycja: tylko administrator i osoby zaproszone linkiem. Oglądanie: każdy (można wyłączyć w Ustawieniach strony),
-- ale bez listy gości, danych kontaktowych i notatek.
-- =====================================================================
begin;

create table if not exists public.wesele (
  id           uuid primary key default gen_random_uuid(),
  name         text not null default 'Nasz ślub',
  day          date,
  guests_plan  int check (guests_plan >= 0),
  categories   text[] not null default array['Miejsce ślubu','Sala i lokal','Jedzenie i tort','Fotograf i film','Muzyka','Kwiaty i dekoracje','Stroje i uroda','Noclegi','Transport','Inne'],
  invite_token uuid not null default gen_random_uuid(),
  ics_token    uuid not null default gen_random_uuid(),
  created_at   timestamptz not null default now()
);
alter table public.wesele add column if not exists is_public boolean not null default true;
create table if not exists public.wesele_osoby (
  wesele_id uuid not null references public.wesele on delete cascade,
  user_id   uuid not null references auth.users on delete cascade,
  email     text not null default '',
  primary key (wesele_id, user_id)
);
create table if not exists public.wesele_propozycje (
  id uuid primary key default gen_random_uuid(),
  wesele_id uuid not null references public.wesele on delete cascade,
  category text not null, name text not null,
  status text not null default 'pomysl' check (status in ('pomysl','kontakt','spotkanie','wybrane','odpada')),
  place text not null default '', person text not null default '', phone text not null default '',
  email text not null default '', url text not null default '',
  price numeric(12,2) check (price >= 0), per_person boolean not null default false,
  capacity int check (capacity >= 0), free_dates text not null default '',
  photo text not null default '', notes text not null default '',
  created_at timestamptz not null default now()
);
create table if not exists public.wesele_terminy (
  id uuid primary key default gen_random_uuid(),
  wesele_id uuid not null references public.wesele on delete cascade,
  title text not null, day date not null, start time, finish time,
  kind text not null default 'spotkanie' check (kind in ('spotkanie','zadanie','platnosc','inne')),
  proposal_id uuid references public.wesele_propozycje on delete set null,
  place text not null default '', notes text not null default '',
  done boolean not null default false,
  created_at timestamptz not null default now()
);
create table if not exists public.wesele_goscie (
  id uuid primary key default gen_random_uuid(),
  wesele_id uuid not null references public.wesele on delete cascade,
  name text not null, invite text not null default '', side text not null default '',
  rsvp text not null default 'lista' check (rsvp in ('lista','zaproszony','tak','nie')),
  child boolean not null default false, lodging boolean not null default false, transport boolean not null default false,
  diet text not null default '', contact text not null default '', seat text not null default '',
  notes text not null default '', created_at timestamptz not null default now()
);
create table if not exists public.wesele_tablice (
  id uuid primary key default gen_random_uuid(),
  wesele_id uuid not null references public.wesele on delete cascade,
  title text not null, url text not null, created_at timestamptz not null default now()
);
create table if not exists public.wesele_inspiracje (
  id uuid primary key default gen_random_uuid(),
  wesele_id uuid not null references public.wesele on delete cascade,
  title text not null default '', category text not null default '',
  photo text not null default '', url text not null default '',
  proposal_id uuid references public.wesele_propozycje on delete set null,
  created_at timestamptz not null default now()
);

-- ---------- Uprawnienia -------------------------------------------------
create or replace function public.wesele_moje(w uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from wesele_osoby where wesele_id = w and user_id = auth.uid())
$$;
create or replace function public.wesele_moje_plik(path text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare w uuid;
begin
  begin w := split_part(path, '/', 1)::uuid; exception when others then return false; end;
  return wesele_moje(w);
end $$;

create or replace function public.wesele_publiczne(w uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from wesele where id = w and is_public)
$$;
create or replace function public.wesele_publiczne_plik(path text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare w uuid;
begin
  begin w := split_part(path, '/', 1)::uuid; exception when others then return false; end;
  return wesele_publiczne(w);
end $$;

-- nowe wesele zakłada tylko administrator aplikacji
create or replace function public.wesele_zaloz(p_name text, p_day date) returns uuid
language plpgsql security definer set search_path = public as $$
declare w uuid;
begin
  if not is_admin() then raise exception 'Nowe wesele zakłada administrator'; end if;
  insert into wesele (name, day) values (coalesce(nullif(trim(p_name), ''), 'Nasz ślub'), p_day) returning id into w;
  insert into wesele_osoby values (w, auth.uid(), my_email());
  return w;
end $$;
-- dołączenie z linku zaproszenia
create or replace function public.wesele_dolacz(p_token uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare w uuid;
begin
  if auth.uid() is null then raise exception 'Najpierw się zaloguj'; end if;
  select id into w from wesele where invite_token = p_token;
  if w is null then raise exception 'Ten link zaproszenia już nie działa'; end if;
  insert into wesele_osoby values (w, auth.uid(), my_email()) on conflict do nothing;
  return w;
end $$;
-- terminy dla kalendarza w telefonie; dostęp daje tajny klucz w adresie
create or replace function public.wesele_kalendarz(p_token uuid) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('name', w.name, 'day', w.day, 'id', w.id, 'events', coalesce((
    select json_agg(json_build_object('id', t.id, 'title', t.title, 'day', t.day, 'kind', t.kind, 'notes', t.notes,
      'place', coalesce(nullif(t.place, ''), p.place, ''), 'proposal', p.name, 'phone', p.phone,
      'start', (t.day + t.start) at time zone 'Europe/Warsaw',
      'finish', (t.day + t.finish) at time zone 'Europe/Warsaw') order by t.day, t.start)
    from wesele_terminy t left join wesele_propozycje p on p.id = t.proposal_id and p.wesele_id = w.id
    where t.wesele_id = w.id), '[]'::json))
  from wesele w where w.ics_token = p_token
$$;

do $$ declare t text; begin
  foreach t in array array['wesele_propozycje','wesele_terminy','wesele_goscie','wesele_tablice','wesele_inspiracje'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists wesele_all on public.%I', t);
    execute format('create policy wesele_all on public.%I for all to authenticated using (public.wesele_moje(wesele_id)) with check (public.wesele_moje(wesele_id))', t);
    execute format('create index if not exists %I on public.%I (wesele_id)', t || '_w', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    begin execute format('alter publication supabase_realtime add table public.%I', t); exception when others then null; end;
  end loop;
end $$;
alter table public.wesele enable row level security;
alter table public.wesele_osoby enable row level security;
drop policy if exists wesele_read on public.wesele;
create policy wesele_read on public.wesele for select to authenticated using (public.wesele_moje(id));
drop policy if exists wesele_update on public.wesele;
create policy wesele_update on public.wesele for update to authenticated using (public.wesele_moje(id)) with check (public.wesele_moje(id));
drop policy if exists wesele_osoby_read on public.wesele_osoby;
create policy wesele_osoby_read on public.wesele_osoby for select to authenticated using (public.wesele_moje(wesele_id));
drop policy if exists wesele_osoby_delete on public.wesele_osoby;
create policy wesele_osoby_delete on public.wesele_osoby for delete to authenticated using (public.wesele_moje(wesele_id));
revoke all on public.wesele, public.wesele_osoby from anon, authenticated;
grant select, update on public.wesele to authenticated;
grant select, delete on public.wesele_osoby to authenticated;

-- Oglądanie bez logowania: tylko wybrane kolumny, bez kluczy, gości, kontaktów i notatek
drop policy if exists wesele_publiczny on public.wesele;
create policy wesele_publiczny on public.wesele for select to anon using (is_public);
grant select (id, name, day, guests_plan, categories, is_public, created_at) on public.wesele to anon;
do $$ declare t text; begin
  foreach t in array array['wesele_propozycje','wesele_terminy','wesele_tablice','wesele_inspiracje'] loop
    execute format('drop policy if exists wesele_publiczny on public.%I', t);
    execute format('create policy wesele_publiczny on public.%I for select to anon using (public.wesele_publiczne(wesele_id))', t);
  end loop;
end $$;
grant select (id, wesele_id, category, name, status, place, url, price, per_person, capacity, free_dates, photo, created_at) on public.wesele_propozycje to anon;
grant select (id, wesele_id, title, day, start, finish, kind, proposal_id, place, done, created_at) on public.wesele_terminy to anon;
grant select on public.wesele_tablice, public.wesele_inspiracje to anon;

revoke execute on function public.wesele_zaloz(text, date), public.wesele_dolacz(uuid), public.wesele_kalendarz(uuid), public.wesele_moje(uuid), public.wesele_moje_plik(text) from public, anon;
grant execute on function public.wesele_zaloz(text, date), public.wesele_dolacz(uuid), public.wesele_moje(uuid), public.wesele_moje_plik(text) to authenticated;
grant usage on schema public to anon;
grant execute on function public.wesele_kalendarz(uuid), public.wesele_publiczne(uuid), public.wesele_publiczne_plik(text) to anon, authenticated;

-- ---------- Zdjęcia ------------------------------------------------------
insert into storage.buckets (id, name, public) values ('wesele', 'wesele', false) on conflict (id) do nothing;
drop policy if exists wesele_files_read on storage.objects;
create policy wesele_files_read on storage.objects for select to authenticated using (bucket_id = 'wesele' and public.wesele_moje_plik(name));
drop policy if exists wesele_files_public on storage.objects;
create policy wesele_files_public on storage.objects for select to anon using (bucket_id = 'wesele' and public.wesele_publiczne_plik(name));
drop policy if exists wesele_files_insert on storage.objects;
create policy wesele_files_insert on storage.objects for insert to authenticated with check (bucket_id = 'wesele' and public.wesele_moje_plik(name));
drop policy if exists wesele_files_delete on storage.objects;
create policy wesele_files_delete on storage.objects for delete to authenticated using (bucket_id = 'wesele' and public.wesele_moje_plik(name));

commit;
notify pgrst, 'reload schema';
