-- Kategorie przy terminach i rodzaj "targi". Uruchamiać po 002_slub.sql (na serwerze wykonane 31.12.2026).
alter table public.wesele_terminy add column if not exists categories text[] not null default '{}';
alter table public.wesele_terminy drop constraint if exists wesele_terminy_kind_check;
alter table public.wesele_terminy add constraint wesele_terminy_kind_check check (kind in ('spotkanie','targi','zadanie','platnosc','inne'));
grant select (categories) on public.wesele_terminy to anon;
create or replace function public.wesele_kalendarz(p_token uuid) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('name', w.name, 'day', w.day, 'id', w.id, 'events', coalesce((
    select json_agg(json_build_object('id', t.id, 'title', t.title, 'day', t.day, 'kind', t.kind, 'notes', t.notes,
      'categories', array_to_string(t.categories, ', '),
      'place', coalesce(nullif(t.place, ''), p.place, ''), 'proposal', p.name, 'phone', p.phone,
      'start', (t.day + t.start) at time zone 'Europe/Warsaw',
      'finish', (t.day + t.finish) at time zone 'Europe/Warsaw') order by t.day, t.start)
    from wesele_terminy t left join wesele_propozycje p on p.id = t.proposal_id and p.wesele_id = w.id
    where t.wesele_id = w.id), '[]'::json))
  from wesele w where w.ics_token = p_token
$$;
notify pgrst, 'reload schema';
