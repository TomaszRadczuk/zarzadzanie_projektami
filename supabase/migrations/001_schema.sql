-- =====================================================================
-- Meble – projekty: schemat bazy (Supabase / PostgreSQL)
-- Uruchom raz w Supabase: SQL Editor → New query → wklej → Run.
-- Role: administrator (tabela admins), wykonawca i klient (tabela members, per projekt).
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------- Tabele ----------------------------------------------------

create table if not exists public.admins (
  email text primary key check (email = lower(email)),
  name  text not null default ''
);

create table if not exists public.projects (
  id            uuid primary key default gen_random_uuid(),
  name          text not null,
  client        text not null default '',
  address       text not null default '',
  task_template text[] not null default array[
    'Zamówione','Dostarczone','Zmontowane','Zakup AGD','Podłączenie AGD',
    'Regulacja','Cokoły','Uchwyty','Podłączenie elektryczne','Podłączenie hydrauliczne',
    'Oświetlenie','Silikon','Listwy'],
  item_templates jsonb not null default '{}'::jsonb,  -- {"Szafa ubraniowa": ["Rozkrój", ...]} – szablon wg nazwy mebla
  archived      boolean not null default false,
  created_at    timestamptz not null default now()
);

create table if not exists public.members (
  project_id uuid not null references public.projects on delete cascade,
  email      text not null check (email = lower(email)),
  name       text not null default '',
  role       text not null check (role in ('wykonawca','klient')),
  primary key (project_id, email)
);

create table if not exists public.floors (
  id         uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects on delete cascade,
  name       text not null,
  sort       int  not null default 0,
  plan_url   text not null default ''   -- ścieżka w repo (plans/...) albo "storage:<ścieżka>"
);

create table if not exists public.units (
  id         uuid primary key default gen_random_uuid(),
  project_id uuid references public.projects on delete cascade,
  floor_id   uuid not null references public.floors on delete cascade,
  code       text not null,
  x          real not null default 50,
  y          real not null default 50,
  sort       int  not null default 0
);

create table if not exists public.people (
  id         uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects on delete cascade,
  name       text not null,
  email      text not null default ''   -- e-mail wykonawcy: wtedy widzi te zadania w "Moje zadania"
);

create table if not exists public.items (
  id         uuid primary key default gen_random_uuid(),
  project_id uuid references public.projects on delete cascade,
  unit_id    uuid not null references public.units on delete cascade,
  name       text not null,
  sort       int  not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.tasks (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid references public.projects on delete cascade,
  item_id     uuid not null references public.items on delete cascade,
  name        text not null,
  sort        int  not null default 0,
  done        boolean not null default false,
  na          boolean not null default false,
  person_id   uuid references public.people on delete set null,
  start       date,
  hours       numeric(7,1),
  done_at     timestamptz,
  done_by     text,
  from_client boolean not null default false,
  created_by  text not null default '',
  created_at  timestamptz not null default now()
);

create table if not exists public.notes (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid references public.projects on delete cascade,
  unit_id     uuid references public.units on delete cascade,
  item_id     uuid references public.items on delete cascade,
  text        text not null default '',
  photo       text not null default '',
  author      text not null default '',
  author_name text not null default '',
  ok          boolean not null default false,
  created_at  timestamptz not null default now()
);

create table if not exists public.photos (
  id         uuid primary key default gen_random_uuid(),
  project_id uuid references public.projects on delete cascade,
  item_id    uuid not null references public.items on delete cascade,
  path       text not null,
  author     text not null default '',
  created_at timestamptz not null default now()
);

alter table public.projects add column if not exists item_templates jsonb not null default '{}'::jsonb;

create index if not exists tasks_project_idx on public.tasks(project_id);
create index if not exists tasks_item_idx    on public.tasks(item_id);
create index if not exists items_project_idx on public.items(project_id);
create index if not exists notes_project_idx on public.notes(project_id);
create index if not exists units_project_idx on public.units(project_id);

-- ---------- Funkcje uprawnień -----------------------------------------

create or replace function public.my_email() returns text
language sql stable as $$ select lower(coalesce(auth.jwt() ->> 'email', '')) $$;

-- true, gdy zapytanie idzie z panelu Supabase / SQL (bez użytkownika aplikacji)
create or replace function public.is_server() returns boolean
language sql stable as $$ select coalesce(auth.jwt() ->> 'role', '') in ('', 'service_role') $$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from admins where email = my_email() and email <> '')
$$;

create or replace function public.my_role(p uuid) returns text
language sql stable security definer set search_path = public as $$
  select case when is_admin() then 'admin'
              else (select role from members where project_id = p and email = my_email()) end
$$;

create or replace function public.can_read(p uuid) returns boolean
language sql stable security definer set search_path = public as $$ select my_role(p) is not null $$;

create or replace function public.can_read_path(path text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare pid uuid;
begin
  begin pid := split_part(path, '/', 1)::uuid; exception when others then return false; end;
  return can_read(pid);
end $$;

-- Rola zalogowanego w każdym projekcie (dla listy projektów w aplikacji)
create or replace function public.whoami() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('email', my_email(), 'admin', is_admin(),
    'name', coalesce((select name from admins where email = my_email()), ''))
$$;

-- ---------- Triggery: spójność projektu i ochrona pól -----------------

-- nazwa triggera "aa_project": musi zadziałać przed pozostałymi (kolejność alfabetyczna)
create or replace function public.set_project_from_parent() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'units' then
    select project_id into new.project_id from floors where id = new.floor_id;
  elsif tg_table_name = 'items' then
    select project_id into new.project_id from units where id = new.unit_id;
  elsif tg_table_name in ('tasks','photos') then
    select project_id into new.project_id from items where id = new.item_id;
  elsif tg_table_name = 'notes' then
    if new.item_id is not null then select unit_id into new.unit_id from items where id = new.item_id; end if;
    select project_id into new.project_id from units where id = new.unit_id;
  end if;
  if new.project_id is null then raise exception 'Nie znaleziono elementu nadrzędnego'; end if;
  return new;
end $$;

drop trigger if exists aa_project on public.units;
create trigger aa_project before insert or update of floor_id on public.units for each row execute function public.set_project_from_parent();
drop trigger if exists aa_project on public.items;
create trigger aa_project before insert or update of unit_id on public.items for each row execute function public.set_project_from_parent();
drop trigger if exists aa_project on public.tasks;
create trigger aa_project before insert or update of item_id on public.tasks for each row execute function public.set_project_from_parent();
drop trigger if exists aa_project on public.photos;
create trigger aa_project before insert on public.photos for each row execute function public.set_project_from_parent();
drop trigger if exists aa_project on public.notes;
create trigger aa_project before insert on public.notes for each row execute function public.set_project_from_parent();

-- Nowy mebel dostaje zadania z szablonu: osobnego dla tej nazwy mebla (item_templates) albo domyślnego
create or replace function public.items_add_tasks() returns trigger
language plpgsql security definer set search_path = public as $$
declare tpl text[];
begin
  select case when jsonb_typeof(p.item_templates -> new.name) = 'array'
              then array(select jsonb_array_elements_text(p.item_templates -> new.name))
              else p.task_template end
    into tpl from projects p where p.id = new.project_id;
  insert into tasks (project_id, item_id, name, sort)
  select new.project_id, new.id, t, ord from unnest(tpl) with ordinality as u(t, ord);
  return new;
end $$;
drop trigger if exists items_tasks on public.items;
create trigger items_tasks after insert on public.items for each row execute function public.items_add_tasks();

-- Zadania: kto co może zmienić + zapis kto/kiedy odhaczył
create or replace function public.tasks_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare r text;
begin
  if is_server() then r := 'admin'; else r := my_role(new.project_id); end if;

  if tg_op = 'INSERT' then
    new.created_by := case when is_server() then new.created_by else my_email() end;
    if r = 'klient' then
      new.from_client := true; new.done := false; new.na := false;
      new.person_id := null; new.hours := null; new.start := null;
      new.sort := 1000;
    end if;
    if new.done then new.done_at := now(); new.done_by := my_email(); end if;
    return new;
  end if;

  if r = 'wykonawca' then
    if (new.name, new.sort, new.person_id, new.from_client, new.created_by)
       is distinct from (old.name, old.sort, old.person_id, old.from_client, old.created_by) then
      raise exception 'Wykonawca może zmieniać tylko stan, datę startu i godziny';
    end if;
  elsif r = 'klient' then
    if (new.sort, new.person_id, new.from_client, new.created_by, new.done, new.na, new.start, new.hours)
       is distinct from (old.sort, old.person_id, old.from_client, old.created_by, old.done, old.na, old.start, old.hours) then
      raise exception 'Klient może zmieniać tylko nazwę swojego zgłoszenia';
    end if;
  elsif r is distinct from 'admin' then
    raise exception 'Brak uprawnień';
  end if;

  if new.done and not old.done then new.done_at := now(); new.done_by := my_email();
  elsif not new.done then new.done_at := null; new.done_by := null; end if;
  if new.na then new.done := false; new.done_at := null; new.done_by := null; end if;
  return new;
end $$;
drop trigger if exists tasks_guard on public.tasks;
create trigger tasks_guard before insert or update on public.tasks for each row execute function public.tasks_guard();

-- Uwagi: autor ustawiany automatycznie; nie-admin zmienia tylko tekst swojej uwagi,
-- wykonawca może też oznaczyć "załatwione"
create or replace function public.notes_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare r text;
begin
  if is_server() then return new; end if;
  r := my_role(coalesce(new.project_id, old.project_id));
  if tg_op = 'INSERT' then
    new.author := my_email();
    new.author_name := coalesce(
      nullif((select name from members where project_id = new.project_id and email = my_email()), ''),
      nullif((select name from admins where email = my_email()), ''),
      split_part(my_email(), '@', 1));
    new.ok := false;
    return new;
  end if;
  if (new.project_id, new.unit_id, new.item_id, new.author, new.author_name, new.created_at)
     is distinct from (old.project_id, old.unit_id, old.item_id, old.author, old.author_name, old.created_at) then
    raise exception 'Nie można przenosić uwag';
  end if;
  if r <> 'admin' then
    if new.ok is distinct from old.ok and r <> 'wykonawca' then raise exception 'Tylko administrator lub wykonawca zamyka uwagi'; end if;
    if (new.text, new.photo) is distinct from (old.text, old.photo) and old.author <> my_email() then
      raise exception 'Można edytować tylko własne uwagi';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists notes_guard on public.notes;
create trigger notes_guard before insert or update on public.notes for each row execute function public.notes_guard();

create or replace function public.photos_author() returns trigger
language plpgsql security definer set search_path = public as $$
begin if not is_server() then new.author := my_email(); end if; return new; end $$;
drop trigger if exists photos_author on public.photos;
create trigger photos_author before insert on public.photos for each row execute function public.photos_author();

-- ---------- RLS ------------------------------------------------------

alter table public.admins   enable row level security;
alter table public.projects enable row level security;
alter table public.members  enable row level security;
alter table public.floors   enable row level security;
alter table public.units    enable row level security;
alter table public.people   enable row level security;
alter table public.items    enable row level security;
alter table public.tasks    enable row level security;
alter table public.notes    enable row level security;
alter table public.photos   enable row level security;

drop policy if exists admins_read on public.admins;
create policy admins_read on public.admins for select to authenticated using (email = my_email() or is_admin());

drop policy if exists projects_read on public.projects;
create policy projects_read on public.projects for select to authenticated using (can_read(id));
drop policy if exists projects_admin on public.projects;
create policy projects_admin on public.projects for all to authenticated using (is_admin()) with check (is_admin());

drop policy if exists members_read on public.members;
create policy members_read on public.members for select to authenticated using (is_admin() or email = my_email());
drop policy if exists members_admin on public.members;
create policy members_admin on public.members for all to authenticated using (is_admin()) with check (is_admin());

-- floors, units, people, items: czytają członkowie projektu, zmienia administrator
do $$ declare t text; begin
  foreach t in array array['floors','units','people','items'] loop
    execute format('drop policy if exists %I_read on public.%I', t, t);
    execute format('create policy %I_read on public.%I for select to authenticated using (can_read(project_id))', t, t);
    execute format('drop policy if exists %I_admin on public.%I', t, t);
    execute format('create policy %I_admin on public.%I for all to authenticated using (is_admin()) with check (is_admin())', t, t);
  end loop;
end $$;

drop policy if exists tasks_read on public.tasks;
create policy tasks_read on public.tasks for select to authenticated using (can_read(project_id));
drop policy if exists tasks_insert on public.tasks;
create policy tasks_insert on public.tasks for insert to authenticated
  with check (is_admin() or my_role(project_id) = 'klient');
drop policy if exists tasks_update on public.tasks;
create policy tasks_update on public.tasks for update to authenticated
  using (my_role(project_id) in ('admin','wykonawca') or (my_role(project_id) = 'klient' and created_by = my_email()))
  with check (can_read(project_id));
drop policy if exists tasks_delete on public.tasks;
create policy tasks_delete on public.tasks for delete to authenticated
  using (is_admin() or (my_role(project_id) = 'klient' and from_client and created_by = my_email() and not done));

drop policy if exists notes_read on public.notes;
create policy notes_read on public.notes for select to authenticated using (can_read(project_id));
drop policy if exists notes_insert on public.notes;
create policy notes_insert on public.notes for insert to authenticated with check (can_read(project_id));
drop policy if exists notes_update on public.notes;
create policy notes_update on public.notes for update to authenticated
  using (my_role(project_id) in ('admin','wykonawca') or author = my_email()) with check (can_read(project_id));
drop policy if exists notes_delete on public.notes;
create policy notes_delete on public.notes for delete to authenticated using (is_admin() or author = my_email());

drop policy if exists photos_read on public.photos;
create policy photos_read on public.photos for select to authenticated using (can_read(project_id));
drop policy if exists photos_insert on public.photos;
create policy photos_insert on public.photos for insert to authenticated
  with check (my_role(project_id) in ('admin','wykonawca'));
drop policy if exists photos_delete on public.photos;
create policy photos_delete on public.photos for delete to authenticated using (is_admin() or author = my_email());

-- Jawne uprawnienia dla zalogowanych (działa też, gdy w Supabase wyłączono
-- „Grant API access to new tables automatically”). Dostęp do wierszy i tak ograniczają reguły RLS powyżej.
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant execute on all functions in schema public to authenticated;
revoke all on all tables in schema public from anon;

-- ---------- Pliki (zdjęcia, rzuty) -----------------------------------

insert into storage.buckets (id, name, public) values ('files', 'files', false) on conflict (id) do nothing;

drop policy if exists files_read on storage.objects;
create policy files_read on storage.objects for select to authenticated
  using (bucket_id = 'files' and public.can_read_path(name));
drop policy if exists files_insert on storage.objects;
create policy files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'files' and public.can_read_path(name));
drop policy if exists files_delete on storage.objects;
create policy files_delete on storage.objects for delete to authenticated
  using (bucket_id = 'files' and (public.is_admin() or owner = auth.uid()));

-- ---------- Aktualizacje na żywo -------------------------------------

do $$ begin
  alter publication supabase_realtime add table public.tasks, public.notes, public.items, public.photos;
exception when others then null; end $$;
