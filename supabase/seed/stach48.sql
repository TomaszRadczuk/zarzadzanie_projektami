-- Projekt Stachiewicza 48: piętra, mieszkania M1–M31 i aneks kuchenny w każdym.
-- Uruchom po 001_schema.sql. Bezpieczny do ponownego uruchomienia (pomija istniejące).

insert into public.projects (id, name, client, address) values ('5a480000-0000-4000-8000-000000000048', 'Stachiewicza 48', 'Dominik Zimnoch', 'ul. Stachiewicza 48, Kraków') on conflict (id) do nothing;

insert into public.floors (id, project_id, name, sort, plan_url) values ('5a480000-0000-4000-8000-0000000f0001', '5a480000-0000-4000-8000-000000000048', 'Piętro 1', 1, 'plans/stach48/pietro1.jpg') on conflict (id) do nothing;
insert into public.units (id, floor_id, code, x, y, sort) values ('5a480000-0000-4000-8000-0000000a0001', '5a480000-0000-4000-8000-0000000f0001', 'M1', 33.9, 41.4, 1) on conflict (id) do nothing;
insert into public.units (id, floor_id, code, x, y, sort) values ('5a480000-0000-4000-8000-0000000a0002', '5a480000-0000-4000-8000-0000000f0001', 'M2', 19.3, 34.8, 2) on conflict (id) do nothing;
insert into public.units (id, floor_id, code, x, y, sort) values ('5a480000-0000-4000-8000-0000000a0003', '5a480000-0000-4000-8000-0000000f0001', 'M3', 20.4, 30.6, 3) on conflict (id) do nothing;
insert into public.units (id, floor_id, code, x, y, sort) values ('5a480000-0000-4000-8000-0000000a0004', '5a480000-0000-4000-8000-0000000f0001', 'M4', 30.9, 31.8, 4) on conflict (id) do nothing;
insert into public.units (id, floor_id, code, x, y, sort) values ('5a480000-0000-4000-8000-0000000a0005', '5a480000-0000-4000-8000-0000000f0001', 'M5', 38.7, 37.9, 5) on conflict (id) do nothing;
insert into public.units (id, floor_id, code, x, y, sort) values ('5a480000-0000-4000-8000-0000000a0006', '5a480000-0000-4000-8000-0000000f0001', 'M6', 66.2, 42.5, 6) on conflict (id) do nothing;
insert into public.units (id, floor_id, code, x, y, sort) values ('5a480000-0000-4000-8000-0000000a0007', '5a480000-0000-4000-8000-0000000f0001', 'M7', 76.1, 56.6, 7) on conflict (id) do nothing;
insert into public.units (id, floor_id, code, x, y, sort) values ('5a480000-0000-4000-8000-0000000a0008', '5a480000-0000-4000-8000-0000000f0001', 'M8', 79.2, 78.6, 8) on conflict (id) do nothing;
insert into public.units (id, floor_id, code, x, y, sort) values ('5a480000-0000-4000-8000-0000000a0009', '5a480000-0000-4000-8000-0000000f0001', 'M9', 56, 89.5, 9) on conflict (id) do nothing;
insert into public.units (id, floor_id, code, x, y, sort) values ('5a480000-0000-4000-8000-0000000a0010', '5a480000-0000-4000-8000-0000000f0001', 'M10', 51, 70.5, 10) on conflict (id) do nothing;
insert into public.floors (id, project_id, name, sort, plan_url) values ('5a480000-0000-4000-8000-0000000f0002', '5a480000-0000-4000-8000-000000000048', 'Piętro 2', 2, 'plans/stach48/pietro2.jpg') on conflict (id) do nothing;
insert into public.units (id, floor_id, code, x, y, sort) values ('5a480000-0000-4000-8000-0000000a0011', '5a480000-0000-4000-8000-0000000f0002', 'M11', 37.3, 39.9, 11) on conflict (id) do nothing;
insert into public.units (id, floor_id, code, x, y, sort) values ('5a480000-0000-4000-8000-0000000a0012', '5a480000-0000-4000-8000-0000000f0002', 'M12', 24.0, 32.2, 12) on conflict (id) do nothing;
insert into public.units (id, floor_id, code, x, y, sort) values ('5a480000-0000-4000-8000-0000000a0013', '5a480000-0000-4000-8000-0000000f0002', 'M13', 33.9, 30.2, 13) on conflict (id) do nothing;
insert into public.units (id, floor_id, code, x, y, sort) values ('5a480000-0000-4000-8000-0000000a0014', '5a480000-0000-4000-8000-0000000f0002', 'M14', 41.7, 36.1, 14) on conflict (id) do nothing;
insert into public.units (id, floor_id, code, x, y, sort) values ('5a480000-0000-4000-8000-0000000a0015', '5a480000-0000-4000-8000-0000000f0002', 'M15', 61.1, 54.2, 15) on conflict (id) do nothing;
insert into public.units (id, floor_id, code, x, y, sort) values ('5a480000-0000-4000-8000-0000000a0016', '5a480000-0000-4000-8000-0000000f0002', 'M16', 66.0, 58.3, 16) on conflict (id) do nothing;
insert into public.units (id, floor_id, code, x, y, sort) values ('5a480000-0000-4000-8000-0000000a0017', '5a480000-0000-4000-8000-0000000f0002', 'M17', 70.1, 71.7, 17) on conflict (id) do nothing;
insert into public.units (id, floor_id, code, x, y, sort) values ('5a480000-0000-4000-8000-0000000a0018', '5a480000-0000-4000-8000-0000000f0002', 'M18', 66.0, 75.0, 18) on conflict (id) do nothing;
insert into public.units (id, floor_id, code, x, y, sort) values ('5a480000-0000-4000-8000-0000000a0019', '5a480000-0000-4000-8000-0000000f0002', 'M19', 57.4, 57.1, 19) on conflict (id) do nothing;
insert into public.floors (id, project_id, name, sort, plan_url) values ('5a480000-0000-4000-8000-0000000f0003', '5a480000-0000-4000-8000-000000000048', 'Piętro 3', 3, 'plans/stach48/pietro3.jpg') on conflict (id) do nothing;
insert into public.units (id, floor_id, code, x, y, sort) values ('5a480000-0000-4000-8000-0000000a0020', '5a480000-0000-4000-8000-0000000f0003', 'M20', 37.3, 40.6, 20) on conflict (id) do nothing;
insert into public.units (id, floor_id, code, x, y, sort) values ('5a480000-0000-4000-8000-0000000a0021', '5a480000-0000-4000-8000-0000000f0003', 'M21', 23.1, 33.7, 21) on conflict (id) do nothing;
insert into public.units (id, floor_id, code, x, y, sort) values ('5a480000-0000-4000-8000-0000000a0022', '5a480000-0000-4000-8000-0000000f0003', 'M22', 24.2, 30.0, 22) on conflict (id) do nothing;
insert into public.units (id, floor_id, code, x, y, sort) values ('5a480000-0000-4000-8000-0000000a0023', '5a480000-0000-4000-8000-0000000f0003', 'M23', 34.0, 30.9, 23) on conflict (id) do nothing;
insert into public.units (id, floor_id, code, x, y, sort) values ('5a480000-0000-4000-8000-0000000a0024', '5a480000-0000-4000-8000-0000000f0003', 'M24', 41.3, 36.7, 24) on conflict (id) do nothing;
insert into public.units (id, floor_id, code, x, y, sort) values ('5a480000-0000-4000-8000-0000000a0025', '5a480000-0000-4000-8000-0000000f0003', 'M25', 61.0, 54.3, 25) on conflict (id) do nothing;
insert into public.units (id, floor_id, code, x, y, sort) values ('5a480000-0000-4000-8000-0000000a0026', '5a480000-0000-4000-8000-0000000f0003', 'M26', 66.1, 58.8, 26) on conflict (id) do nothing;
insert into public.units (id, floor_id, code, x, y, sort) values ('5a480000-0000-4000-8000-0000000a0027', '5a480000-0000-4000-8000-0000000f0003', 'M27', 69.9, 71.9, 27) on conflict (id) do nothing;
insert into public.units (id, floor_id, code, x, y, sort) values ('5a480000-0000-4000-8000-0000000a0028', '5a480000-0000-4000-8000-0000000f0003', 'M28', 66.8, 75.4, 28) on conflict (id) do nothing;
insert into public.units (id, floor_id, code, x, y, sort) values ('5a480000-0000-4000-8000-0000000a0029', '5a480000-0000-4000-8000-0000000f0003', 'M29', 57.5, 57.6, 29) on conflict (id) do nothing;
insert into public.floors (id, project_id, name, sort, plan_url) values ('5a480000-0000-4000-8000-0000000f0004', '5a480000-0000-4000-8000-000000000048', 'Piętro 4', 4, 'plans/stach48/pietro4.jpg') on conflict (id) do nothing;
insert into public.units (id, floor_id, code, x, y, sort) values ('5a480000-0000-4000-8000-0000000a0030', '5a480000-0000-4000-8000-0000000f0004', 'M30', 44.1, 55.4, 30) on conflict (id) do nothing;
insert into public.units (id, floor_id, code, x, y, sort) values ('5a480000-0000-4000-8000-0000000a0031', '5a480000-0000-4000-8000-0000000f0004', 'M31', 44.8, 48.6, 31) on conflict (id) do nothing;

-- Szablony zadań: aneks kuchenny (domyślny) i szafa ubraniowa
update public.projects set
  task_template = array['Zamówione','Dostarczone','Zmontowane','Zakup AGD','Podłączenie AGD','Regulacja','Cokoły','Uchwyty',
                        'Podłączenie elektryczne','Podłączenie hydrauliczne','Oświetlenie','Silikon','Listwy'],
  item_templates = '{"Szafa ubraniowa": ["Rozkrój","Montaż","Instalacja","Regulacja","Lustro"]}'::jsonb
where id = '5a480000-0000-4000-8000-000000000048';

-- Aneks kuchenny w każdym mieszkaniu (zadania dodają się same z szablonu projektu)
insert into public.items (unit_id, name) select u.id, 'Aneks kuchenny' from public.units u where u.project_id = '5a480000-0000-4000-8000-000000000048' and not exists (select 1 from public.items i where i.unit_id = u.id and i.name = 'Aneks kuchenny');

-- Szafa ubraniowa w każdym mieszkaniu
insert into public.items (unit_id, name, sort) select u.id, 'Szafa ubraniowa', 1 from public.units u where u.project_id = '5a480000-0000-4000-8000-000000000048' and not exists (select 1 from public.items i where i.unit_id = u.id and i.name = 'Szafa ubraniowa');
