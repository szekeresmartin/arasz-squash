-- Játékosképek az adatlapon.
--
-- Bárki beküldhet képet egy játékos adatlapjára, de az csak az admin
-- jóváhagyása után jelenik meg:
--   1. a látogató a submit_player_photo() függvénytől kap egy feltöltési
--      helyet (pending/<uuid>.jpg) a privát player-photo-submissions tárolóban;
--   2. oda feltölti a (böngészőben kicsinyített) képet;
--   3. az admin megnézi, jóváhagyáskor átmásolja a nyilvános player-photos
--      tárolóba, és az admin_review_photo() beállítja a persons.photo_path-ot.
-- Előfeltétel: 20261127_000019_persons_and_new_season.sql.
--
-- A migráció többször is lefuttatható.

alter table public.persons add column if not exists photo_path text;

-- Append-only bővítés: a photo_path a nézet végére kerül.
create or replace view public.public_persons as
select id, name, photo_path
from public.persons;

revoke all on table public.public_persons from anon, authenticated;
grant select on table public.public_persons to anon, authenticated;

create table if not exists public.photo_submissions (
  id uuid primary key default gen_random_uuid(),
  person_id text not null references public.persons(id) on delete cascade,
  storage_path text not null unique,
  submitter_name text not null default '',
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);

create index if not exists photo_submissions_status_idx on public.photo_submissions (status, created_at);

alter table public.photo_submissions enable row level security;

drop policy if exists "Authenticated manage photo submissions" on public.photo_submissions;
create policy "Authenticated manage photo submissions"
on public.photo_submissions
for all
to authenticated
using (true)
with check (true);

revoke all on table public.photo_submissions from anon;
grant select, update, delete on table public.photo_submissions to authenticated;

-- Tárolók: a beküldések privátak, a jóváhagyott képek nyilvánosak.
-- A böngésző 800 px-re kicsinyít, ezért a 3 MB bőven elég.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('player-photo-submissions', 'player-photo-submissions', false, 3145728, array['image/jpeg', 'image/png', 'image/webp']),
  ('player-photos', 'player-photos', true, 3145728, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- Feltöltési hely kérése. Korlátok: játékosonként legfeljebb 3, összesen
-- legfeljebb 30 jóváhagyásra váró kép; a fel nem töltött (félbehagyott)
-- kérések egy óra után törlődnek.
create or replace function public.submit_player_photo(p_person_id text, p_submitter_name text)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_path text;
begin
  delete from public.photo_submissions s
  where s.status = 'pending'
    and s.created_at < now() - interval '1 hour'
    and not exists (
      select 1 from storage.objects o
      where o.bucket_id = 'player-photo-submissions' and o.name = s.storage_path
    );

  if not exists (select 1 from public.persons where id = p_person_id) then
    raise exception 'Nincs ilyen játékos.';
  end if;

  if length(btrim(coalesce(p_submitter_name, ''))) < 2 then
    raise exception 'Add meg a neved.';
  end if;

  if (select count(*) from public.photo_submissions where person_id = p_person_id and status = 'pending') >= 3 then
    raise exception 'Ehhez a játékoshoz már van 3 jóváhagyásra váró kép. Próbáld újra, ha az admin átnézte őket.';
  end if;

  if (select count(*) from public.photo_submissions where status = 'pending') >= 30 then
    raise exception 'Most túl sok kép vár jóváhagyásra. Próbáld újra később.';
  end if;

  v_path := 'pending/' || gen_random_uuid()::text || '.jpg';

  insert into public.photo_submissions (person_id, storage_path, submitter_name)
  values (p_person_id, v_path, left(btrim(p_submitter_name), 80));

  return v_path;
end;
$$;

revoke all on function public.submit_player_photo(text, text) from public;
grant execute on function public.submit_player_photo(text, text) to anon, authenticated;

-- A tároló feltöltési szabálya: csak a submit_player_photo() által kiadott,
-- friss, még fel nem töltött helyre lehet képet tenni.
create or replace function public.photo_upload_allowed(p_name text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.photo_submissions s
    where s.storage_path = p_name
      and s.status = 'pending'
      and s.created_at > now() - interval '1 hour'
  );
$$;

revoke all on function public.photo_upload_allowed(text) from public;
grant execute on function public.photo_upload_allowed(text) to anon, authenticated;

drop policy if exists "Anyone uploads requested player photo" on storage.objects;
create policy "Anyone uploads requested player photo"
on storage.objects
for insert
to anon, authenticated
with check (bucket_id = 'player-photo-submissions' and public.photo_upload_allowed(name));

drop policy if exists "Authenticated reads player photo submissions" on storage.objects;
create policy "Authenticated reads player photo submissions"
on storage.objects
for select
to authenticated
using (bucket_id = 'player-photo-submissions');

drop policy if exists "Authenticated deletes player photo submissions" on storage.objects;
create policy "Authenticated deletes player photo submissions"
on storage.objects
for delete
to authenticated
using (bucket_id = 'player-photo-submissions');

drop policy if exists "Authenticated manages player photos" on storage.objects;
create policy "Authenticated manages player photos"
on storage.objects
for all
to authenticated
using (bucket_id = 'player-photos')
with check (bucket_id = 'player-photos');

-- Admin döntés egy beküldött képről. Jóváhagyáskor a kliens előbb a
-- nyilvános tárolóba másolja a képet, és annak útvonalát adja át.
create or replace function public.admin_review_photo(p_submission_id uuid, p_approve boolean, p_photo_path text default null)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_person_id text;
begin
  if auth.role() is distinct from 'authenticated' then
    raise exception 'admin login required';
  end if;

  select person_id into v_person_id
  from public.photo_submissions
  where id = p_submission_id and status = 'pending';

  if not found then
    raise exception 'Ez a kép már el van bírálva.';
  end if;

  if p_approve then
    if p_photo_path is null or btrim(p_photo_path) = '' then
      raise exception 'photo path is required';
    end if;
    update public.persons set photo_path = p_photo_path where id = v_person_id;
  end if;

  update public.photo_submissions
  set status = case when p_approve then 'approved' else 'rejected' end,
      reviewed_at = now()
  where id = p_submission_id;
end;
$$;

revoke all on function public.admin_review_photo(uuid, boolean, text) from public, anon;
grant execute on function public.admin_review_photo(uuid, boolean, text) to authenticated;

-- Ellenőrzés:
-- select * from public.photo_submissions order by created_at desc;
-- select id, name, photo_path from public.persons where photo_path is not null;
