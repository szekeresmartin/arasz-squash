// Piramis ranglista (kihívásos rendszer). Lásd
// supabase/migrations/20261127_000022_pyramid.sql.

export type PyramidEntry = {
  personId: string;
  position: number;
  name: string;
  joinedAt?: string;
  updatedAt?: string;
};

export type PyramidMatch = {
  id: string;
  challengerPersonId: string;
  defenderPersonId: string;
  challengerPosition: number;
  defenderPosition: number;
  challengerSets: number;
  defenderSets: number;
  isWalkover: boolean;
  playedOn?: string;
  status: 'pending' | 'approved';
  swapped: boolean;
  createdAt: string;
  reviewedAt?: string;
};

export type PyramidData = {
  entries: PyramidEntry[];
  matches: PyramidMatch[];
};

export const PYRAMID_START_DATE = '2025-05-07';
export const PYRAMID_CONTACT_EMAIL = 'ontodesquashliga@gmail.com';

/** A p. hely sora (1-től) és helye a soron belül (0-tól). */
export function pyramidCell(position: number): { row: number; index: number } {
  let row = 1;
  while ((row * (row + 1)) / 2 < position) row += 1;
  return { row, index: position - ((row - 1) * row) / 2 - 1 };
}

/** Az r. sor első helye. */
export function pyramidRowStart(row: number): number {
  return ((row - 1) * row) / 2 + 1;
}

/**
 * Kit hívhat ki a p. helyen álló: a szám szerinti előzőt, és a felette lévő
 * sorból azt, akinek a négyzete érinti. Példa: 8 → 7, 4, 5.
 * Ugyanez a szabály az adatbázisban: public.pyramid_can_challenge().
 */
export function pyramidTargets(position: number): number[] {
  if (position <= 1) return [];
  const targets = new Set<number>([position - 1]);
  const { row, index } = pyramidCell(position);
  const aboveStart = pyramidRowStart(row - 1);
  if (index >= 1) targets.add(aboveStart + index - 1);
  if (index <= row - 2) targets.add(aboveStart + index);
  return [...targets].sort((a, b) => a - b);
}

export function canChallenge(challenger: number, defender: number): boolean {
  return pyramidTargets(challenger).includes(defender);
}

/** Az állás sorokra bontva (1 | 2-3 | 4-6 | ...). */
export function pyramidRows<T extends { position: number }>(entries: T[]): T[][] {
  const rows: T[][] = [];
  for (const entry of [...entries].sort((a, b) => a.position - b.position)) {
    const { row } = pyramidCell(entry.position);
    (rows[row - 1] ??= []).push(entry);
  }
  return Array.from({ length: rows.length }, (_, index) => rows[index] ?? []);
}

/** 3 nyert szettig: az egyik fél pontosan 3, a másik 0-2. */
export function isValidPyramidScore(a: number, b: number): boolean {
  return (a === 3 && b >= 0 && b <= 2) || (b === 3 && a >= 0 && a <= 2);
}

// ---------------------------------------------------------------------------
// Adatelérés
// ---------------------------------------------------------------------------

type SupabaseConfig = { supabaseUrl: string; supabaseAnonKey: string };

const MIGRATION_HINT = 'Hiányzik az adatbázis-frissítés: futtasd le a supabase/migrations/20261127_000022_pyramid.sql fájlt a Supabase SQL Editorban.';
const PUBLIC_UNAVAILABLE = 'A Piramis eredménybeküldése még nincs bekapcsolva. Próbáld újra később.';

export class PyramidError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PyramidError';
  }
}

function getConfig(): SupabaseConfig {
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim().replace(/\/$/, '');
  const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim();
  if (!supabaseUrl || !supabaseAnonKey) throw new PyramidError('A Supabase nincs konfigurálva.');
  return { supabaseUrl, supabaseAnonKey };
}

async function readError(response: Response, fallback: string): Promise<string> {
  const text = await response.text().catch(() => '');
  try {
    const parsed = JSON.parse(text) as { message?: string };
    return parsed.message ?? fallback;
  } catch {
    return text.trim() || fallback;
  }
}

async function rpc<T>(token: string | null, fn: string, args: Record<string, unknown>): Promise<T> {
  const config = getConfig();
  const response = await fetch(`${config.supabaseUrl}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: {
      apikey: config.supabaseAnonKey,
      Authorization: `Bearer ${token ?? config.supabaseAnonKey}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(args),
  });
  if (response.status === 404) throw new PyramidError(token ? MIGRATION_HINT : PUBLIC_UNAVAILABLE);
  if (!response.ok) throw new PyramidError(await readError(response, `Sikertelen kérés (${fn}): ${response.status}`));
  const text = await response.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

type PyramidRow = { person_id: string; position: number; display_name: string; joined_at: string | null; updated_at: string | null };
type PyramidMatchRow = {
  id: string;
  challenger_person_id: string;
  defender_person_id: string;
  challenger_position: number;
  defender_position: number;
  challenger_sets: number;
  defender_sets: number;
  is_walkover: boolean;
  played_on: string | null;
  status: 'pending' | 'approved';
  swapped: boolean;
  created_at: string;
  reviewed_at: string | null;
};

export function mapPyramidRow(row: PyramidRow): PyramidEntry {
  return {
    personId: row.person_id,
    position: row.position,
    name: row.display_name,
    joinedAt: row.joined_at ?? undefined,
    updatedAt: row.updated_at ?? undefined,
  };
}

export function mapPyramidMatchRow(row: PyramidMatchRow): PyramidMatch {
  return {
    id: row.id,
    challengerPersonId: row.challenger_person_id,
    defenderPersonId: row.defender_person_id,
    challengerPosition: row.challenger_position,
    defenderPosition: row.defender_position,
    challengerSets: row.challenger_sets,
    defenderSets: row.defender_sets,
    isWalkover: row.is_walkover,
    playedOn: row.played_on ?? undefined,
    status: row.status,
    swapped: row.swapped,
    createdAt: row.created_at,
    reviewedAt: row.reviewed_at ?? undefined,
  };
}

export const PUBLIC_PYRAMID_PATH = 'public_pyramid?select=person_id,position,display_name,joined_at,updated_at&order=position.asc';
export const PUBLIC_PYRAMID_MATCHES_PATH = 'public_pyramid_matches?select=id,challenger_person_id,defender_person_id,challenger_position,defender_position,challenger_sets,defender_sets,is_walkover,played_on,status,swapped,created_at,reviewed_at&order=created_at.desc';
export type { PyramidRow, PyramidMatchRow };

export type SubmitPyramidMatchInput = {
  challengerPersonId: string;
  defenderPersonId: string;
  challengerSets: number;
  defenderSets: number;
  isWalkover: boolean;
  playedOn?: string;
  submitterName: string;
  comment?: string;
};

/** Bárki: eredmény beküldése jóváhagyásra. */
export async function submitPyramidMatch(input: SubmitPyramidMatchInput): Promise<void> {
  await rpc(null, 'submit_pyramid_match', {
    p_challenger_person_id: input.challengerPersonId,
    p_defender_person_id: input.defenderPersonId,
    p_challenger_sets: input.isWalkover ? 3 : input.challengerSets,
    p_defender_sets: input.isWalkover ? 0 : input.defenderSets,
    p_is_walkover: input.isWalkover,
    p_played_on: input.playedOn || null,
    p_submitter_name: input.submitterName,
    p_comment: input.comment ?? '',
  });
}

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------

export type PendingPyramidMatch = PyramidMatch & { submitterName: string; comment: string };

export async function fetchPendingPyramidMatches(token: string): Promise<PendingPyramidMatch[]> {
  const config = getConfig();
  const response = await fetch(
    `${config.supabaseUrl}/rest/v1/pyramid_matches?select=*&status=eq.pending&order=created_at.asc`,
    { headers: { apikey: config.supabaseAnonKey, Authorization: `Bearer ${token}`, Accept: 'application/json' } },
  );
  if (response.status === 404) throw new PyramidError(MIGRATION_HINT);
  if (!response.ok) throw new PyramidError(await readError(response, `A beküldött eredmények betöltése nem sikerült (${response.status}).`));
  const rows = await response.json() as Array<PyramidMatchRow & { submitter_name: string; comment: string }>;
  return rows.map(row => ({ ...mapPyramidMatchRow(row), submitterName: row.submitter_name, comment: row.comment }));
}

export async function reviewPyramidMatch(token: string, matchId: string, approve: boolean): Promise<void> {
  await rpc(token, 'admin_review_pyramid_match', { p_match_id: matchId, p_approve: approve });
}

export async function savePyramid(
  token: string,
  entries: Array<{ personId: string; name: string }>,
  newPersons: Array<{ id: string; name: string }>,
): Promise<void> {
  await rpc(token, 'admin_save_pyramid', {
    p_entries: entries.map((entry, index) => ({ person_id: entry.personId, position: index + 1, display_name: entry.name.trim() })),
    p_persons: newPersons.map(person => ({ id: person.id, name: person.name.trim(), note: '' })),
  });
}
