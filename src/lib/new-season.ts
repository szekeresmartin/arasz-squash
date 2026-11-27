// Új bajnokság előkészítése: feljutás/kiesés javaslat, körmérkőzéses
// sorsolás és az admin_create_season RPC-nek küldött adatcsomag.
// Tiszta függvények, hogy a regressziós teszt is ellenőrizhesse őket.

export type Movement = 'stay' | 'up' | 'down' | 'new' | 'manual';

export type RosterEntry = {
  /** A varázslón belüli egyedi kulcs. */
  key: string;
  personId: string;
  /** Igaz, ha a személy még nincs az adatbázisban (új nevező). */
  isNewPerson: boolean;
  /** A ligában megjelenő név (pl. „Nagy Zoltán2”). */
  name: string;
  movement: Movement;
  previousLeagueName?: string;
  previousPosition?: number;
};

export type PreviousLeague = {
  name: string;
  /** Helyezés szerinti sorrendben. */
  standings: Array<{ playerId: string; personId: string; name: string; position: number }>;
};

/** A határ i: az i. és az (i+1). liga között. up = alulról feljutók, down = felülről kiesők. */
export type BoundaryRule = { up: number; down: number };

export function leagueLetter(index: number): string {
  return String.fromCharCode(97 + index);
}

export function leagueName(index: number): string {
  return `${leagueLetter(index).toUpperCase()} liga`;
}

export function leagueClassLabel(index: number): string {
  return `${index + 1}. osztály`;
}

/**
 * Javasolt új névsorok: minden liga megtartja a maradókat, felülről
 * megkapja a kiesőket, alulról a feljutókat. Sorrend (= kiemelés):
 * kiesők, maradók a helyezésük szerint, feljutók.
 */
export function proposeRosters(previous: PreviousLeague[], boundaries: BoundaryRule[]): RosterEntry[][] {
  const toEntry = (
    league: PreviousLeague,
    row: PreviousLeague['standings'][number],
    movement: Movement,
  ): RosterEntry => ({
    key: `prev:${row.playerId}`,
    personId: row.personId,
    isNewPerson: false,
    name: row.name,
    movement,
    previousLeagueName: league.name,
    previousPosition: row.position,
  });

  const splits = previous.map((league, index) => {
    const rows = league.standings;
    const upCount = index > 0 ? Math.min(boundaries[index - 1]?.up ?? 0, rows.length) : 0;
    const downCount = index < previous.length - 1 ? Math.min(boundaries[index]?.down ?? 0, rows.length - upCount) : 0;
    return {
      up: rows.slice(0, upCount).map(row => toEntry(league, row, 'up')),
      stay: rows.slice(upCount, rows.length - downCount).map(row => toEntry(league, row, 'stay')),
      down: rows.slice(rows.length - downCount).map(row => toEntry(league, row, 'down')),
    };
  });

  return previous.map((_, index) => [
    ...(index > 0 ? splits[index - 1].down : []),
    ...splits[index].stay,
    ...(index < previous.length - 1 ? splits[index + 1].up : []),
  ]);
}

export type ScheduledPair = { round: number; home: string; away: string };

/**
 * Körmérkőzés („circle method”): páros létszámnál n-1, páratlannál n forduló,
 * ilyenkor fordulónként egy játékos pihen. Mindenki mindenkivel egyszer játszik.
 */
export function generateRoundRobin(ids: string[]): { pairs: ScheduledPair[]; byes: Array<{ round: number; id: string }> } {
  const slots: Array<string | null> = [...ids];
  if (slots.length % 2 === 1) slots.push(null);
  const size = slots.length;
  const pairs: ScheduledPair[] = [];
  const byes: Array<{ round: number; id: string }> = [];
  if (size < 2) return { pairs, byes };

  let rotation = slots.slice();
  for (let round = 1; round < size; round += 1) {
    for (let i = 0; i < size / 2; i += 1) {
      const a = rotation[i];
      const b = rotation[size - 1 - i];
      if (a === null || b === null) {
        const resting = a ?? b;
        if (resting) byes.push({ round, id: resting });
        continue;
      }
      // Az első pár hazai/vendég oldala fordulónként váltakozik.
      const swap = i === 0 ? round % 2 === 0 : i % 2 === 1;
      pairs.push({ round, home: swap ? b : a, away: swap ? a : b });
    }
    rotation = [rotation[0], rotation[size - 1], ...rotation.slice(1, size - 1)];
  }
  return { pairs, byes };
}

export function shuffled<T>(items: T[], random: () => number = Math.random): T[] {
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export type NewSeasonInput = {
  seasonNumber: number;
  seasonName: string;
  startsAt?: string;
  leagues: Array<{ rules: string; entries: RosterEntry[] }>;
  activate: boolean;
};

export type NewSeasonPayload = {
  season: { id: string; slug: string; name: string; starts_at: string | null };
  persons: Array<{ id: string; name: string; note: string }>;
  leagues: Array<{ id: string; slug: string; name: string; class_label: string; display_order: number; player_count: number; rules: string }>;
  players: Array<{ id: string; league_id: string; name: string; order_index: number; person_id: string }>;
  matches: Array<{ id: string; league_id: string; player1_id: string; player2_id: string; round_number: number }>;
  activate: boolean;
};

export function seasonIds(seasonNumber: number) {
  return {
    seasonId: `season-${seasonNumber}`,
    seasonSlug: `${seasonNumber}-liga`,
    leagueId: (index: number) => `league-${seasonNumber}-${leagueLetter(index)}`,
    leagueSlug: (index: number) => `${seasonNumber}-${leagueLetter(index)}-liga`,
  };
}

export function buildNewSeasonPayload(input: NewSeasonInput): NewSeasonPayload {
  const ids = seasonIds(input.seasonNumber);
  const persons = new Map<string, { id: string; name: string; note: string }>();
  const leagues: NewSeasonPayload['leagues'] = [];
  const players: NewSeasonPayload['players'] = [];
  const matches: NewSeasonPayload['matches'] = [];

  input.leagues.forEach((league, index) => {
    const leagueId = ids.leagueId(index);
    const letter = leagueLetter(index);
    leagues.push({
      id: leagueId,
      slug: ids.leagueSlug(index),
      name: leagueName(index),
      class_label: leagueClassLabel(index),
      display_order: index + 1,
      player_count: league.entries.length,
      rules: league.rules,
    });
    const playerIdByKey = new Map<string, string>();
    league.entries.forEach((entry, order) => {
      const playerId = `player-${input.seasonNumber}-${letter}-${order + 1}`;
      playerIdByKey.set(entry.key, playerId);
      players.push({ id: playerId, league_id: leagueId, name: entry.name.trim(), order_index: order + 1, person_id: entry.personId });
      if (entry.isNewPerson) persons.set(entry.personId, { id: entry.personId, name: entry.name.trim(), note: '' });
    });
    const { pairs } = generateRoundRobin(league.entries.map(entry => entry.key));
    pairs.forEach((pair, matchIndex) => {
      matches.push({
        id: `match-${input.seasonNumber}-${letter}-${matchIndex + 1}`,
        league_id: leagueId,
        player1_id: playerIdByKey.get(pair.home)!,
        player2_id: playerIdByKey.get(pair.away)!,
        round_number: pair.round,
      });
    });
  });

  return {
    season: { id: ids.seasonId, slug: ids.seasonSlug, name: input.seasonName.trim(), starts_at: input.startsAt || null },
    persons: [...persons.values()],
    leagues,
    players,
    matches,
    activate: input.activate,
  };
}

export type RosterIssue = { level: 'error' | 'warning'; message: string };

export function validateRosters(leagues: Array<{ entries: RosterEntry[] }>): RosterIssue[] {
  const issues: RosterIssue[] = [];
  const seenPersons = new Map<string, number>();
  const personIdByName = new Map<string, string>();
  leagues.forEach((league, index) => {
    if (league.entries.length < 2) {
      issues.push({ level: 'error', message: `${leagueName(index)}: legalább 2 játékos kell.` });
    }
    for (const entry of league.entries) {
      if (!entry.name.trim()) issues.push({ level: 'error', message: `${leagueName(index)}: üres név.` });
      const previousLeague = seenPersons.get(entry.personId);
      if (previousLeague !== undefined) {
        issues.push({ level: 'error', message: `${entry.name} kétszer szerepel (${leagueName(previousLeague)} és ${leagueName(index)}).` });
      }
      seenPersons.set(entry.personId, index);
      const nameKey = entry.name.trim().toLowerCase();
      const namedPerson = personIdByName.get(nameKey);
      if (namedPerson && namedPerson !== entry.personId) {
        issues.push({ level: 'warning', message: `Két különböző játékos azonos névvel: „${entry.name}”. A tabellában érdemes megkülönböztetni (pl. „${entry.name.trim()}2”).` });
      }
      personIdByName.set(nameKey, entry.personId);
    }
  });
  return issues;
}
