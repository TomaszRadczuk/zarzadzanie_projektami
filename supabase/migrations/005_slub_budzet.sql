-- Budżet ślubu z blokadą pozycji po podjęciu decyzji. Widzą go tylko osoby z prawem edycji.
alter table public.wesele add column if not exists budget numeric(12,2) check (budget >= 0);
create table if not exists public.wesele_budzet (
  id uuid primary key default gen_random_uuid(),
  wesele_id uuid not null references public.wesele on delete cascade,
  name text not null, category text not null default '',
  amount numeric(12,2) check (amount >= 0), per_person boolean not null default false,
  paid numeric(12,2) not null default 0 check (paid >= 0),
  locked boolean not null default false,
  proposal_id uuid references public.wesele_propozycje on delete set null,
  notes text not null default '', created_at timestamptz not null default now(),
  check (not locked or amount is not null)
);
-- zablokowana pozycja: można tylko dopisać wpłaty albo ją odblokować
create or replace function public.wesele_budzet_blokada() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    if old.locked and exists (select 1 from wesele where id = old.wesele_id) then raise exception 'Ta pozycja jest zablokowana. Najpierw ją odblokuj.'; end if;
    return old;
  end if;
  if old.locked and new.locked and ((new.name, new.category, new.amount, new.per_person, new.notes) is distinct from (old.name, old.category, old.amount, old.per_person, old.notes)
     or (new.proposal_id is distinct from old.proposal_id and new.proposal_id is not null)) then
    raise exception 'Ta pozycja jest zablokowana. Najpierw ją odblokuj.';
  end if;
  return new;
end $$;
drop trigger if exists blokada on public.wesele_budzet;
create trigger blokada before update or delete on public.wesele_budzet for each row execute function public.wesele_budzet_blokada();
revoke execute on function public.wesele_budzet_blokada() from public, anon, authenticated;
alter table public.wesele_budzet enable row level security;
drop policy if exists wesele_all on public.wesele_budzet;
create policy wesele_all on public.wesele_budzet for all to authenticated using (public.wesele_moje(wesele_id)) with check (public.wesele_moje(wesele_id));
create index if not exists wesele_budzet_w on public.wesele_budzet (wesele_id);
revoke all on public.wesele_budzet from anon;
grant select, insert, update, delete on public.wesele_budzet to authenticated;
do $$ begin alter publication supabase_realtime add table public.wesele_budzet; exception when others then null; end $$;
notify pgrst, 'reload schema';
