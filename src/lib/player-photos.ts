// Játékosképek: beküldés (bárki), jóváhagyás és törlés (admin).
// Lásd supabase/migrations/20261127_000020_player_photos.sql.

export const PHOTO_SUBMISSION_BUCKET = 'player-photo-submissions';
export const PHOTO_BUCKET = 'player-photos';

/** A kép mérete: 4:5 álló arány, mint egy igazolványkép. */
export const PHOTO_WIDTH = 640;
export const PHOTO_HEIGHT = 800;

const MIGRATION_HINT = 'A képfeltöltés még nincs bekapcsolva: futtasd le a supabase/migrations/20261127_000020_player_photos.sql fájlt a Supabase SQL Editorban.';
/** A látogató ne a migrációs fájl nevét lássa. */
const PUBLIC_UNAVAILABLE = 'A képfeltöltés még nincs bekapcsolva. Próbáld újra később.';

export class PlayerPhotoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PlayerPhotoError';
  }
}

type SupabaseConfig = { supabaseUrl: string; supabaseAnonKey: string };

function getConfig(): SupabaseConfig {
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim().replace(/\/$/, '');
  const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim();
  if (!supabaseUrl || !supabaseAnonKey) {
    throw new PlayerPhotoError('A Supabase nincs konfigurálva.');
  }
  return { supabaseUrl, supabaseAnonKey };
}

function encodePath(path: string) {
  return path.split('/').map(encodeURIComponent).join('/');
}

export function getPlayerPhotoUrl(path: string): string {
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim().replace(/\/$/, '') ?? '';
  return `${supabaseUrl}/storage/v1/object/public/${PHOTO_BUCKET}/${encodePath(path)}`;
}

async function readError(response: Response, fallback: string): Promise<string> {
  const text = await response.text().catch(() => '');
  try {
    const parsed = JSON.parse(text) as { message?: string; error?: string; code?: string };
    if (response.status === 404 && (parsed.code === 'PGRST202' || /bucket not found/i.test(parsed.message ?? parsed.error ?? ''))) {
      return MIGRATION_HINT;
    }
    return parsed.message ?? parsed.error ?? fallback;
  } catch {
    return text.trim() || fallback;
  }
}

function headers(config: SupabaseConfig, token: string | null, extra: Record<string, string> = {}) {
  return {
    apikey: config.supabaseAnonKey,
    Authorization: `Bearer ${token ?? config.supabaseAnonKey}`,
    ...extra,
  };
}

async function rpc<T>(token: string | null, fn: string, args: Record<string, unknown>): Promise<T> {
  const config = getConfig();
  const response = await fetch(`${config.supabaseUrl}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: headers(config, token, { 'Content-Type': 'application/json', Accept: 'application/json' }),
    body: JSON.stringify(args),
  });
  if (response.status === 404) {
    throw new PlayerPhotoError(token ? MIGRATION_HINT : PUBLIC_UNAVAILABLE);
  }
  if (!response.ok) {
    throw new PlayerPhotoError(await readError(response, `Sikertelen kérés (${fn}): ${response.status}`));
  }
  const text = await response.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

export async function uploadStorageObject(token: string | null, bucket: string, path: string, blob: Blob) {
  const config = getConfig();
  const response = await fetch(`${config.supabaseUrl}/storage/v1/object/${bucket}/${encodePath(path)}`, {
    method: 'POST',
    headers: headers(config, token, { 'Content-Type': blob.type || 'image/jpeg', 'x-upsert': 'false', 'cache-control': '31536000' }),
    body: blob,
  });
  if (!response.ok) {
    const message = await readError(response, `A kép feltöltése nem sikerült (${response.status}).`);
    throw new PlayerPhotoError(!token && message === MIGRATION_HINT ? PUBLIC_UNAVAILABLE : message);
  }
}

export async function deleteStorageObjects(token: string, bucket: string, paths: string[]) {
  if (paths.length === 0) return;
  const config = getConfig();
  const response = await fetch(`${config.supabaseUrl}/storage/v1/object/${bucket}`, {
    method: 'DELETE',
    headers: headers(config, token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ prefixes: paths }),
  });
  if (!response.ok) {
    throw new PlayerPhotoError(await readError(response, `A kép törlése nem sikerült (${response.status}).`));
  }
}

// ---------------------------------------------------------------------------
// Kép előkészítése a böngészőben: középre vágás 4:5 arányra, kicsinyítés,
// JPEG. Az újrarajzolás a metaadatokat (pl. GPS-helyet) is eltávolítja.
// ---------------------------------------------------------------------------

function loadImage(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => { URL.revokeObjectURL(url); resolve(image); };
    image.onerror = () => { URL.revokeObjectURL(url); reject(new PlayerPhotoError('Ezt a fájlt nem sikerült képként beolvasni. JPG vagy PNG képet válassz.')); };
    image.src = url;
  });
}

export async function preparePlayerPhoto(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/') && !/\.(jpe?g|png|webp|heic|heif)$/i.test(file.name)) {
    throw new PlayerPhotoError('Csak képfájlt lehet feltölteni.');
  }
  if (file.size > 25 * 1024 * 1024) {
    throw new PlayerPhotoError('A kép túl nagy (legfeljebb 25 MB).');
  }
  const image = await loadImage(file);
  const targetRatio = PHOTO_WIDTH / PHOTO_HEIGHT;
  const sourceRatio = image.naturalWidth / image.naturalHeight;
  let sw = image.naturalWidth;
  let sh = image.naturalHeight;
  if (sourceRatio > targetRatio) sw = sh * targetRatio; else sh = sw / targetRatio;
  const sx = (image.naturalWidth - sw) / 2;
  // Álló képnél inkább a felső részt tartjuk meg (ott szokott lenni az arc).
  const sy = Math.max(0, (image.naturalHeight - sh) * 0.3);
  const scale = Math.min(1, PHOTO_WIDTH / sw);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(sw * scale);
  canvas.height = Math.round(sh * scale);
  const context = canvas.getContext('2d');
  if (!context) throw new PlayerPhotoError('A böngésző nem tudja feldolgozni a képet.');
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      blob => (blob ? resolve(blob) : reject(new PlayerPhotoError('A kép feldolgozása nem sikerült.'))),
      'image/jpeg',
      0.86,
    );
  });
}

/**
 * Kép kicsinyítése vágás nélkül: a hosszabbik oldal legfeljebb maxEdge px,
 * JPEG. Az újrarajzolás a metaadatokat (pl. GPS-helyet) is eltávolítja.
 */
export async function resizeImageFile(file: File, maxEdge = 2000, quality = 0.85): Promise<{ blob: Blob; width: number; height: number }> {
  if (!file.type.startsWith('image/') && !/\.(jpe?g|png|webp|heic|heif)$/i.test(file.name)) {
    throw new PlayerPhotoError(`Csak képfájlt lehet feltölteni (${file.name}).`);
  }
  if (file.size > 40 * 1024 * 1024) {
    throw new PlayerPhotoError(`A kép túl nagy (${file.name}, legfeljebb 40 MB).`);
  }
  const image = await loadImage(file);
  const scale = Math.min(1, maxEdge / Math.max(image.naturalWidth, image.naturalHeight));
  const width = Math.round(image.naturalWidth * scale);
  const height = Math.round(image.naturalHeight * scale);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new PlayerPhotoError('A böngésző nem tudja feldolgozni a képet.');
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, 0, 0, width, height);
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(result => (result ? resolve(result) : reject(new PlayerPhotoError('A kép feldolgozása nem sikerült.'))), 'image/jpeg', quality);
  });
  return { blob, width, height };
}

/** Bárki: kép beküldése jóváhagyásra. */
export async function submitPlayerPhoto(personId: string, submitterName: string, photo: Blob): Promise<void> {
  const path = await rpc<string>(null, 'submit_player_photo', { p_person_id: personId, p_submitter_name: submitterName });
  await uploadStorageObject(null, PHOTO_SUBMISSION_BUCKET, path, photo);
}

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------

export type PhotoSubmission = {
  id: string;
  personId: string;
  storagePath: string;
  submitterName: string;
  createdAt: string;
};

export async function fetchPendingPhotoSubmissions(token: string): Promise<PhotoSubmission[]> {
  const config = getConfig();
  const response = await fetch(
    `${config.supabaseUrl}/rest/v1/photo_submissions?select=id,person_id,storage_path,submitter_name,created_at&status=eq.pending&order=created_at.asc`,
    { headers: headers(config, token, { Accept: 'application/json' }) },
  );
  if (response.status === 404) throw new PlayerPhotoError(MIGRATION_HINT);
  if (!response.ok) throw new PlayerPhotoError(await readError(response, `A beküldött képek betöltése nem sikerült (${response.status}).`));
  const rows = await response.json() as Array<{ id: string; person_id: string; storage_path: string; submitter_name: string; created_at: string }>;
  return rows.map(row => ({
    id: row.id,
    personId: row.person_id,
    storagePath: row.storage_path,
    submitterName: row.submitter_name,
    createdAt: row.created_at,
  }));
}

/** A beküldött kép letöltése; null, ha a feltöltés félbemaradt. */
export async function downloadPhotoSubmission(token: string, path: string): Promise<Blob | null> {
  const config = getConfig();
  const response = await fetch(`${config.supabaseUrl}/storage/v1/object/authenticated/${PHOTO_SUBMISSION_BUCKET}/${encodePath(path)}`, {
    headers: headers(config, token),
  });
  if (response.status === 400 || response.status === 404) return null;
  if (!response.ok) throw new PlayerPhotoError(await readError(response, `A kép letöltése nem sikerült (${response.status}).`));
  return response.blob();
}

function randomId() {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Jóváhagyás: a kép a nyilvános tárolóba kerül, a régi kép törlődik. */
export async function approvePhotoSubmission(token: string, submission: PhotoSubmission, photo: Blob, previousPath?: string): Promise<void> {
  const publicPath = `${submission.personId}/${randomId()}.jpg`;
  await uploadStorageObject(token, PHOTO_BUCKET, publicPath, photo);
  await rpc(token, 'admin_review_photo', { p_submission_id: submission.id, p_approve: true, p_photo_path: publicPath });
  await deleteStorageObjects(token, PHOTO_SUBMISSION_BUCKET, [submission.storagePath]).catch(() => undefined);
  if (previousPath) await deleteStorageObjects(token, PHOTO_BUCKET, [previousPath]).catch(() => undefined);
}

export async function rejectPhotoSubmission(token: string, submission: PhotoSubmission): Promise<void> {
  await rpc(token, 'admin_review_photo', { p_submission_id: submission.id, p_approve: false });
  await deleteStorageObjects(token, PHOTO_SUBMISSION_BUCKET, [submission.storagePath]).catch(() => undefined);
}

/** A jelenlegi kép levétele az adatlapról. */
export async function removePersonPhoto(token: string, personId: string, path: string): Promise<void> {
  const config = getConfig();
  const response = await fetch(`${config.supabaseUrl}/rest/v1/persons?id=eq.${encodeURIComponent(personId)}`, {
    method: 'PATCH',
    headers: headers(config, token, { 'Content-Type': 'application/json', Prefer: 'return=minimal' }),
    body: JSON.stringify({ photo_path: null }),
  });
  if (!response.ok) throw new PlayerPhotoError(await readError(response, `A kép levétele nem sikerült (${response.status}).`));
  await deleteStorageObjects(token, PHOTO_BUCKET, [path]).catch(() => undefined);
}
