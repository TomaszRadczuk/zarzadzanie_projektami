-- Goście: wstępna lista i zatwierdzanie, osoby towarzyszące, kto dodał, tekst na zaproszenie, dostęp "tylko goście" (np. dla rodziców).
alter table public.wesele add column if not exists guest_token uuid not null default gen_random_uuid();
alter table public.wesele_osoby add column if not exists role text not null default 'pelny' check (role in ('pelny','goscie'));
alter table public.wesele_osoby add column if not exists name text not null default '';
alter table public.wesele_goscie add column if not exists companion boolean not null default false;
alter table public.wesele_goscie add column if not exists confirmed boolean not null default false;
alter table public.wesele_goscie add column if not exists added_by uuid;
alter table public.wesele_goscie add column if not exists invite_text text not null default '';

-- pełna edycja (wesele_moje) i sama lista gości (wesele_lista)
create or replace function public.wesele_moje(w uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from wesele_osoby where wesele_id = w and user_id = auth.uid() and role = 'pelny')
$$;
create or replace function public.wesele_lista(w uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from wesele_osoby where wesele_id = w and user_id = auth.uid())
$$;
create or replace function public.wesele_dla_gosci() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('id', w.id, 'name', w.name, 'day', w.day, 'guests_plan', w.guests_plan, 'categories', w.categories, 'is_public', w.is_public)
  from wesele w join wesele_osoby o on o.wesele_id = w.id where o.user_id = auth.uid() order by w.created_at limit 1
$$;
create or replace function public.wesele_dolacz(p_token uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare w uuid; r text;
begin
  if auth.uid() is null then raise exception 'Najpierw się zaloguj'; end if;
  select id, case when invite_token = p_token then 'pelny' else 'goscie' end into w, r from wesele where invite_token = p_token or guest_token = p_token;
  if w is null then raise exception 'Ten link zaproszenia już nie działa'; end if;
  insert into wesele_osoby (wesele_id, user_id, email, role, name) values (w, auth.uid(), my_email(), r, split_part(my_email(), '@', 1))
  on conflict (wesele_id, user_id) do update set role = case when excluded.role = 'pelny' then 'pelny' else wesele_osoby.role end;
  return w;
end $$;

create or replace function public.wesele_goscie_straz() returns trigger
language plpgsql security definer set search_path = public as $$
declare w uuid := case when tg_op = 'DELETE' then old.wesele_id else new.wesele_id end; pelny boolean;
begin
  if auth.uid() is null then return case when tg_op = 'DELETE' then old else new end; end if; -- panel bazy, złącze Claude, kasowanie całego planu
  pelny := wesele_moje(w);
  if tg_op = 'INSERT' then
    new.added_by := auth.uid();
    if not pelny then new.confirmed := false; end if;
    return new;
  end if;
  if not pelny and old.confirmed then raise exception 'Ten gość jest już zatwierdzony. Może go zmienić tylko osoba z pełną edycją.'; end if;
  if tg_op = 'DELETE' then return old; end if;
  new.added_by := old.added_by;
  if not pelny then new.confirmed := false; end if;
  return new;
end $$;
drop trigger if exists straz on public.wesele_goscie;
create trigger straz before insert or update or delete on public.wesele_goscie for each row execute function public.wesele_goscie_straz();

drop policy if exists wesele_all on public.wesele_goscie;
create policy wesele_all on public.wesele_goscie for all to authenticated using (public.wesele_lista(wesele_id)) with check (public.wesele_lista(wesele_id));
drop policy if exists wesele_osoby_read on public.wesele_osoby;
create policy wesele_osoby_read on public.wesele_osoby for select to authenticated using (public.wesele_lista(wesele_id));
drop policy if exists wesele_osoby_name on public.wesele_osoby;
create policy wesele_osoby_name on public.wesele_osoby for update to authenticated using (public.wesele_moje(wesele_id)) with check (public.wesele_moje(wesele_id));
grant update (name) on public.wesele_osoby to authenticated;

revoke execute on function public.wesele_goscie_straz(), public.wesele_lista(uuid), public.wesele_dla_gosci() from public, anon;
grant execute on function public.wesele_lista(uuid), public.wesele_dla_gosci() to authenticated;

-- złącze Claude: obsługa osób towarzyszących
do $$ declare d text := pg_get_functiondef('public.wesele_claude(uuid,text,jsonb)'::regprocedure); n text;
begin
  if position('g.companion' in d) > 0 then return; end if;
  n := replace(d, 'insert into wesele_goscie (wesele_id, name, invite, side, rsvp, child,', 'insert into wesele_goscie (wesele_id, companion, name, invite, side, rsvp, child,');
  n := replace(n, 'values (w.id, trim(x->>''name''), coalesce(x->>''invite'',''''),', 'values (w.id, coalesce((x->>''companion'')::boolean,false), trim(x->>''name''), coalesce(x->>''invite'',''''),');
  n := replace(n, 'update wesele_goscie set (name,', 'update wesele_goscie set (companion, name,');
  n := replace(n, '= (g.name, g.invite, g.side,', '= (g.companion, g.name, g.invite, g.side,');
  n := replace(n, '''id'',''wesele_id'',''created_at'',''photo'']', '''id'',''wesele_id'',''created_at'',''photo'',''confirmed'',''added_by'',''invite_text'']');
  n := replace(n, 'if exists (select 1 from wesele_goscie where wesele_id = w.id and lower', 'if not coalesce((x->>''companion'')::boolean,false) and exists (select 1 from wesele_goscie where wesele_id = w.id and lower');
  if (length(n) - length(replace(n, 'companion', ''))) / 9 <> 5 then raise exception 'Nie udało się zmienić wesele_claude'; end if;
  execute n;
end $$;
notify pgrst, 'reload schema';
