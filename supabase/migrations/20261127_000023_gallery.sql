-- Galéria: az admin képeket tölthet fel a liga történeti oldalának
-- galériájába (pl. egy-egy liga után a díjazottakról). A képek a nyilvános
-- „gallery” tárolóba kerülnek; a böngésző feltöltés előtt kicsinyíti őket.
-- Csak az admin tölthet fel / törölhet; mindenki láthatja.
--
-- A migráció többször is lefuttatható.

create table if not exists public.gallery_photos (
  id uuid primary key default gen_random_uuid(),
  storage_path text not null unique,
  caption text not null default '',
  season_label text not null default '',
  width integer,
  height integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists set_gallery_photos_updated_at on public.gallery_photos;
create trigger set_gallery_photos_updated_at
before update on public.gallery_photos
for each row
execute function public.touch_updated_at();

create index if not exists gallery_photos_created_idx on public.gallery_photos (created_at desc);

alter table public.gallery_photos enable row level security;

drop policy if exists "Authenticated manage gallery photos" on public.gallery_photos;
create policy "Authenticated manage gallery photos"
on public.gallery_photos for all to authenticated using (true) with check (true);

revoke all on table public.gallery_photos from anon;
grant select, insert, update, delete on table public.gallery_photos to authenticated;

create or replace view public.public_gallery_photos as
select id, storage_path, caption, season_label, width, height, created_at
from public.gallery_photos;

revoke all on table public.public_gallery_photos from anon, authenticated;
grant select on table public.public_gallery_photos to anon, authenticated;

-- A böngésző 2000 px-re kicsinyít, ezért a 8 MB bőven elég.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('gallery', 'gallery', true, 8388608, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Authenticated manages gallery" on storage.objects;
create policy "Authenticated manages gallery"
on storage.objects
for all
to authenticated
using (bucket_id = 'gallery')
with check (bucket_id = 'gallery');

-- Ellenőrzés:
-- select * from public.gallery_photos order by created_at desc;
