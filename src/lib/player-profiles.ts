import { HISTORY_LEAGUES, HISTORY_SEASONS } from '../data/leagueHistory';
import type { League, Match, Person, Player, Result, Season, Standing } from '../types';
import { HISTORY_NAME_ALIASES, normalizeName, personSlug } from './persons';
import type { PyramidData } from './pyramid';

type ProfileSourceData = {
  seasons: Season[];
  leagues: League[];
  players: Player[];
  matches: Match[];
  results: Result[];
  standings: Standing[];
  persons: Person[];
  pyramid?: PyramidData | null;
};

export type ProfilePyramidMatch = {
  id: string;
  date: string;
  role: 'challenger' | 'defender';
  opponentPersonId: string;
  opponentName: string;
  /** A meccs idején elfoglalt helyek. */
  ownPosition: number;
  opponentPosition: number;
  status: 'played' | 'pending';
  setsFor: number;
  setsAgainst: number;
  won: boolean;
  walkover: boolean;
  swapped: boolean;
};

export type ProfilePyramid = {
  position?: number;
  size: number;
  matches: ProfilePyramidMatch[];
  matchesPlayed: number;
  wins: number;
  losses: number;
  setsWon: number;
  setsLost: number;
  walkovers: number;
};

export type ProfileMatch = {
  id: string;
  round: number;
  opponentName: string;
  opponentPersonId?: string;
  status: 'played' | 'pending' | 'planned';
  setsFor?: number;
  setsAgainst?: number;
  won?: boolean;
  walkover?: boolean;
  points?: number;
};

export type ProfileSeason = {
  playerId: string;
  entryName: string;
  leagueId: string;
  leagueName: string;
  classLabel?: string;
  leagueOrder: number;
  seasonId: string;
  seasonName: string;
  seasonNumber: number;
  isCurrent: boolean;
  position?: number;
  leagueSize: number;
  matchesPlayed: number;
  wins: number;
  losses: number;
  setsWon: number;
  setsLost: number;
  points: number;
  remaining: number;
  matches: ProfileMatch[];
};

export type ProfileHonour = {
  seasonNumber: number;
  seasonLabel: string;
  leagueTitle: string;
  place: number;
};

export type PlayerProfile = {
  id: string;
  name: string;
  seasons: ProfileSeason[];
  honours: ProfileHonour[];
  /** A Piramis ranglista: hely és kihívásos meccsek (ha szerepel benne). */
  pyramid?: ProfilePyramid;
  totals: {
    matchesPlayed: number;
    wins: number;
    losses: number;
    setsWon: number;
    setsLost: number;
    walkovers: number;
  };
};

export type PlayerDirectory = {
  profiles: PlayerProfile[];
  byId: Map<string, PlayerProfile>;
  personIdByPlayerId: Map<string, string>;
  /** A liga történetében szereplő név → személy (ha egyértelmű). */
  historyPersonId: (name: string) => string | undefined;
};

export function parseSeasonNumber(label: string): number | undefined {
  const match = label.match(/^\s*(\d+)\./);
  return match ? Number(match[1]) : undefined;
}

function cleanHistoryLabel(label: string) {
  return label.replace(/\s*\(.*\)\s*$/, '');
}

const cache = new WeakMap<object, PlayerDirectory>();

export function getPlayerDirectory(data: ProfileSourceData): PlayerDirectory {
  const cached = cache.get(data);
  if (cached) return cached;
  const directory = buildPlayerDirectory(data);
  cache.set(data, directory);
  return directory;
}

function buildPlayerDirectory(data: ProfileSourceData): PlayerDirectory {
  const seasonById = new Map(data.seasons.map(season => [season.id, season]));
  const leagueById = new Map(data.leagues.map(league => [league.id, league]));
  const playerById = new Map(data.players.map(player => [player.id, player]));
  const personIdByPlayerId = new Map(data.players.map(player => [player.id, player.personId ?? personSlug(player.name)]));
  const resultByMatchId = new Map(data.results.filter(r => r.status === 'approved').map(r => [r.matchId, r]));
  const standingByPlayerId = new Map(data.standings.map(s => [s.playerId, s]));
  const leagueSize = new Map<string, number>();
  for (const player of data.players) {
    if (player.leagueId) leagueSize.set(player.leagueId, (leagueSize.get(player.leagueId) ?? 0) + 1);
  }
  const matchesByPlayerId = new Map<string, Match[]>();
  for (const match of data.matches) {
    for (const id of [match.player1Id, match.player2Id]) {
      const list = matchesByPlayerId.get(id) ?? [];
      list.push(match);
      matchesByPlayerId.set(id, list);
    }
  }

  const seasonNumber = (season: Season | undefined, fallback: number) =>
    (season && parseSeasonNumber(season.name)) ?? fallback;

  const buildSeason = (player: Player): ProfileSeason | null => {
    const league = player.leagueId ? leagueById.get(player.leagueId) : undefined;
    if (!league) return null;
    const season = league.seasonId ? seasonById.get(league.seasonId) : undefined;
    const matches: ProfileMatch[] = [];
    let wins = 0, losses = 0, setsWon = 0, setsLost = 0, points = 0, remaining = 0;

    for (const match of matchesByPlayerId.get(player.id) ?? []) {
      const opponentId = match.player1Id === player.id ? match.player2Id : match.player1Id;
      const opponent = playerById.get(opponentId);
      const result = resultByMatchId.get(match.id);
      const entry: ProfileMatch = {
        id: match.id,
        round: match.round,
        opponentName: opponent?.name ?? 'Ismeretlen',
        opponentPersonId: opponent ? personIdByPlayerId.get(opponent.id) : undefined,
        status: result ? 'played' : match.status === 'Beküldve' ? 'pending' : 'planned',
      };
      if (result) {
        const isHome = result.player1Id === player.id;
        const setsFor = isHome ? result.normalizedSetsWon : result.normalizedSetsLost;
        const setsAgainst = isHome ? result.normalizedSetsLost : result.normalizedSetsWon;
        const won = setsFor > setsAgainst;
        const walkover = result.kind === 'walkover';
        entry.setsFor = setsFor;
        entry.setsAgainst = setsAgainst;
        entry.won = won;
        entry.walkover = walkover;
        entry.points = won ? 5 : walkover ? 0 : setsFor + 1;
        if (won) wins += 1; else losses += 1;
        if (!walkover) { setsWon += setsFor; setsLost += setsAgainst; }
        points += entry.points;
      } else if (match.status !== 'Elutasítva') {
        remaining += 1;
      }
      matches.push(entry);
    }

    matches.sort((a, b) => (a.round || 99) - (b.round || 99) || a.opponentName.localeCompare(b.opponentName, 'hu'));
    const standing = standingByPlayerId.get(player.id);
    return {
      playerId: player.id,
      entryName: player.name,
      leagueId: league.id,
      leagueName: league.name,
      classLabel: league.classLabel,
      leagueOrder: league.displayOrder ?? 0,
      seasonId: league.seasonId ?? '',
      seasonName: season?.name ?? league.season,
      seasonNumber: seasonNumber(season, 0),
      isCurrent: season?.isCurrent ?? league.isActive,
      position: standing?.position,
      leagueSize: leagueSize.get(league.id) ?? 0,
      matchesPlayed: wins + losses,
      wins, losses, setsWon, setsLost, points, remaining,
      matches,
    };
  };

  const profiles = new Map<string, PlayerProfile>();
  const ensureProfile = (id: string, name: string) => {
    let profile = profiles.get(id);
    if (!profile) {
      profile = {
        id, name, seasons: [], honours: [],
        totals: { matchesPlayed: 0, wins: 0, losses: 0, setsWon: 0, setsLost: 0, walkovers: 0 },
      };
      profiles.set(id, profile);
    }
    return profile;
  };

  for (const person of data.persons) ensureProfile(person.id, person.name);
  for (const player of data.players) {
    const personId = personIdByPlayerId.get(player.id)!;
    const profile = ensureProfile(personId, player.name);
    const season = buildSeason(player);
    if (season) profile.seasons.push(season);
  }

  // Piramis: aktuális hely és a kihívásos meccsek (a jóváhagyásra várók is).
  const pyramidEntries = data.pyramid?.entries ?? [];
  const pyramidNameById = new Map(pyramidEntries.map(entry => [entry.personId, entry.name]));
  const emptyPyramid = (): ProfilePyramid => ({
    size: pyramidEntries.length, matches: [], matchesPlayed: 0, wins: 0, losses: 0, setsWon: 0, setsLost: 0, walkovers: 0,
  });
  for (const entry of pyramidEntries) {
    const profile = ensureProfile(entry.personId, entry.name);
    profile.pyramid = { ...emptyPyramid(), position: entry.position };
  }
  for (const match of data.pyramid?.matches ?? []) {
    const sides = [
      { personId: match.challengerPersonId, role: 'challenger' as const, opponentId: match.defenderPersonId,
        own: match.challengerPosition, other: match.defenderPosition, setsFor: match.challengerSets, setsAgainst: match.defenderSets },
      { personId: match.defenderPersonId, role: 'defender' as const, opponentId: match.challengerPersonId,
        own: match.defenderPosition, other: match.challengerPosition, setsFor: match.defenderSets, setsAgainst: match.challengerSets },
    ];
    for (const side of sides) {
      const profile = ensureProfile(side.personId, pyramidNameById.get(side.personId) ?? side.personId);
      const pyramid = profile.pyramid ??= emptyPyramid();
      const played = match.status === 'approved';
      const won = side.setsFor > side.setsAgainst;
      pyramid.matches.push({
        id: match.id,
        date: match.playedOn ?? match.createdAt.slice(0, 10),
        role: side.role,
        opponentPersonId: side.opponentId,
        opponentName: pyramidNameById.get(side.opponentId) ?? profiles.get(side.opponentId)?.name ?? side.opponentId,
        ownPosition: side.own,
        opponentPosition: side.other,
        status: played ? 'played' : 'pending',
        setsFor: side.setsFor,
        setsAgainst: side.setsAgainst,
        won,
        walkover: match.isWalkover,
        swapped: match.swapped,
      });
      if (!played) continue;
      pyramid.matchesPlayed += 1;
      if (won) pyramid.wins += 1; else pyramid.losses += 1;
      if (match.isWalkover) pyramid.walkovers += 1;
      else { pyramid.setsWon += side.setsFor; pyramid.setsLost += side.setsAgainst; }
    }
  }
  for (const profile of profiles.values()) {
    profile.pyramid?.matches.sort((a, b) => b.date.localeCompare(a.date));
  }

  // Liga története: nevek → személyek. Kétértelmű névnél nem rendelünk.
  const personsByName = new Map<string, string[]>();
  for (const profile of profiles.values()) {
    const key = normalizeName(profile.name);
    personsByName.set(key, [...(personsByName.get(key) ?? []), profile.id]);
  }
  const historyPersonCache = new Map<string, string | undefined>();
  const historyPersonId = (rawName: string) => {
    if (historyPersonCache.has(rawName)) return historyPersonCache.get(rawName);
    const canonical = HISTORY_NAME_ALIASES[rawName.trim()] ?? rawName.trim();
    const candidates = personsByName.get(normalizeName(canonical)) ?? [];
    let id: string | undefined;
    if (candidates.length === 1) {
      id = candidates[0];
    } else if (candidates.length === 0) {
      const slug = personSlug(canonical);
      if (!profiles.has(slug)) {
        ensureProfile(slug, canonical);
        personsByName.set(normalizeName(canonical), [slug]);
        id = slug;
      }
    }
    historyPersonCache.set(rawName, id);
    return id;
  };

  const historySeasonNumbers = new Set<number>();
  HISTORY_SEASONS.forEach((label, index) => {
    const number = parseSeasonNumber(label) ?? index + 1;
    historySeasonNumbers.add(number);
    for (const league of HISTORY_LEAGUES) {
      league.placements.forEach((placement, placeIndex) => {
        const name = placement.values[index];
        if (!name) return;
        const id = historyPersonId(name);
        if (!id) return;
        profiles.get(id)!.honours.push({
          seasonNumber: number,
          seasonLabel: cleanHistoryLabel(label),
          leagueTitle: league.title,
          place: placeIndex + 1,
        });
      });
    }
  });

  for (const profile of profiles.values()) {
    profile.seasons.sort((a, b) => b.seasonNumber - a.seasonNumber || a.leagueOrder - b.leagueOrder);
    for (const season of profile.seasons) {
      profile.totals.matchesPlayed += season.matchesPlayed;
      profile.totals.wins += season.wins;
      profile.totals.losses += season.losses;
      profile.totals.setsWon += season.setsWon;
      profile.totals.setsLost += season.setsLost;
      profile.totals.walkovers += season.matches.filter(m => m.walkover).length;
      // A történeti táblán túli, lezárt szezonok díjazottjai a tabellából.
      const podiumSize = season.leagueOrder === 1 ? 3 : 2;
      if (!season.isCurrent && !historySeasonNumbers.has(season.seasonNumber) && season.position && season.position <= podiumSize && season.matchesPlayed > 0) {
        profile.honours.push({
          seasonNumber: season.seasonNumber,
          seasonLabel: season.seasonName,
          leagueTitle: season.leagueName,
          place: season.position,
        });
      }
    }
    profile.honours.sort((a, b) => b.seasonNumber - a.seasonNumber || a.place - b.place);
    // A Piramis-meccsek az összesítőbe beleszámítanak.
    if (profile.pyramid) {
      profile.totals.matchesPlayed += profile.pyramid.matchesPlayed;
      profile.totals.wins += profile.pyramid.wins;
      profile.totals.losses += profile.pyramid.losses;
      profile.totals.setsWon += profile.pyramid.setsWon;
      profile.totals.setsLost += profile.pyramid.setsLost;
      profile.totals.walkovers += profile.pyramid.walkovers;
    }
  }

  const sorted = [...profiles.values()].sort((a, b) => a.name.localeCompare(b.name, 'hu'));
  return {
    profiles: sorted,
    byId: profiles,
    personIdByPlayerId,
    historyPersonId,
  };
}
