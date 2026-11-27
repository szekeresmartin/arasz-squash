-- Születési év a játékos-adatlapon (csak az év).
--
-- A játékos az adatlapján beküldheti, az admin jóváhagyása után jelenik meg;
-- az admin a Játékos-azonosítók fülön közvetlenül is beírhatja vagy törölheti.
-- Csak akkor látszik, ha meg van adva.
-- Előfeltétel: 000019, 000020, 000022.
--
-- A migráció többször is lefuttatható.

alter table public.persons add column if not exists birth_year smallint;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'persons_birth_year_range') then
    alter table public.persons
      add constraint persons_birth_year_range check (birth_year is null or birth_year between 1920 and 2100);
  end if;
end;
$$;

-- Append-only bővítés: a birth_year a nézet végére kerül.
create or replace view public.public_persons as
select id, name, photo_path, birth_year
from public.persons;

revoke all on table public.public_persons from anon, authenticated;
grant select on table public.public_persons to anon, authenticated;

create table if not exists public.profile_submissions (
  id uuid primary key default gen_random_uuid(),
  person_id text not null references public.persons(id) on delete cascade,
  birth_year smallint not null check (birth_year between 1920 and 2100),
  submitter_name text not null default '',
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);

create index if not exists profile_submissions_status_idx on public.profile_submissions (status, created_at);

alter table public.profile_submissions enable row level security;

drop policy if exists "Authenticated manage profile submissions" on public.profile_submissions;
create policy "Authenticated manage profile submissions"
on public.profile_submissions for all to authenticated using (true) with check (true);

revoke all on table public.profile_submissions from anon;
grant select, update, delete on table public.profile_submissions to authenticated;

-- Beküldés (bárki): jóváhagyásra vár. Korlátok: személyenként legfeljebb 3,
-- összesen legfeljebb 50 várakozó beküldés.
create or replace function public.submit_birth_year(p_person_id text, p_birth_year integer, p_submitter_name text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not exists (select 1 from public.persons where id = p_person_id) then
    raise exception 'Nincs ilyen játékos.';
  end if;

  if p_birth_year is null or p_birth_year < 1930 or p_birth_year > extract(year from current_date)::integer - 6 then
    raise exception 'Érvénytelen születési év.';
  end if;

  if length(btrim(coalesce(p_submitter_name, ''))) < 2 then
    raise exception 'Add meg a neved.';
  end if;

  if (select count(*) from public.profile_submissions where person_id = p_person_id and status = 'pending') >= 3 then
    raise exception 'Ehhez a játékoshoz már van jóváhagyásra váró adat. Próbáld újra, ha az admin átnézte.';
  end if;

  if (select count(*) from public.profile_submissions where status = 'pending') >= 50 then
    raise exception 'Most túl sok beküldés vár jóváhagyásra. Próbáld újra később.';
  end if;

  insert into public.profile_submissions (person_id, birth_year, submitter_name)
  values (p_person_id, p_birth_year, left(btrim(p_submitter_name), 80));
end;
$$;

revoke all on function public.submit_birth_year(text, integer, text) from public;
grant execute on function public.submit_birth_year(text, integer, text) to anon, authenticated;

create or replace function public.admin_review_birth_year(p_submission_id uuid, p_approve boolean)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_row public.profile_submissions;
begin
  if auth.role() is distinct from 'authenticated' then
    raise exception 'admin login required';
  end if;

  select * into v_row from public.profile_submissions where id = p_submission_id and status = 'pending' for update;
  if not found then
    raise exception 'Ez a beküldés már el van bírálva.';
  end if;

  if p_approve then
    update public.persons set birth_year = v_row.birth_year where id = v_row.person_id;
  end if;

  update public.profile_submissions
  set status = case when p_approve then 'approved' else 'rejected' end,
      reviewed_at = now()
  where id = p_submission_id;
end;
$$;

revoke all on function public.admin_review_birth_year(uuid, boolean) from public, anon;
grant execute on function public.admin_review_birth_year(uuid, boolean) to authenticated;

-- Összevonásnál a születési év és a várakozó beküldések is átkerülnek.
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
  update public.profile_submissions set person_id = p_target_id where person_id = p_source_id;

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
  set photo_path = coalesce(t.photo_path, s.photo_path),
      birth_year = coalesce(t.birth_year, s.birth_year)
  from public.persons s
  where t.id = p_target_id and s.id = p_source_id;

  delete from public.persons where id = p_source_id;
end;
$$;

revoke all on function public.admin_merge_persons(text, text) from public, anon;
grant execute on function public.admin_merge_persons(text, text) to authenticated;

-- Ellenőrzés:
-- select id, name, birth_year from public.persons where birth_year is not null;
-- select * from public.profile_submissions order by created_at desc;
