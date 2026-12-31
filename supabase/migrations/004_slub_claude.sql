-- Złącze dla Claude: jedna funkcja, wpuszczana tajnym kluczem planu. Nie widzi projektów mebli i nic nie usuwa.
alter table public.wesele add column if not exists claude_token uuid not null default gen_random_uuid();

create or replace function public.wesele_claude(p_token uuid, p_op text, p_data jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  w wesele%rowtype; x jsonb; n int := 0; out jsonb := '[]'::jsonb; skipped jsonb := '[]'::jsonb; new_id uuid;
  g wesele_goscie%rowtype; p wesele_propozycje%rowtype; t wesele_terminy%rowtype;
  zakazane text[] := array['id','wesele_id','created_at','photo'];
begin
  select * into w from wesele where claude_token = p_token;
  if w.id is null then raise exception 'Ten adres złącza już nie działa'; end if;

  if p_op = 'plan' then
    return jsonb_build_object('nazwa', w.name, 'data_slubu', w.day, 'planowana_liczba_gosci', w.guests_plan, 'kategorie', w.categories,
      'goscie_na_liscie', (select count(*) from wesele_goscie where wesele_id = w.id),
      'propozycje', (select count(*) from wesele_propozycje where wesele_id = w.id),
      'terminy', (select count(*) from wesele_terminy where wesele_id = w.id));
  elsif p_op = 'goscie' then
    return coalesce((select jsonb_agg(to_jsonb(a) - array['wesele_id','created_at'] order by a.invite, a.created_at) from wesele_goscie a where wesele_id = w.id), '[]');
  elsif p_op = 'propozycje' then
    return coalesce((select jsonb_agg(to_jsonb(a) - array['wesele_id','created_at','photo'] order by a.category, a.name) from wesele_propozycje a where wesele_id = w.id), '[]');
  elsif p_op = 'terminy' then
    return coalesce((select jsonb_agg(to_jsonb(a) - array['wesele_id','created_at'] order by a.day, a.start) from wesele_terminy a where wesele_id = w.id), '[]');

  elsif p_op = 'dodaj_gosci' then
    if jsonb_typeof(p_data) <> 'array' or jsonb_array_length(p_data) not between 1 and 500 then raise exception 'Podaj od 1 do 500 gości naraz'; end if;
    for x in select * from jsonb_array_elements(p_data) loop
      if coalesce(trim(x->>'name'), '') = '' then raise exception 'Każdy gość musi mieć imię'; end if;
      if exists (select 1 from wesele_goscie where wesele_id = w.id and lower(trim(name)) = lower(trim(x->>'name'))) and not coalesce((x->>'duplicate_ok')::boolean, false) then
        skipped := skipped || to_jsonb(trim(x->>'name')); continue;
      end if;
      insert into wesele_goscie (wesele_id, name, invite, side, rsvp, child, lodging, transport, diet, contact, seat, notes)
      values (w.id, trim(x->>'name'), coalesce(x->>'invite',''), coalesce(x->>'side',''), coalesce(x->>'rsvp','lista'), coalesce((x->>'child')::boolean,false),
        coalesce((x->>'lodging')::boolean,false), coalesce((x->>'transport')::boolean,false), coalesce(x->>'diet',''), coalesce(x->>'contact',''), coalesce(x->>'seat',''), coalesce(x->>'notes',''));
      n := n + 1;
    end loop;
    return jsonb_build_object('dodano', n, 'pominieto_bo_juz_sa', skipped, 'razem_na_liscie', (select count(*) from wesele_goscie where wesele_id = w.id));

  elsif p_op = 'zmien_goscia' then
    select * into g from wesele_goscie where id = (p_data->>'id')::uuid and wesele_id = w.id;
    if g.id is null then raise exception 'Nie ma takiego gościa'; end if;
    g := jsonb_populate_record(g, jsonb_strip_nulls(p_data) - zakazane);
    if trim(g.name) = '' then raise exception 'Imię nie może być puste'; end if;
    update wesele_goscie set (name, invite, side, rsvp, child, lodging, transport, diet, contact, seat, notes) = (g.name, g.invite, g.side, g.rsvp, g.child, g.lodging, g.transport, g.diet, g.contact, g.seat, g.notes) where id = g.id;
    return to_jsonb(g) - array['wesele_id','created_at'];

  elsif p_op in ('dodaj_propozycje', 'zmien_propozycje') then
    if p_op = 'zmien_propozycje' then
      select * into p from wesele_propozycje where id = (p_data->>'id')::uuid and wesele_id = w.id;
      if p.id is null then raise exception 'Nie ma takiej propozycji'; end if;
    else
      p.status := 'pomysl'; p.place := ''; p.person := ''; p.phone := ''; p.email := ''; p.url := ''; p.per_person := false; p.free_dates := ''; p.photo := ''; p.notes := '';
    end if;
    p := jsonb_populate_record(p, jsonb_strip_nulls(p_data) - zakazane);
    if coalesce(trim(p.name), '') = '' then raise exception 'Podaj nazwę propozycji'; end if;
    if p.category is null or not (p.category = any(w.categories)) then raise exception 'Kategoria musi być jedną z: %', array_to_string(w.categories, ', '); end if;
    if p.url <> '' and p.url !~* '^https?://' then raise exception 'Adres strony musi zaczynać się od https://'; end if;
    if p.id is null then
      insert into wesele_propozycje (wesele_id, category, name, status, place, person, phone, email, url, price, per_person, capacity, free_dates, notes)
      values (w.id, p.category, p.name, p.status, p.place, p.person, p.phone, p.email, p.url, p.price, p.per_person, p.capacity, p.free_dates, p.notes) returning id into new_id;
      p.id := new_id;
    else
      update wesele_propozycje set (category, name, status, place, person, phone, email, url, price, per_person, capacity, free_dates, notes) = (p.category, p.name, p.status, p.place, p.person, p.phone, p.email, p.url, p.price, p.per_person, p.capacity, p.free_dates, p.notes) where id = p.id;
    end if;
    return to_jsonb(p) - array['wesele_id','created_at','photo'];

  elsif p_op in ('dodaj_termin', 'zmien_termin') then
    if p_op = 'zmien_termin' then
      select * into t from wesele_terminy where id = (p_data->>'id')::uuid and wesele_id = w.id;
      if t.id is null then raise exception 'Nie ma takiego terminu'; end if;
    else
      t.kind := 'spotkanie'; t.categories := '{}'; t.place := ''; t.notes := ''; t.done := false;
    end if;
    t := jsonb_populate_record(t, jsonb_strip_nulls(p_data) - zakazane);
    if coalesce(trim(t.title), '') = '' or t.day is null then raise exception 'Podaj nazwę i dzień terminu'; end if;
    if not (t.categories <@ w.categories) then raise exception 'Kategorie muszą być z listy: %', array_to_string(w.categories, ', '); end if;
    if t.proposal_id is not null and not exists (select 1 from wesele_propozycje where id = t.proposal_id and wesele_id = w.id) then raise exception 'Nie ma takiej propozycji'; end if;
    if t.id is null then
      insert into wesele_terminy (wesele_id, title, day, start, finish, kind, categories, proposal_id, place, notes, done)
      values (w.id, t.title, t.day, t.start, t.finish, t.kind, t.categories, t.proposal_id, t.place, t.notes, t.done) returning id into new_id;
      t.id := new_id;
    else
      update wesele_terminy set (title, day, start, finish, kind, categories, proposal_id, place, notes, done) = (t.title, t.day, t.start, t.finish, t.kind, t.categories, t.proposal_id, t.place, t.notes, t.done) where id = t.id;
    end if;
    return to_jsonb(t) - array['wesele_id','created_at'];
  end if;
  raise exception 'Nieznana operacja';
end $$;
revoke execute on function public.wesele_claude(uuid, text, jsonb) from public;
grant execute on function public.wesele_claude(uuid, text, jsonb) to anon, authenticated;
notify pgrst, 'reload schema';
