-- Piramis ranglista (kihívásos rendszer).
--
-- * pyramid_players: az aktuális állás (1 = csúcs). A sorok: 1 | 2-3 | 4-6 |
--   7-10 | ... Egy játékos kihívhatja a szám szerinti előzőt, vagy a felette
--   lévő sorból azt, akinek a „négyzete érinti” (lásd pyramid_can_challenge).
-- * pyramid_matches: a beküldött kihívásos meccsek. Bárki beküldheti, az admin
--   jóváhagyja; ha a kihívó nyert, a két játékos helyet cserél.
-- * A kihívás maga a Viber-csoportban megy. Ha a kihívott 2 héten belül nem
--   áll ki, „játék nélküli” győzelemként (3:0, is_walkover) küldhető be.
-- Előfeltétel: 000019 (persons) és 000020 (photo_submissions).
--
-- A migráció többször is lefuttatható; a kezdő állás csak üres táblába kerül.

create table if not exists public.pyramid_players (
  person_id text primary key references public.persons(id) on delete restrict,
  position integer not null check (position > 0),
  display_name text not null,
  joined_at date not null default current_date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint pyramid_players_position_key unique (position) deferrable initially immediate
);

drop trigger if exists set_pyramid_players_updated_at on public.pyramid_players;
create trigger set_pyramid_players_updated_at
before update on public.pyramid_players
for each row
execute function public.touch_updated_at();

create table if not exists public.pyramid_matches (
  id uuid primary key default gen_random_uuid(),
  challenger_person_id text not null references public.persons(id) on delete restrict,
  defender_person_id text not null references public.persons(id) on delete restrict,
  challenger_position integer not null,
  defender_position integer not null,
  challenger_sets integer not null check (challenger_sets between 0 and 3),
  defender_sets integer not null check (defender_sets between 0 and 3),
  is_walkover boolean not null default false,
  played_on date,
  submitter_name text not null default '',
  comment text not null default '',
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  swapped boolean not null default false,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  constraint pyramid_matches_distinct_players check (challenger_person_id <> defender_person_id),
  constraint pyramid_matches_one_winner check ((challenger_sets = 3) <> (defender_sets = 3))
);

create index if not exists pyramid_matches_status_idx on public.pyramid_matches (status, created_at);
create index if not exists pyramid_matches_challenger_idx on public.pyramid_matches (challenger_person_id);
create index if not exists pyramid_matches_defender_idx on public.pyramid_matches (defender_person_id);

alter table public.pyramid_players enable row level security;
alter table public.pyramid_matches enable row level security;

drop policy if exists "Authenticated manage pyramid players" on public.pyramid_players;
create policy "Authenticated manage pyramid players"
on public.pyramid_players for all to authenticated using (true) with check (true);

drop policy if exists "Authenticated manage pyramid matches" on public.pyramid_matches;
create policy "Authenticated manage pyramid matches"
on public.pyramid_matches for all to authenticated using (true) with check (true);

revoke all on table public.pyramid_players from anon;
revoke all on table public.pyramid_matches from anon;
grant select, insert, update, delete on table public.pyramid_players to authenticated;
grant select, insert, update, delete on table public.pyramid_matches to authenticated;

-- Nyilvános nézetek: a beküldő neve és a megjegyzés csak az adminban látszik.
create or replace view public.public_pyramid as
select person_id, position, display_name, joined_at, updated_at
from public.pyramid_players;

create or replace view public.public_pyramid_matches as
select
  id,
  challenger_person_id,
  defender_person_id,
  challenger_position,
  defender_position,
  challenger_sets,
  defender_sets,
  is_walkover,
  played_on,
  status,
  swapped,
  created_at,
  reviewed_at
from public.pyramid_matches
where status in ('pending', 'approved');

revoke all on table public.public_pyramid from anon, authenticated;
revoke all on table public.public_pyramid_matches from anon, authenticated;
grant select on table public.public_pyramid to anon, authenticated;
grant select on table public.public_pyramid_matches to anon, authenticated;

-- Kihívási szabály. A p. hely a(z) r. sor i. (0-tól) helye; kihívható a p-1.,
-- és a felette lévő sor i-1. és i. helye (akit a négyzete érint).
-- Példa: 8 → 7, 4, 5. Ugyanez a src/lib/pyramid.ts-ben.
create or replace function public.pyramid_can_challenge(p_challenger integer, p_defender integer)
returns boolean
language plpgsql
immutable
as $$
declare
  r integer := 1;
  i integer;
  above_start integer;
begin
  if p_challenger is null or p_defender is null or p_challenger <= 1 or p_defender < 1 or p_defender >= p_challenger then
    return false;
  end if;
  if p_defender = p_challenger - 1 then
    return true;
  end if;
  while r * (r + 1) / 2 < p_challenger loop
    r := r + 1;
  end loop;
  i := p_challenger - (r - 1) * r / 2 - 1;
  above_start := (r - 2) * (r - 1) / 2 + 1;
  return (i >= 1 and p_defender = above_start + i - 1)
      or (i <= r - 2 and p_defender = above_start + i);
end;
$$;

grant execute on function public.pyramid_can_challenge(integer, integer) to anon, authenticated;

-- Eredmény beküldése (bárki). Jóváhagyásra vár, a helycsere az admin
-- jóváhagyásakor történik.
create or replace function public.submit_pyramid_match(
  p_challenger_person_id text,
  p_defender_person_id text,
  p_challenger_sets integer,
  p_defender_sets integer,
  p_is_walkover boolean,
  p_played_on date,
  p_submitter_name text,
  p_comment text default ''
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_challenger_pos integer;
  v_defender_pos integer;
  v_home integer := p_challenger_sets;
  v_away integer := p_defender_sets;
  v_id uuid;
begin
  select position into v_challenger_pos from public.pyramid_players where person_id = p_challenger_person_id;
  if not found then
    raise exception 'A kihívó nincs a piramisban.';
  end if;

  select position into v_defender_pos from public.pyramid_players where person_id = p_defender_person_id;
  if not found then
    raise exception 'A kihívott játékos nincs a piramisban.';
  end if;

  if not public.pyramid_can_challenge(v_challenger_pos, v_defender_pos) then
    raise exception 'A(z) %. helyen álló játékos nem hívhatja ki a(z) %. helyen állót.', v_challenger_pos, v_defender_pos;
  end if;

  if coalesce(p_is_walkover, false) then
    v_home := 3;
    v_away := 0;
  elsif v_home is null or v_away is null
     or not ((v_home = 3 and v_away between 0 and 2) or (v_away = 3 and v_home between 0 and 2)) then
    raise exception 'Érvénytelen eredmény: 3 nyert szettig tart a meccs (pl. 3:1).';
  end if;

  if p_played_on is not null and (p_played_on > current_date + 1 or p_played_on < current_date - 120) then
    raise exception 'Érvénytelen dátum.';
  end if;

  if length(btrim(coalesce(p_submitter_name, ''))) < 2 then
    raise exception 'Add meg a neved.';
  end if;

  if exists (
    select 1 from public.pyramid_matches
    where status = 'pending'
      and challenger_person_id = p_challenger_person_id
      and defender_person_id = p_defender_person_id
  ) then
    raise exception 'Ennek a kihívásnak az eredménye már jóváhagyásra vár.';
  end if;

  if (select count(*) from public.pyramid_matches where status = 'pending') >= 30 then
    raise exception 'Most túl sok eredmény vár jóváhagyásra. Próbáld újra később.';
  end if;

  insert into public.pyramid_matches (
    challenger_person_id, defender_person_id, challenger_position, defender_position,
    challenger_sets, defender_sets, is_walkover, played_on, submitter_name, comment
  )
  values (
    p_challenger_person_id, p_defender_person_id, v_challenger_pos, v_defender_pos,
    v_home, v_away, coalesce(p_is_walkover, false), p_played_on,
    left(btrim(p_submitter_name), 80), left(btrim(coalesce(p_comment, '')), 500)
  )
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.submit_pyramid_match(text, text, integer, integer, boolean, date, text, text) from public;
grant execute on function public.submit_pyramid_match(text, text, integer, integer, boolean, date, text, text) to anon, authenticated;

-- Admin döntés. Jóváhagyáskor, ha a kihívó nyert és most is hátrébb áll,
-- a két játékos helyet cserél (a győztes kerül a jobb pozícióba).
create or replace function public.admin_review_pyramid_match(p_match_id uuid, p_approve boolean)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_match public.pyramid_matches;
  v_challenger_pos integer;
  v_defender_pos integer;
  v_swapped boolean := false;
begin
  if auth.role() is distinct from 'authenticated' then
    raise exception 'admin login required';
  end if;

  select * into v_match from public.pyramid_matches where id = p_match_id and status = 'pending' for update;
  if not found then
    raise exception 'Ez az eredmény már el van bírálva.';
  end if;

  if p_approve and v_match.challenger_sets = 3 then
    select position into v_challenger_pos from public.pyramid_players where person_id = v_match.challenger_person_id for update;
    select position into v_defender_pos from public.pyramid_players where person_id = v_match.defender_person_id for update;
    if v_challenger_pos is not null and v_defender_pos is not null and v_challenger_pos > v_defender_pos then
      set constraints public.pyramid_players_position_key deferred;
      update public.pyramid_players set position = v_defender_pos where person_id = v_match.challenger_person_id;
      update public.pyramid_players set position = v_challenger_pos where person_id = v_match.defender_person_id;
      v_swapped := true;
    end if;
  end if;

  update public.pyramid_matches
  set status = case when p_approve then 'approved' else 'rejected' end,
      swapped = v_swapped,
      reviewed_at = now()
  where id = p_match_id;
end;
$$;

revoke all on function public.admin_review_pyramid_match(uuid, boolean) from public, anon;
grant execute on function public.admin_review_pyramid_match(uuid, boolean) to authenticated;

-- A teljes állás mentése az admin szerkesztőből (sorrend, új belépők,
-- kilépők) egy tranzakcióban. p_persons: az új személyek.
create or replace function public.admin_save_pyramid(p_entries jsonb, p_persons jsonb default '[]'::jsonb)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_count integer;
  v_positions integer;
  v_people integer;
  v_min integer;
  v_max integer;
  v_blank integer;
begin
  if auth.role() is distinct from 'authenticated' then
    raise exception 'admin login required';
  end if;

  select count(*), count(distinct x.position), count(distinct x.person_id), min(x.position), max(x.position),
         count(*) filter (where x.display_name is null or btrim(x.display_name) = '')
  into v_count, v_positions, v_people, v_min, v_max, v_blank
  from jsonb_to_recordset(coalesce(p_entries, '[]'::jsonb)) as x(person_id text, position integer, display_name text);

  if v_count > 0 and (v_positions <> v_count or v_people <> v_count or v_min <> 1 or v_max <> v_count or v_blank > 0) then
    raise exception 'Hibás piramis-sorrend: a helyek 1-től folyamatosan kell kövessék egymást, mindenki egyszer szerepelhet.';
  end if;

  insert into public.persons (id, name, note)
  select x.id, btrim(x.name), coalesce(x.note, '')
  from jsonb_to_recordset(coalesce(p_persons, '[]'::jsonb)) as x(id text, name text, note text)
  on conflict (id) do nothing;

  set constraints public.pyramid_players_position_key deferred;

  delete from public.pyramid_players p
  where not exists (
    select 1 from jsonb_to_recordset(coalesce(p_entries, '[]'::jsonb)) as x(person_id text)
    where x.person_id = p.person_id
  );

  insert into public.pyramid_players (person_id, position, display_name)
  select x.person_id, x.position, btrim(x.display_name)
  from jsonb_to_recordset(coalesce(p_entries, '[]'::jsonb)) as x(person_id text, position integer, display_name text)
  on conflict (person_id) do update
  set position = excluded.position,
      display_name = excluded.display_name
  where (public.pyramid_players.position, public.pyramid_players.display_name)
    is distinct from (excluded.position, excluded.display_name);
end;
$$;

revoke all on function public.admin_save_pyramid(jsonb, jsonb) from public, anon;
grant execute on function public.admin_save_pyramid(jsonb, jsonb) to authenticated;

-- Összevonásnál a piramis-hely, a piramis-meccsek, a beküldött képek és a
-- kép is átkerül a megmaradó személyhez.
create or replace function public.admin_merge_persons(p_source_id text, p_target_id text)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_source_pos integer;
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

  if exists (
    select 1 from public.pyramid_matches
    where (challenger_person_id = p_source_id and defender_person_id = p_target_id)
       or (challenger_person_id = p_target_id and defender_person_id = p_source_id)
  ) then
    raise exception 'A két személy egymás ellen játszott a piramisban, ezért nem vonhatók össze.';
  end if;

  update public.players set person_id = p_target_id where person_id = p_source_id;
  update public.pyramid_matches set challenger_person_id = p_target_id where challenger_person_id = p_source_id;
  update public.pyramid_matches set defender_person_id = p_target_id where defender_person_id = p_source_id;
  update public.photo_submissions set person_id = p_target_id where person_id = p_source_id;

  select position into v_source_pos from public.pyramid_players where person_id = p_source_id;
  if found then
    if exists (select 1 from public.pyramid_players where person_id = p_target_id) then
      delete from public.pyramid_players where person_id = p_source_id;
      update public.pyramid_players set position = position - 1 where position > v_source_pos;
    else
      update public.pyramid_players set person_id = p_target_id where person_id = p_source_id;
    end if;
  end if;

  update public.persons t
  set photo_path = s.photo_path
  from public.persons s
  where t.id = p_target_id and s.id = p_source_id
    and t.photo_path is null and s.photo_path is not null;

  delete from public.persons where id = p_source_id;
end;
$$;

revoke all on function public.admin_merge_persons(text, text) from public, anon;
grant execute on function public.admin_merge_persons(text, text) to authenticated;

-- A piszkozat-szezon törlése ne törölje a piramisban szereplő személyeket.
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

  delete from public.persons s
  where s.created_at >= v_created_at
    and not exists (select 1 from public.players p where p.person_id = s.id)
    and not exists (select 1 from public.pyramid_players y where y.person_id = s.id)
    and not exists (
      select 1 from public.pyramid_matches m
      where m.challenger_person_id = s.id or m.defender_person_id = s.id
    );
end;
$$;

revoke all on function public.admin_delete_draft_season(text) from public, anon;
grant execute on function public.admin_delete_draft_season(text) to authenticated;

-- Kezdő állás: a 2026. február 15-i Excel-tábla (indulás: 2025.05.07).
-- „Marton Zoli” = Marton Zoltán, „Khmet Alex” = Kmet Alex, a 19. helyen álló
-- „Nagy Zoltán” = a 16. liga D ligás Nagy Zoltán1 (nagy-zoltan1), a 22. helyen
-- álló „Bankics Csaba” = a ligás Bankits Csaba (bankits-csaba).
insert into public.persons (id, name)
values
  ('hajdu-peter', 'Hajdu Péter'),
  ('mesits-sandor', 'Mesits Sándor'),
  ('bilics-laszlo', 'Bilics László'),
  ('nagy-tamas', 'Nagy Tamás'),
  ('antal-peter', 'Antal Péter'),
  ('nagy-simon', 'Nagy Simon'),
  ('cseh-oliver', 'Cseh Olivér'),
  ('kmet-alex', 'Kmet Alex'),
  ('koroknai-viktor', 'Koroknai Viktor'),
  ('nerpel-norbert', 'Nerpel Norbert'),
  ('beres-otto', 'Béres Ottó')
on conflict (id) do nothing;

insert into public.pyramid_players (person_id, position, display_name, joined_at)
select v.person_id, v.position, case when v.person_id = 'nagy-zoltan1' then 'Nagy Zoltán' else p.name end, date '2025-05-07'
from (values
  ('toth-zoltan', 1), ('marton-zoltan', 2), ('weisz-gyorgy', 3), ('polgar-istvan', 4),
  ('hajdu-peter', 5), ('nagy-ferenc', 6), ('pek-robert', 7), ('bikali-balazs', 8),
  ('dombay-miklos', 9), ('mesits-sandor', 10), ('toth-istvan', 11), ('sakovics-peter', 12),
  ('kovacs-gabor', 13), ('bilics-laszlo', 14), ('nagy-tamas', 15), ('kulcsar-sandor', 16),
  ('marko-zoltan', 17), ('antal-peter', 18), ('nagy-zoltan1', 19), ('nagy-simon', 20),
  ('varga-lorena', 21), ('bankits-csaba', 22), ('cseh-oliver', 23), ('borzsonyi-balazs', 24),
  ('toth-balint', 25), ('kmet-alex', 26), ('kovacs-laszlo', 27), ('bognar-barna', 28),
  ('makszin-miklos', 29), ('koroknai-viktor', 30), ('nerpel-norbert', 31), ('beres-otto', 32),
  ('hatos-balazs', 33), ('bartus-peter', 34), ('biro-zoltan', 35), ('molnar-milan', 36)
) as v(person_id, position)
join public.persons p on p.id = v.person_id
where not exists (select 1 from public.pyramid_players);

do $$
begin
  if (select count(*) from public.pyramid_players) <> (select coalesce(max(position), 0) from public.pyramid_players) then
    raise exception 'A piramis kezdő állása hiányos: valamelyik személy nem létezik.';
  end if;
end;
$$;

-- Ellenőrzés:
-- select position, display_name, person_id from public.pyramid_players order by position;
