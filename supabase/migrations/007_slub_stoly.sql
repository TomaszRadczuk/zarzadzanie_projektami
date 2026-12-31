-- Plan stołów: stoły o prawdziwych wymiarach (cm) i miejsca gości. Tylko dla osób z pełną edycją.
alter table public.wesele add column if not exists room_w int not null default 2000 check (room_w between 300 and 10000);
alter table public.wesele add column if not exists room_h int not null default 1400 check (room_h between 300 and 10000);
create table if not exists public.wesele_stoly (
  id uuid primary key default gen_random_uuid(),
  wesele_id uuid not null references public.wesele on delete cascade,
  name text not null, shape text not null default 'okragly' check (shape in ('okragly','owalny','prostokat','strefa')),
  w int not null default 150 check (w between 40 and 3000), h int not null default 150 check (h between 40 and 3000),
  seats int not null default 8 check (seats between 0 and 60), one_side boolean not null default false,
  x int not null default 0, y int not null default 0, rot int not null default 0,
  created_at timestamptz not null default now()
);
alter table public.wesele_goscie add column if not exists table_id uuid references public.wesele_stoly on delete set null;
alter table public.wesele_goscie add column if not exists seat_no int;
do $$ begin
  alter table public.wesele_goscie add constraint wesele_goscie_miejsce unique (table_id, seat_no) deferrable initially deferred;
exception when duplicate_table or duplicate_object then null; end $$;

-- miejsce musi istnieć; kto odmówił albo stracił stół, wraca na listę; dostęp "tylko goście" nie zmienia miejsc
create or replace function public.wesele_goscie_miejsce() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not wesele_moje(new.wesele_id) then
    if tg_op = 'INSERT' then new.table_id := null; else new.table_id := old.table_id; new.seat_no := old.seat_no; end if;
  end if;
  if new.rsvp = 'nie' or new.table_id is null then new.table_id := null; new.seat_no := null; return new; end if;
  if not exists (select 1 from wesele_stoly where id = new.table_id and wesele_id = new.wesele_id and new.seat_no between 1 and seats) then
    raise exception 'Nie ma takiego miejsca przy stole';
  end if;
  return new;
end $$;
create or replace trigger miejsce before insert or update on public.wesele_goscie for each row execute function public.wesele_goscie_miejsce();
-- mniej krzeseł: goście z usuniętych miejsc wracają na listę
create or replace function public.wesele_stoly_krzesla() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.seats < old.seats then update wesele_goscie set table_id = null, seat_no = null where table_id = new.id and seat_no > new.seats; end if;
  return null;
end $$;
create or replace trigger krzesla after update on public.wesele_stoly for each row execute function public.wesele_stoly_krzesla();

-- sadzanie: jedna osoba (zamiana, gdy miejsce zajęte) albo całe zaproszenie na wolne miejsca; bez stołu = zdejmij
create or replace function public.wesele_posadz(p_guests uuid[], p_table uuid, p_seat int) returns setof public.wesele_goscie
language plpgsql security definer set search_path = public as $$
declare plan uuid; n int := cardinality(p_guests); t wesele_stoly%rowtype; g wesele_goscie%rowtype; inny uuid; s int; miejsca int[];
begin
  select wesele_id into plan from wesele_goscie where id = p_guests[1];
  if plan is null or not wesele_moje(plan) or n > 60 or (select count(*) from wesele_goscie where id = any(p_guests) and wesele_id = plan) <> n then raise exception 'Nie masz dostępu do tej zmiany'; end if;
  if p_table is null then
    update wesele_goscie set table_id = null, seat_no = null where id = any(p_guests);
    return query select * from wesele_goscie where id = any(p_guests); return;
  end if;
  select * into t from wesele_stoly where id = p_table and wesele_id = plan for update;
  if t.id is null then raise exception 'Nie ma takiego stołu'; end if;
  if n = 1 then
    select * into g from wesele_goscie where id = p_guests[1];
    s := coalesce(p_seat, (select i from generate_series(1, t.seats) i where not exists (select 1 from wesele_goscie where table_id = t.id and seat_no = i and id <> g.id) order by i limit 1));
    if s is null then raise exception 'Przy tym stole nie ma wolnych miejsc'; end if;
    select id into inny from wesele_goscie where table_id = t.id and seat_no = s and id <> g.id;
    update wesele_goscie set table_id = t.id, seat_no = s where id = g.id;
    if inny is not null then update wesele_goscie set table_id = g.table_id, seat_no = g.seat_no where id = inny; end if;
    return query select * from wesele_goscie where id in (g.id, inny); return;
  end if;
  update wesele_goscie set table_id = null, seat_no = null where id = any(p_guests);
  select array_agg(i order by (i - coalesce(p_seat, 1) + t.seats) % t.seats) into miejsca from generate_series(1, t.seats) i where not exists (select 1 from wesele_goscie where table_id = t.id and seat_no = i);
  if coalesce(cardinality(miejsca), 0) < n then raise exception 'Potrzeba % miejsc, a przy tym stole wolnych jest %', n, coalesce(cardinality(miejsca), 0); end if;
  for s in 1..n loop update wesele_goscie set table_id = t.id, seat_no = miejsca[s] where id = p_guests[s]; end loop;
  return query select * from wesele_goscie where id = any(p_guests);
end $$;

alter table public.wesele_stoly enable row level security;
do $$ begin create policy wesele_all on public.wesele_stoly for all to authenticated using (public.wesele_moje(wesele_id)) with check (public.wesele_moje(wesele_id)); exception when duplicate_object then null; end $$;
create index if not exists wesele_stoly_w on public.wesele_stoly (wesele_id);
revoke all on public.wesele_stoly from anon;
grant select, insert, update, delete on public.wesele_stoly to authenticated;
revoke execute on function public.wesele_goscie_miejsce(), public.wesele_stoly_krzesla(), public.wesele_posadz(uuid[], uuid, int) from public, anon;
grant execute on function public.wesele_posadz(uuid[], uuid, int) to authenticated;
do $$ begin alter publication supabase_realtime add table public.wesele_stoly; exception when others then null; end $$;
notify pgrst, 'reload schema';
