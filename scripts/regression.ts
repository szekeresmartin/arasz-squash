import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build } from 'esbuild';
import { calculateStandings } from '../src/lib/standings';
import { fetchPublicRows } from '../src/lib/public-fetch';
import { parseScheduleCsv } from '../src/lib/schedule-import';
import { getLeaguePath, resolveViewFromPath } from '../src/lib/routing';
import { HISTORY_LEAGUES, HISTORY_SEASONS } from '../src/data/leagueHistory';
import season from '../data/seasons/season-16.json';
import type { Result } from '../src/types';
import { buildNewSeasonPayload, generateRoundRobin, proposeRosters, validateRosters } from '../src/lib/new-season';
import { derivePersonsFromPlayers, findPersonMatches, personSlug, uniquePersonId } from '../src/lib/persons';
import { getPlayerDirectory } from '../src/lib/player-profiles';
import { formatBirthYear, isValidBirthYear } from '../src/lib/birth-year';
import { canChallenge, isValidPyramidScore, pyramidCell, pyramidRows, pyramidTargets } from '../src/lib/pyramid';

const originalFetch = globalThis.fetch;
const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'arasz-regression-'));
try {
  assert.equal(season.players.find(player => player.id === 'player-16-c-8')?.name, 'Bernáth Norbert');
  assert.equal(season.players.find(player => player.id === 'player-16-e-4')?.name, 'Hajba Zoé');
  assert.equal(season.players.some(player => ['Bíró Zoltán', 'Hajba Zóé'].includes(player.name)), false);
  for (const league of season.leagues) {
    const players = season.players.filter(player => player.league_id === league.id);
    const matches = season.matches.filter(match => match.league_id === league.id);
    assert.equal(matches.length, players.length * (players.length - 1) / 2);
    assert.equal(new Set(matches.map(match => [match.player1_id, match.player2_id].sort().join(':'))).size, matches.length);
    for (const week of new Set(matches.map(match => match.round_number))) {
      const playing = matches.filter(match => match.round_number === week).flatMap(match => [match.player1_id, match.player2_id]);
      assert.equal(new Set(playing).size, playing.length);
      const missing = players.filter(player => !playing.includes(player.id)).map(player => player.id);
      assert.deepEqual(missing, season.byes.filter(bye => bye.leagueId === league.id && bye.round === week).map(bye => bye.playerId));
    }
    for (const tab of ['tabella', 'sorsolas', 'eredmeny_bekuldese'] as const) {
      const route = new URL(getLeaguePath(league.id, tab), 'https://example.test');
      assert.equal(resolveViewFromPath(route.pathname, route.search).selectedLeagueId, league.id);
      assert.equal(resolveViewFromPath(route.pathname, route.search).selectedSubTab, tab);
    }
  }
  assert.equal(resolveViewFromPath('/bajnoksag/l_123', '').selectedLeagueId, 'l_123');
  assert.doesNotThrow(() => resolveViewFromPath('/bajnoksag/%E0%A4', ''));
  assert.equal(HISTORY_SEASONS.at(-1), '15. liga (41 induló)');
  for (const league of HISTORY_LEAGUES) {
    for (const [index, placement] of league.placements.entries()) {
      assert.equal(placement.values.length, HISTORY_SEASONS.length);
      assert.equal(placement.values.at(-1), season.previousSeasonHistory.placements[league.id]?.[index] ?? null);
    }
  }
  const players = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }];
  const result: Result = { id: 'r', matchId: 'm', leagueId: 'l', player1Id: 'a', player2Id: 'b',
    normalizedSetsWon: 5, normalizedSetsLost: 0, kind: 'score', status: 'approved',
    sourceSheet: '', sourceCells: [], rawHomeToken: '5/0' };
  let standings = calculateStandings(players, [], [result]);
  assert.deepEqual(standings.map(row => [row.basePoints, row.setsWon, row.setsLost]), [[5, 5, 0], [1, 0, 5]]);
  standings = calculateStandings(players, [], [{ ...result, kind: 'walkover' }]);
  assert.deepEqual(standings.map(row => [row.basePoints, row.setsWon, row.setsLost]), [[5, 0, 0], [0, 0, 0]]);
  assert.deepEqual(calculateStandings(players, [], []).map(row => row.position), [1, 1]);
  const csvPlayers = [
    { id: 'old-a', name: 'A', leagueId: 'old' }, { id: 'old-b', name: 'B', leagueId: 'old' },
    { id: 'new-a', name: 'A', leagueId: 'new' }, { id: 'new-b', name: 'B', leagueId: 'new' },
  ];
  const csv = 'Forduló,Hazai,Vendég,Dátum,Pálya\n1,A,B,2026-10-01,1';
  const csvRows = parseScheduleCsv(csv, 'new', csvPlayers, []);
  assert.equal(csvRows[0].isValid, true);
  assert.deepEqual([csvRows[0].player1Id, csvRows[0].player2Id], ['new-a', 'new-b']);
  assert.equal(parseScheduleCsv(csv + '\n2,B,A,2026-10-02,1', 'new', csvPlayers, [])[1].isValid, false);
  assert.equal(parseScheduleCsv(csv.replace('2026-10-01', '2026-02-30'), 'new', csvPlayers, [])[0].isValid, false);
  assert.equal(parseScheduleCsv(csv, 'other', csvPlayers, [])[0].isValid, false);

  const calls: string[] = [];
  globalThis.fetch = async input => {
    const url = new URL(String(input)); calls.push(url.href);
    const offset = Number(url.searchParams.get('offset'));
    const rows = Array.from({ length: offset === 0 ? 500 : 20 }, (_, i) => ({ id: offset + i }));
    return new Response(JSON.stringify(rows), { status: 200 });
  };
  const rows = await fetchPublicRows<{ id: number }>('https://example.test/rows?order=id.asc', {});
  assert.equal(rows.length, 520);
  assert.equal(rows.at(-1)?.id, 519);
  assert.equal(calls.length, 2);

  // Exercise actual admin requests against a local mock, including prior members.
  const adminPath = path.join(temporaryDirectory, 'admin.mjs');
  await build({ entryPoints: ['src/lib/admin-data.ts'], outfile: adminPath, bundle: true, platform: 'node', format: 'esm',
    define: { 'import.meta.env': JSON.stringify({ VITE_SUPABASE_URL: 'https://example.test', VITE_SUPABASE_ANON_KEY: 'test' }) } });
  const admin = await import(adminPath);
  const writes: Array<{ path: string; method: string; body: any }> = [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    if (init?.method === 'POST' || init?.method === 'PATCH') {
      const body = JSON.parse(String(init.body));
      writes.push({ path: url.pathname, method: init.method, body });
      return new Response(init.headers['Prefer'] === 'return=representation' ? JSON.stringify([body]) : null, { status: 201 });
    }
    const rows = url.pathname.endsWith('/seasons') ? [{ id: 'season-16' }]
      : url.pathname.endsWith('/leagues') ? [{ display_order: 5 }]
      : url.searchParams.get('select') === 'order_index' ? [{ order_index: 9 }]
      : [{ id: 'old-player', name: 'Játékos' }];
    return new Response(JSON.stringify(rows));
  };
  const newLeague = await admin.createLeague('test-token', { name: 'Új liga', rules: '', isActive: true }, ['old-player']);
  assert.notEqual(newLeague.playerIds[0], 'old-player');
  assert.equal(writes.some(write => write.method === 'PATCH'), false);
  assert.equal(writes.find(write => write.path.endsWith('/players'))?.body[0].order_index, 1);
  writes.length = 0;
  await admin.createPlayer('test-token', { id: 'new-player', name: 'Új játékos' }, 'league-16-e');
  assert.equal(writes[0].body.order_index, 10);

  // Új bajnokság: körmérkőzés, feljutás/kiesés, adatcsomag.
  for (let n = 2; n <= 12; n += 1) {
    const ids = Array.from({ length: n }, (_, i) => `p${i}`);
    const { pairs, byes } = generateRoundRobin(ids);
    assert.equal(new Set(pairs.map(pair => [pair.home, pair.away].sort().join())).size, n * (n - 1) / 2);
    assert.equal(new Set(pairs.map(pair => pair.round)).size, n % 2 === 0 ? n - 1 : n);
    assert.equal(byes.length, n % 2 === 0 ? 0 : n);
    for (const round of new Set(pairs.map(pair => pair.round))) {
      const playing = pairs.filter(pair => pair.round === round).flatMap(pair => [pair.home, pair.away]);
      assert.equal(new Set(playing).size, playing.length);
    }
  }
  const previous = ['A', 'B', 'C'].map(letter => ({ name: `${letter} liga`, standings: Array.from({ length: 4 }, (_, i) => (
    { playerId: `${letter}${i}`, personId: `${letter}${i}`, name: `${letter}${i}`, position: i + 1 })) }));
  const proposal = proposeRosters(previous, [{ up: 1, down: 2 }, { up: 2, down: 1 }]);
  assert.deepEqual(proposal.map(league => league.map(entry => entry.name)), [
    ['A0', 'A1', 'B0'], ['A2', 'A3', 'B1', 'B2', 'C0', 'C1'], ['B3', 'C2', 'C3'],
  ]);
  const payload = buildNewSeasonPayload({ seasonNumber: 17, seasonName: '17. liga', activate: false,
    leagues: proposal.map(entries => ({ rules: '', entries })) });
  assert.equal(payload.season.id, 'season-17');
  assert.deepEqual(payload.leagues.map(league => league.id), ['league-17-a', 'league-17-b', 'league-17-c']);
  assert.equal(payload.matches.length, 3 + 15 + 3);
  assert.equal(new Set(payload.matches.map(match => match.id)).size, payload.matches.length);
  assert.ok(payload.matches.every(match => payload.players.some(p => p.id === match.player1_id && p.league_id === match.league_id)));
  for (const league of payload.leagues) {
    const route = new URL(getLeaguePath(league.id), 'https://example.test');
    assert.equal(route.pathname, `/bajnoksag/${league.slug}`);
    assert.equal(resolveViewFromPath(route.pathname, '').selectedLeagueId, league.id);
  }
  assert.equal(validateRosters([{ entries: [proposal[0][0], proposal[0][0]] }]).some(issue => issue.level === 'error'), true);

  // Személyek: az SQL person_slug() szabálya, egyedi azonosítók, névegyezés.
  assert.equal(personSlug('Szűcs Gábor'), 'szucs-gabor');
  assert.equal(personSlug('Nagy Zoltán2'), 'nagy-zoltan2');
  assert.equal(uniquePersonId('Nagy Zoltán', new Set(['nagy-zoltan', 'nagy-zoltan-2'])), 'nagy-zoltan-3');
  const people = [{ id: 'nagy-zoltan1', name: 'Nagy Zoltán1' }, { id: 'nagy-zoltan2', name: 'Nagy Zoltán2' }, { id: 'nemeth-balazs', name: 'Németh Balázs' }];
  assert.deepEqual(findPersonMatches('Nagy Zoltán', people).map(m => m.kind), ['base', 'base']);
  assert.deepEqual(findPersonMatches('Némeh Balázs', people).map(m => m.kind), ['similar']);
  const derived = derivePersonsFromPlayers([
    { id: 'x', name: 'Némeh Balázs', leagueId: 'league-e' }, { id: 'y', name: 'Németh Balázs', leagueId: 'league-16-d' },
  ], []);
  assert.equal(derived.players[0].personId, derived.players[1].personId);
  const nagy = derivePersonsFromPlayers([
    { id: 'n15', name: 'Nagy Zoltán', leagueId: 'league-e' },
    { id: 'n16e', name: 'Nagy Zoltán2', leagueId: 'league-16-e' },
    { id: 'n16d', name: 'Nagy Zoltán1', leagueId: 'league-16-d' },
    { id: 'n17', name: 'Nagy Zoltán', leagueId: 'league-17-e' },
  ], []);
  assert.deepEqual(nagy.players.map(p => p.personId), ['nagy-zoltan2', 'nagy-zoltan2', 'nagy-zoltan1', 'nagy-zoltan']);
  const directory = getPlayerDirectory({ seasons: [{ id: 's', name: '15. liga', isCurrent: false }],
    leagues: [{ id: 'league-a', name: 'A liga', season: '15. liga', seasonId: 's', rules: '', isActive: false, playerIds: [], displayOrder: 1 }],
    players: derived.players.slice(0, 1).map(p => ({ ...p, leagueId: 'league-a' })), matches: [], results: [], standings: [], persons: derived.persons });
  assert.equal(directory.historyPersonId('Szerdahelyi Dani'), 'szerdahelyi-daniel');
  assert.ok(directory.byId.get('weisz-gyorgy')?.honours.some(h => h.place === 1));
  assert.equal(resolveViewFromPath('/jatekos/nagy-zoltan-2', '').selectedPersonId, 'nagy-zoltan-2');

  // Piramis: kihívási szabály (a kép példája: 8 → 7, 4, 5), sorok, eredmény.
  assert.deepEqual(pyramidTargets(8), [4, 5, 7]);
  assert.deepEqual(pyramidTargets(7), [4, 6]);
  assert.deepEqual(pyramidTargets(10), [6, 9]);
  assert.deepEqual(pyramidTargets(2), [1]);
  assert.deepEqual(pyramidTargets(3), [1, 2]);
  assert.deepEqual(pyramidTargets(1), []);
  assert.deepEqual(pyramidTargets(29), [22, 28]);
  assert.deepEqual(pyramidTargets(36), [28, 35]);
  assert.deepEqual(pyramidCell(36), { row: 8, index: 7 });
  assert.equal(canChallenge(13, 8), true);
  assert.equal(canChallenge(13, 7), false);
  assert.deepEqual(pyramidRows(Array.from({ length: 11 }, (_, i) => ({ position: 11 - i }))).map(row => row.length), [1, 2, 3, 4, 1]);
  assert.equal(isValidPyramidScore(3, 2), true);
  assert.equal(isValidPyramidScore(3, 3), false);
  assert.equal(isValidPyramidScore(2, 1), false);
  assert.equal(resolveViewFromPath('/piramis', '').view, 'pyramid');
  const pyramidDirectory = getPlayerDirectory({
    seasons: [], leagues: [], players: [], matches: [], results: [], standings: [],
    persons: [{ id: 'a', name: 'Aa' }, { id: 'b', name: 'Bb' }],
    pyramid: {
      entries: [{ personId: 'b', position: 1, name: 'Bb' }, { personId: 'a', position: 2, name: 'Aa' }],
      matches: [
        { id: 'm1', challengerPersonId: 'a', defenderPersonId: 'b', challengerPosition: 2, defenderPosition: 1, challengerSets: 3, defenderSets: 1,
          isWalkover: false, status: 'approved', swapped: true, createdAt: '2026-11-01T10:00:00Z', playedOn: '2026-11-01' },
        { id: 'm2', challengerPersonId: 'a', defenderPersonId: 'b', challengerPosition: 2, defenderPosition: 1, challengerSets: 3, defenderSets: 0,
          isWalkover: true, status: 'pending', swapped: false, createdAt: '2026-11-20T10:00:00Z' },
      ],
    },
  });
  const pa = pyramidDirectory.byId.get('a')!;
  assert.equal(pa.pyramid?.position, 2);
  assert.equal(pa.pyramid?.matches.length, 2);
  assert.deepEqual([pa.totals.matchesPlayed, pa.totals.wins, pa.totals.setsWon, pa.totals.setsLost], [1, 1, 3, 1]);
  assert.equal(pyramidDirectory.byId.get('b')!.totals.losses, 1);
  assert.equal(pa.seasons.length, 0);

  // Születési év: csak évszám, 1930 és (idei év - 6) között.
  const now = new Date('2026-11-27T12:00:00Z');
  assert.equal(isValidBirthYear(1985, now), true);
  assert.equal(isValidBirthYear(1929, now), false);
  assert.equal(isValidBirthYear(2021, now), false);
  assert.equal(isValidBirthYear(1985.5, now), false);
  assert.equal(formatBirthYear(1985, now), '1985 (idén 41 éves)');

  console.log('Regression checks passed: season, schedule, history, routes, standings, pagination, admin player preservation, new season, persons, pyramid, birth year');
} finally {
  globalThis.fetch = originalFetch;
  fs.rmSync(temporaryDirectory, { recursive: true, force: true });
}
