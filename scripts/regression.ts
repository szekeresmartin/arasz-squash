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
  console.log('Regression checks passed: season, schedule, history, routes, standings, pagination, admin player preservation');
} finally {
  globalThis.fetch = originalFetch;
  fs.rmSync(temporaryDirectory, { recursive: true, force: true });
}
