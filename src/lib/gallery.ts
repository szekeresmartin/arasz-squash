// Galéria: az admin által feltöltött képek a liga történeti oldalán.
// Lásd supabase/migrations/20261127_000023_gallery.sql.
import { deleteStorageObjects, resizeImageFile, uploadStorageObject } from './player-photos';

export const GALLERY_BUCKET = 'gallery';

export type GalleryPhoto = {
  id: string;
  url: string;
  storagePath: string;
  caption: string;
  seasonLabel: string;
  width?: number;
  height?: number;
  createdAt: string;
};

export type GalleryPhotoRow = {
  id: string;
  storage_path: string;
  caption: string;
  season_label: string;
  width: number | null;
  height: number | null;
  created_at: string;
};

export const PUBLIC_GALLERY_PATH = 'public_gallery_photos?select=id,storage_path,caption,season_label,width,height,created_at&order=created_at.desc';

const MIGRATION_HINT = 'A galéria-feltöltés még nincs bekapcsolva: futtasd le a supabase/migrations/20261127_000023_gallery.sql fájlt a Supabase SQL Editorban.';

function getConfig() {
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim().replace(/\/$/, '');
  const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim();
  if (!supabaseUrl || !supabaseAnonKey) throw new Error('A Supabase nincs konfigurálva.');
  return { supabaseUrl, supabaseAnonKey };
}

export function getGalleryUrl(path: string): string {
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim().replace(/\/$/, '') ?? '';
  return `${supabaseUrl}/storage/v1/object/public/${GALLERY_BUCKET}/${path.split('/').map(encodeURIComponent).join('/')}`;
}

export function mapGalleryRow(row: GalleryPhotoRow): GalleryPhoto {
  return {
    id: row.id,
    url: getGalleryUrl(row.storage_path),
    storagePath: row.storage_path,
    caption: row.caption,
    seasonLabel: row.season_label,
    width: row.width ?? undefined,
    height: row.height ?? undefined,
    createdAt: row.created_at,
  };
}

async function rest(token: string, path: string, init: RequestInit): Promise<Response> {
  const config = getConfig();
  const response = await fetch(`${config.supabaseUrl}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: config.supabaseAnonKey,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Prefer: 'return=minimal',
      ...(init.headers ?? {}),
    },
  });
  if (response.status === 404) throw new Error(MIGRATION_HINT);
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    let message = `Sikertelen kérés (${response.status}).`;
    try { message = (JSON.parse(text) as { message?: string }).message ?? message; } catch { /* nem JSON */ }
    if (message.includes('gallery_photos') && message.includes('does not exist')) message = MIGRATION_HINT;
    throw new Error(message);
  }
  return response;
}

function randomId() {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function slugPart(value: string) {
  return value.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'egyeb';
}

/** Admin: egy kép kicsinyítése, feltöltése és felvétele a galériába. */
export async function uploadGalleryPhoto(token: string, file: File, seasonLabel: string, caption: string): Promise<void> {
  const { blob, width, height } = await resizeImageFile(file, 2000, 0.85);
  const path = `${slugPart(seasonLabel)}/${randomId()}.jpg`;
  try {
    await uploadStorageObject(token, GALLERY_BUCKET, path, blob);
  } catch (error) {
    if (error instanceof Error && /bucket not found|not found/i.test(error.message)) throw new Error(MIGRATION_HINT);
    throw error;
  }
  try {
    await rest(token, 'gallery_photos', {
      method: 'POST',
      body: JSON.stringify({ storage_path: path, caption: caption.trim(), season_label: seasonLabel.trim(), width, height }),
    });
  } catch (error) {
    await deleteStorageObjects(token, GALLERY_BUCKET, [path]).catch(() => undefined);
    throw error;
  }
}

export async function updateGalleryPhoto(token: string, id: string, values: { caption: string; seasonLabel: string }): Promise<void> {
  await rest(token, `gallery_photos?id=eq.${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify({ caption: values.caption.trim(), season_label: values.seasonLabel.trim() }),
  });
}

export async function deleteGalleryPhoto(token: string, photo: GalleryPhoto): Promise<void> {
  await rest(token, `gallery_photos?id=eq.${encodeURIComponent(photo.id)}`, { method: 'DELETE' });
  await deleteStorageObjects(token, GALLERY_BUCKET, [photo.storagePath]).catch(() => undefined);
}
