-- Szezonokon átívelő játékos-azonosító (persons) és az új bajnokság indítása.
--
-- A players tábla továbbra is egy-egy ligabeli nevezést jelent (szezononként
-- új sor), így a régi eredmények és tabellák változatlanok maradnak. Minden
-- nevezés egy persons sorhoz kapcsolódik; a játékos-adatlap ezen keresztül
-- gyűjti össze egy ember összes szezonját. Az azonos nevű, de különböző
-- embereket a saját azonosítójuk (pl. nagy-zoltan, nagy-zoltan-2) és az
-- adminban látható megjegyzés különbözteti meg.
--
-- A migráció többször is lefuttatható.

create or replace function public.person_slug(p_name text)
returns text
language sql
immutable
as $$
  select coalesce(
    nullif(
      btrim(
        regexp_replace(
          translate(lower(btrim(coalesce(p_name, ''))),
            'áàâäãéèêëíìîïóòôöõőúùûüűçñ',
            'aaaaaeeeeiiiiooooooouuuuucn'),
          '[^a-z0-9]+', '-', 'g'),
        '-'),
      ''),
    'jatekos');
$$;

create table if not exists public.persons (
  id text primary key,
  name text not null,
  -- Csak az adminban látszik: születési év, lakóhely, bármi, ami az azonos
  -- nevűeket megkülönbözteti.
  note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists set_persons_updated_at on public.persons;
create trigger set_persons_updated_at
before update on public.persons
for each row
execute function public.touch_updated_at();

alter table public.players
  add column if not exists person_id text references public.persons(id) on delete set null;

create index if not exists players_person_idx on public.players (person_id);

alter table public.persons enable row level security;

drop policy if exists "Authenticated manage persons" on public.persons;
create policy "Authenticated manage persons"
on public.persons
for all
to authenticated
using (true)
with check (true);

-- A nyilvános oldal a megjegyzést nem látja.
create or replace view public.public_persons as
select id, name
from public.persons;

revoke all on table public.public_persons from anon, authenticated;
grant select on table public.public_persons to anon, authenticated;
grant select, insert, update, delete on public.persons to authenticated;
grant delete on public.seasons to authenticated;

-- Append-only bővítés (lásd 20260701_000015): a person_id a nézet végére kerül.
create or replace view public.public_players as
select
  id,
  league_id,
  name,
  source_sheet_name,
  header_cell,
  row_cell,
  order_index,
  active,
  created_at,
  updated_at,
  person_id
from public.players;

-- Kezdeti összerendelés a meglévő nevezésekből. Az azonos (javított) név
-- ugyanahhoz a személyhez kerül. Javítások:
--   * a 15. ligai „Némeh Balázs” elírás a 16. ligai „Németh Balázs”;
--   * a 15. liga E ligájának „Nagy Zoltán”-ja a 16. liga E ligájának
--     „Nagy Zoltán2”-je (a 16. liga D „Nagy Zoltán1” másik játékos).
drop table if exists pg_temp.entry_person_names;
create temporary table entry_person_names as
select
  p.id as player_id,
  case
    when p.league_id = 'league-e' and btrim(p.name) = 'Nagy Zoltán' then 'Nagy Zoltán2'
    when btrim(p.name) = 'Némeh Balázs' then 'Németh Balázs'
    else btrim(p.name)
  end as person_name
from public.players p
where p.active
  and p.person_id is null;

insert into public.persons (id, name)
select distinct public.person_slug(person_name), person_name
from entry_person_names
on conflict (id) do nothing;

update public.players p
set person_id = public.person_slug(e.person_name)
from entry_person_names e
where e.player_id = p.id
  and exists (select 1 from public.persons s where s.id = public.person_slug(e.person_name));

drop table entry_person_names;

-- Egy szezon aktuálissá tétele: a többi szezon ligái lezárulnak, az
-- eredménybeküldés az új ligákban nyílik meg.
create or replace function public.admin_activate_season(p_season_id text)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
begin
  if auth.role() is distinct from 'authenticated' then
    raise exception 'admin login required';
  end if;

  if not exists (select 1 from public.seasons where id = p_season_id) then
    raise exception 'season % not found', p_season_id;
  end if;

  update public.leagues set is_active = false where season_id <> p_season_id and is_active;
  update public.seasons set is_current = false where id <> p_season_id and is_current;
  update public.seasons set is_current = true where id = p_season_id;
  update public.leagues set is_active = true where season_id = p_season_id;
end;
$$;

-- Új bajnokság létrehozása egyetlen tranzakcióban: szezon, ligák, új
-- személyek, nevezések és teljes sorsolás. Ha bármelyik lépés hibás,
-- semmi sem kerül be.
create or replace function public.admin_create_season(p_payload jsonb)
returns text
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_season_id text := p_payload->'season'->>'id';
begin
  if auth.role() is distinct from 'authenticated' then
    raise exception 'admin login required';
  end if;

  if v_season_id is null or btrim(v_season_id) = '' then
    raise exception 'season id is required';
  end if;

  if exists (select 1 from public.seasons where id = v_season_id) then
    raise exception 'A(z) % szezon már létezik.', v_season_id;
  end if;

  insert into public.seasons (id, slug, name, starts_at, is_current)
  values (
    v_season_id,
    p_payload->'season'->>'slug',
    p_payload->'season'->>'name',
    nullif(p_payload->'season'->>'starts_at', '')::date,
    false
  );

  insert into public.persons (id, name, note)
  select x.id, btrim(x.name), coalesce(x.note, '')
  from jsonb_to_recordset(coalesce(p_payload->'persons', '[]'::jsonb))
    as x(id text, name text, note text);

  insert into public.leagues (
    id, season_id, slug, name, sheet_name, class_label,
    display_order, player_count, rules, is_active
  )
  select
    x.id, v_season_id, x.slug, x.name, x.name, x.class_label,
    x.display_order, x.player_count, coalesce(x.rules, ''), false
  from jsonb_to_recordset(p_payload->'leagues')
    as x(id text, slug text, name text, class_label text, display_order integer, player_count integer, rules text);

  insert into public.players (id, league_id, name, source_sheet_name, order_index, active, person_id)
  select x.id, x.league_id, btrim(x.name), l.name, x.order_index, true, x.person_id
  from jsonb_to_recordset(p_payload->'players')
    as x(id text, league_id text, name text, order_index integer, person_id text)
  join public.leagues l on l.id = x.league_id and l.season_id = v_season_id;

  insert into public.matches (id, league_id, player1_id, player2_id, round_number, status, submission_type)
  select x.id, x.league_id, x.player1_id, x.player2_id, x.round_number, 'planned', 'planned'
  from jsonb_to_recordset(coalesce(p_payload->'matches', '[]'::jsonb))
    as x(id text, league_id text, player1_id text, player2_id text, round_number integer);

  if coalesce((p_payload->>'activate')::boolean, false) then
    perform public.admin_activate_season(v_season_id);
  end if;

  return v_season_id;
end;
$$;

-- Elrontott, még el nem kezdett szezon törlése (pl. újrasorsoláshoz).
create or replace function public.admin_delete_draft_season(p_season_id text)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_created_at timestamptz;
begin
  if auth.role() is distinct from 'authenticated' then
    raise exception 'admin login required';
  end if;

  select created_at into v_created_at from public.seasons where id = p_season_id;
  if not found then
    raise exception 'season % not found', p_season_id;
  end if;

  if exists (select 1 from public.seasons where id = p_season_id and is_current) then
    raise exception 'Az aktuális szezon nem törölhető.';
  end if;

  if exists (
    select 1 from public.matches m
    join public.leagues l on l.id = m.league_id
    where l.season_id = p_season_id and m.status <> 'planned'
  ) or exists (
    select 1 from public.results r
    join public.leagues l on l.id = r.league_id
    where l.season_id = p_season_id
  ) then
    raise exception 'Ebben a szezonban már van eredmény, ezért nem törölhető.';
  end if;

  delete from public.leagues where season_id = p_season_id;
  delete from public.seasons where id = p_season_id;

  -- A szezonnal együtt létrehozott, máshol nem szereplő személyek törlése.
  delete from public.persons s
  where s.created_at >= v_created_at
    and not exists (select 1 from public.players p where p.person_id = s.id);
end;
$$;

-- Két személy összevonása (pl. elírás vagy utólag kiderült azonosság).
create or replace function public.admin_merge_persons(p_source_id text, p_target_id text)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
begin
  if auth.role() is distinct from 'authenticated' then
    raise exception 'admin login required';
  end if;

  if p_source_id = p_target_id then
    raise exception 'A két személy ugyanaz.';
  end if;

  if not exists (select 1 from public.persons where id = p_target_id) then
    raise exception 'person % not found', p_target_id;
  end if;

  update public.players set person_id = p_target_id where person_id = p_source_id;
  delete from public.persons where id = p_source_id;
end;
$$;

revoke all on function public.admin_activate_season(text) from public, anon;
revoke all on function public.admin_create_season(jsonb) from public, anon;
revoke all on function public.admin_delete_draft_season(text) from public, anon;
revoke all on function public.admin_merge_persons(text, text) from public, anon;
grant execute on function public.admin_activate_season(text) to authenticated;
grant execute on function public.admin_create_season(jsonb) to authenticated;
grant execute on function public.admin_delete_draft_season(text) to authenticated;
grant execute on function public.admin_merge_persons(text, text) to authenticated;

-- Ellenőrzés:
-- select p.name, p.league_id, p.person_id from public.players p where p.active order by p.person_id;
-- select * from public.persons order by id;
