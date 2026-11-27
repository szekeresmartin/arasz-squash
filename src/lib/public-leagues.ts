import { calculateStandings } from './standings';
import { fetchPublicRows } from './public-fetch';
import { League, Match, Person, Player, Result, Sponsor, Standing, Season } from '../types';
import { derivePersonsFromPlayers } from './persons';
import { getPlayerPhotoUrl } from './player-photos';
import {
  mapPyramidMatchRow, mapPyramidRow, PUBLIC_PYRAMID_MATCHES_PATH, PUBLIC_PYRAMID_PATH,
  type PyramidData, type PyramidMatchRow, type PyramidRow,
} from './pyramid';
import { mapGalleryRow, PUBLIC_GALLERY_PATH, type GalleryPhoto, type GalleryPhotoRow } from './gallery';

type SupabaseLeagueRow = {
  id: string;
  season_id: string;
  slug: string;
  name: string;
  sheet_name: string;
  class_label: string;
  display_order: number;
  player_count: number;
  rules: string;
  is_active: boolean;
};

type SupabasePlayerRow = {
  id: string;
  league_id: string;
  name: string;
  source_sheet_name: string;
  header_cell: string | null;
  row_cell: string | null;
  order_index: number;
  active: boolean;
  person_id?: string | null;
};

type SupabaseMatchRow = {
  id: string;
  league_id: string;
  player1_id: string;
  player2_id: string;
  submitted_player1_id?: string | null;
  submitted_player2_id?: string | null;
  round_number: number;
  source_cell: string | null;
  reverse_source_cell: string | null;
  status: 'planned' | 'submitted' | 'approved' | 'rejected';
  submission_type: 'planned' | 'custom' | null;
  submitted_score_home: number | null;
  submitted_score_away: number | null;
  submitted_is_walkover?: boolean | null;
  submitted_at: string | null;
  approved_at: string | null;
  submitted_by?: string | null;
  submitter_name?: string | null;
  submitter_contact?: string | null;
  comment?: string | null;
  approved_by?: string | null;
  match_date?: string | null;
  court?: string | null;
};

type SupabaseSponsorRow = {
  id: string;
  name: string;
  logo_text: string;
  logo_path: string | null;
  website_url: string | null;
  color_hex: string;
  is_active: boolean;
};

type SupabaseResultRow = {
  id: string;
  league_id: string;
  match_id: string;
  player1_id: string;
  player2_id: string;
  source_sheet: string;
  source_cells: string[];
  raw_home_token: string;
  raw_away_token: string | null;
  normalized_sets_won: number;
  normalized_sets_lost: number;
  kind: 'score' | 'walkover';
  status: 'approved';
  played_on_court: boolean;
  is_forfeit: boolean;
  imported_at: string | null;
  submitted_at: string | null;
  approved_at: string | null;
  source: string | null;
  source_reference: string | null;
  normalized_token: string | null;
};

export type PublicLeagueData = {
  seasons: Season[];
  leagues: League[];
  players: Player[];
  matches: Match[];
  results: Result[];
  standings: Standing[];
  sponsors: Sponsor[];
  persons: Person[];
  /** Igaz, ha az adatbázisban már van persons tábla (000019-es migráció). */
  hasPersonTable?: boolean;
  /** Piramis ranglista (000022-es migráció); előtte null. */
  pyramid?: PyramidData | null;
  /** Az admin által feltöltött galériaképek (000023-as migráció); előtte null. */
  gallery?: GalleryPhoto[] | null;
};

let publicLeagueDataCache: PublicLeagueData | null = null;
let publicLeagueDataPromise: Promise<PublicLeagueData> | null = null;
let publicLeagueDataIsStale = false;

export function invalidatePublicLeagueDataCache() {
  publicLeagueDataIsStale = true;
}

function getSupabaseConfig() {
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim().replace(/\/$/, '');
  const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim();

  if (!supabaseUrl || !supabaseAnonKey) {
    return null;
  }

  return { supabaseUrl, supabaseAnonKey };
}

function formatSeasonLabel(seasonId: string) {
  if (seasonId === 'season-2026-tavasz-nyar') {
    return '2026 Tavasz / Nyár';
  }

  const withoutPrefix = seasonId.replace(/^season-/, '');
  return withoutPrefix
    .split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function mapLeagueRow(row: SupabaseLeagueRow, playerIds: string[], seasonName?: string): League {
  return {
    id: row.id,
    name: row.name,
    season: seasonName ?? formatSeasonLabel(row.season_id),
    rules: row.rules,
    isActive: row.is_active,
    playerIds,
    seasonId: row.season_id,
    sheetName: row.sheet_name,
    classLabel: row.class_label,
    displayOrder: row.display_order,
    playerCount: row.player_count,
  };
}

function mapPlayerRow(row: SupabasePlayerRow): Player {
  return {
    id: row.id,
    leagueId: row.league_id,
    name: row.name,
    sourceSheetName: row.source_sheet_name,
    headerCell: row.header_cell ?? undefined,
    rowCell: row.row_cell ?? undefined,
    order: row.order_index,
    active: row.active,
    personId: row.person_id ?? undefined,
  };
}

function mapMatchStatus(status: SupabaseMatchRow['status']): Match['status'] {
  if (status === 'approved') return 'Jóváhagyva';
  if (status === 'submitted') return 'Beküldve';
  if (status === 'rejected') return 'Elutasítva';
  return 'Tervezett';
}

function mapMatchRow(row: SupabaseMatchRow, approvedResultByMatchId: Map<string, SupabaseResultRow>): Match {
  const approvedResult = approvedResultByMatchId.get(row.id);
  const submittedScore = approvedResult
    ? {
        player1Sets: approvedResult.normalized_sets_won,
        player2Sets: approvedResult.normalized_sets_lost,
        sets: [],
        isWalkover: approvedResult.kind === 'walkover',
      }
    : row.submitted_score_home != null && row.submitted_score_away != null
      ? {
          player1Sets: row.submitted_score_home,
          player2Sets: row.submitted_score_away,
          sets: [],
          isWalkover: row.submitted_is_walkover ?? false,
        }
      : undefined;

  return {
    id: row.id,
    leagueId: row.league_id,
    round: row.round_number,
    player1Id: row.player1_id,
    player2Id: row.player2_id,
    submittedPlayer1Id: row.submitted_player1_id ?? undefined,
    submittedPlayer2Id: row.submitted_player2_id ?? undefined,
    status: mapMatchStatus(row.status),
    submittedScore,
    submittedAt: row.submitted_at ?? undefined,
    approvedAt: row.approved_at ?? undefined,
    submittedBy: row.submitted_by ?? undefined,
    submitterName: row.submitter_name ?? undefined,
    submitterContact: row.submitter_contact ?? undefined,
    comment: row.comment ?? undefined,
    approvedBy: row.approved_by ?? undefined,
    sourceCell: row.source_cell ?? undefined,
    reverseSourceCell: row.reverse_source_cell ?? undefined,
    submissionType: row.submission_type ?? undefined,
    resultId: approvedResult?.id,
    date: row.match_date ?? undefined,
    court: row.court ?? undefined,
  };
}

function mapSponsorRow(row: SupabaseSponsorRow): Sponsor {
  return {
    id: row.id,
    name: row.name,
    logoText: row.logo_text,
    logoPath: row.logo_path ?? undefined,
    websiteUrl: row.website_url ?? undefined,
    colorHex: row.color_hex,
    isActive: row.is_active,
  };
}

function mapResultRow(row: SupabaseResultRow): Result {
  return {
    id: row.id,
    leagueId: row.league_id,
    matchId: row.match_id,
    player1Id: row.player1_id,
    player2Id: row.player2_id,
    sourceSheet: row.source_sheet,
    sourceCells: row.source_cells,
    rawHomeToken: row.raw_home_token,
    rawAwayToken: row.raw_away_token ?? undefined,
    normalizedSetsWon: row.normalized_sets_won,
    normalizedSetsLost: row.normalized_sets_lost,
    kind: row.kind,
    status: row.status,
    playedOnCourt: row.played_on_court,
    isForfeit: row.is_forfeit,
    importedAt: row.imported_at ?? undefined,
    submittedAt: row.submitted_at ?? undefined,
    approvedAt: row.approved_at ?? undefined,
    source: row.source ?? undefined,
    sourceReference: row.source_reference ?? undefined,
    normalizedToken: row.normalized_token ?? undefined,
  };
}

function buildFallbackStandings(data: {
  leagues: League[];
  players: Player[];
  matches: Match[];
  results: Result[];
}): Standing[] {
  return data.leagues.flatMap((league) => {
    const leaguePlayers = data.players.filter((player) => player.leagueId === league.id);
    const leagueMatches = data.matches.filter((match) => match.leagueId === league.id);
    const leagueResults = data.results.filter((result) => result.leagueId === league.id);
    return calculateStandings(leaguePlayers, leagueMatches, leagueResults).map((standing) => ({
      ...standing,
      leagueId: league.id,
    }));
  });
}

async function fetchSupabaseRows<T>(path: string): Promise<T[]> {
  const config = getSupabaseConfig();
  if (!config) {
    throw new Error('Supabase public config is missing');
  }

  return fetchPublicRows<T>(`${config.supabaseUrl}/rest/v1/${path}`, {
      apikey: config.supabaseAnonKey,
      Authorization: `Bearer ${config.supabaseAnonKey}`,
      Accept: 'application/json',
  });
}

async function fetchPublicLeagueDataFromSupabase(): Promise<PublicLeagueData> {
  const corePromise = Promise.all([
    fetchSupabaseRows<{ id: string; name: string; is_current: boolean }>('seasons?select=id,name,is_current&order=id.asc'),
    fetchSupabaseRows<SupabaseLeagueRow>('leagues?select=id,season_id,slug,name,sheet_name,class_label,display_order,player_count,rules,is_active&order=display_order.asc'),
    fetchPublicPlayerRows(),
    fetchPublicMatchesRows(),
    fetchSupabaseRows<SupabaseResultRow>('public_results?select=id,league_id,match_id,player1_id,player2_id,source_sheet,source_cells,raw_home_token,raw_away_token,normalized_sets_won,normalized_sets_lost,kind,status,played_on_court,is_forfeit,imported_at,submitted_at,approved_at,source,source_reference,normalized_token&order=league_id.asc,created_at.desc,id.desc'),
    fetchSupabaseRows<SupabaseSponsorRow>('sponsors?select=id,name,logo_text,logo_path,website_url,color_hex,is_active,display_order&order=display_order.asc'),
    // A persons tábla a 000019-es migrációval érkezik; előtte névből képzünk azonosítót.
    fetchPublicPersonRows(),
    fetchPublicPyramid(),
    fetchSupabaseRows<GalleryPhotoRow>(PUBLIC_GALLERY_PATH).then(rows => rows.map(mapGalleryRow)).catch(() => null),
  ]);

  const [seasonRows, leagueRows, playerRows, matchRows, resultRows, sponsorRows, personRows, pyramid, gallery] = await corePromise;
  const seasons = seasonRows.map(row => ({ id: row.id, name: row.name, isCurrent: row.is_current }));
  const seasonNameById = new Map(seasons.map(season => [season.id, season.name]));

  const playerIdsByLeagueId = new Map<string, string[]>();
  const mappedPlayers = playerRows
    .filter((row) => row.active)
    .map(mapPlayerRow);
  const { players: activePlayers, persons } = derivePersonsFromPlayers(mappedPlayers, personRows ?? []);

  for (const player of activePlayers) {
    const leaguePlayers = playerIdsByLeagueId.get(player.leagueId ?? '');
    if (leaguePlayers) {
      leaguePlayers.push(player.id);
    } else if (player.leagueId) {
      playerIdsByLeagueId.set(player.leagueId, [player.id]);
    }
  }

  const approvedResultRows = resultRows
    .filter((row) => row.status === 'approved')
    .map((row) => row);
  const approvedResultByMatchId = new Map(approvedResultRows.map((row) => [row.match_id, row] as const));

  const leagues = leagueRows.map((row) => mapLeagueRow(row, playerIdsByLeagueId.get(row.id) ?? [], seasonNameById.get(row.season_id)));
  const matches = matchRows.map((row) => mapMatchRow(row, approvedResultByMatchId));
  const results = approvedResultRows.map(mapResultRow);
  const standings = buildFallbackStandings({
    leagues,
    players: activePlayers,
    matches,
    results,
  });

  return {
    seasons,
    leagues,
    players: activePlayers,
    matches,
    results,
    standings,
    sponsors: sponsorRows.map(mapSponsorRow),
    persons,
    hasPersonTable: personRows !== null,
    pyramid,
    gallery,
  };
}

/** A Piramis állása és meccsei; a 000022-es migráció előtt null. */
async function fetchPublicPyramid(): Promise<PyramidData | null> {
  try {
    const [rows, matchRows] = await Promise.all([
      fetchSupabaseRows<PyramidRow>(PUBLIC_PYRAMID_PATH),
      fetchSupabaseRows<PyramidMatchRow>(PUBLIC_PYRAMID_MATCHES_PATH),
    ]);
    return { entries: rows.map(mapPyramidRow), matches: matchRows.map(mapPyramidMatchRow) };
  } catch {
    return null;
  }
}

/**
 * Személyek a képpel és a születési évvel (000020, 000024). A régebbi sémán
 * a hiányzó oszlopok nélkül, a 000019 előtt null.
 */
async function fetchPublicPersonRows(): Promise<Array<Pick<Person, 'id' | 'name' | 'photoUrl' | 'photoPath' | 'birthYear'>> | null> {
  type Row = { id: string; name: string; photo_path?: string | null; birth_year?: number | null };
  const selects = ['id,name,photo_path,birth_year', 'id,name,photo_path', 'id,name'];
  for (const select of selects) {
    try {
      const rows = await fetchSupabaseRows<Row>(`public_persons?select=${select}&order=id.asc`);
      return rows.map(row => ({
        id: row.id,
        name: row.name,
        ...(row.photo_path ? { photoUrl: getPlayerPhotoUrl(row.photo_path), photoPath: row.photo_path } : {}),
        ...(row.birth_year ? { birthYear: row.birth_year } : {}),
      }));
    } catch {
      // Következő, régebbi séma.
    }
  }
  return null;
}

async function fetchPublicPlayerRows(): Promise<SupabasePlayerRow[]> {
  const basePath = 'public_players?select=id,league_id,name,source_sheet_name,header_cell,row_cell,order_index,active&order=league_id.asc,order_index.asc';
  try {
    return await fetchSupabaseRows<SupabasePlayerRow>(basePath.replace(',active&', ',active,person_id&'));
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (message.includes('status 400')) {
      return fetchSupabaseRows<SupabasePlayerRow>(basePath);
    }
    throw error;
  }
}

async function fetchPublicMatchesRows(): Promise<SupabaseMatchRow[]> {
  const basePath = 'public_matches?select=id,league_id,player1_id,player2_id,round_number,source_cell,reverse_source_cell,status,submission_type,submitted_score_home,submitted_score_away,submitted_at,approved_at&order=league_id.asc,round_number.asc,id.asc';
  const extendedPath = 'public_matches?select=id,league_id,player1_id,player2_id,submitted_player1_id,submitted_player2_id,round_number,source_cell,reverse_source_cell,status,submission_type,submitted_score_home,submitted_score_away,submitted_is_walkover,submitted_at,approved_at,submitted_by,submitter_name,submitter_contact,comment,approved_by,match_date,court&order=league_id.asc,round_number.asc,id.asc';

  try {
    return await fetchSupabaseRows<SupabaseMatchRow>(extendedPath);
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (message.includes('status 400')) {
      return fetchSupabaseRows<SupabaseMatchRow>(basePath);
    }

    throw error;
  }
}

const LOCAL_SNAPSHOT_KEY = 'arasz-squash-public-data-snapshot-v3';

export function readPublicLeagueDataSnapshot(): PublicLeagueData | null {
  if (typeof window === 'undefined') {
    return null;
  }

  try {
    const raw = window.localStorage.getItem(LOCAL_SNAPSHOT_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw) as PublicLeagueData;
    return ['seasons', 'leagues', 'players', 'matches', 'results', 'standings', 'sponsors', 'persons']
      .every(key => Array.isArray(data[key])) ? data : null;
  } catch {
    return null;
  }
}

function writePublicLeagueDataSnapshot(data: PublicLeagueData) {
  if (typeof window === 'undefined') {
    return;
  }

  try {
    window.localStorage.setItem(LOCAL_SNAPSHOT_KEY, JSON.stringify(data));
  } catch {
    // A gyorsítótár írása nem kritikus, hiba esetén egyszerűen kihagyjuk.
  }
}

export async function loadPublicLeagueData(): Promise<PublicLeagueData> {
  if (publicLeagueDataCache && !publicLeagueDataIsStale) {
    return publicLeagueDataCache;
  }

  if (publicLeagueDataPromise) {
    return publicLeagueDataPromise;
  }

  publicLeagueDataPromise = fetchPublicLeagueDataFromSupabase();

  try {
    publicLeagueDataCache = await publicLeagueDataPromise;
    publicLeagueDataIsStale = false;
    writePublicLeagueDataSnapshot(publicLeagueDataCache);
    return publicLeagueDataCache;
  } finally {
    publicLeagueDataPromise = null;
  }
}

export function getPublicLeagueDataCache() {
  return publicLeagueDataCache;
}

export function clearPublicLeagueDataCache() {
  publicLeagueDataCache = null;
  publicLeagueDataPromise = null;
  publicLeagueDataIsStale = false;
}
