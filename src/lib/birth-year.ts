// Születési év az adatlapon: beküldés (bárki) és admin jóváhagyás.
// Lásd supabase/migrations/20261127_000024_birth_year.sql.

export const MIN_BIRTH_YEAR = 1930;

export function maxBirthYear(now = new Date()): number {
  return now.getFullYear() - 6;
}

export function isValidBirthYear(year: number, now = new Date()): boolean {
  return Number.isInteger(year) && year >= MIN_BIRTH_YEAR && year <= maxBirthYear(now);
}

/** „1985 (idén 41 éves)” */
export function formatBirthYear(year: number, now = new Date()): string {
  return `${year} (idén ${now.getFullYear() - year} éves)`;
}

const MIGRATION_HINT = 'Hiányzik az adatbázis-frissítés: futtasd le a supabase/migrations/20261127_000024_birth_year.sql fájlt a Supabase SQL Editorban.';
const PUBLIC_UNAVAILABLE = 'Ez a funkció még nincs bekapcsolva. Próbáld újra később.';

function getConfig() {
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim().replace(/\/$/, '');
  const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim();
  if (!supabaseUrl || !supabaseAnonKey) throw new Error('A Supabase nincs konfigurálva.');
  return { supabaseUrl, supabaseAnonKey };
}

async function request(token: string | null, path: string, init: RequestInit = {}): Promise<Response> {
  const config = getConfig();
  const response = await fetch(`${config.supabaseUrl}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: config.supabaseAnonKey,
      Authorization: `Bearer ${token ?? config.supabaseAnonKey}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...(init.headers ?? {}),
    },
  });
  if (response.status === 404) throw new Error(token ? MIGRATION_HINT : PUBLIC_UNAVAILABLE);
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    let message = `Sikertelen kérés (${response.status}).`;
    try { message = (JSON.parse(text) as { message?: string }).message ?? message; } catch { /* nem JSON */ }
    throw new Error(message);
  }
  return response;
}

/** Bárki: születési év beküldése jóváhagyásra. */
export async function submitBirthYear(personId: string, birthYear: number, submitterName: string): Promise<void> {
  await request(null, 'rpc/submit_birth_year', {
    method: 'POST',
    body: JSON.stringify({ p_person_id: personId, p_birth_year: birthYear, p_submitter_name: submitterName }),
  });
}

export type BirthYearSubmission = {
  id: string;
  personId: string;
  birthYear: number;
  submitterName: string;
  createdAt: string;
};

export async function fetchPendingBirthYears(token: string): Promise<BirthYearSubmission[]> {
  const response = await request(token, 'profile_submissions?select=id,person_id,birth_year,submitter_name,created_at&status=eq.pending&order=created_at.asc');
  const rows = await response.json() as Array<{ id: string; person_id: string; birth_year: number; submitter_name: string; created_at: string }>;
  return rows.map(row => ({
    id: row.id,
    personId: row.person_id,
    birthYear: row.birth_year,
    submitterName: row.submitter_name,
    createdAt: row.created_at,
  }));
}

export async function reviewBirthYear(token: string, submissionId: string, approve: boolean): Promise<void> {
  await request(token, 'rpc/admin_review_birth_year', {
    method: 'POST',
    body: JSON.stringify({ p_submission_id: submissionId, p_approve: approve }),
  });
}
