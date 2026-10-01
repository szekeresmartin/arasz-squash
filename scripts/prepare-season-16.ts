import assert from 'node:assert/strict';
import fs from 'node:fs';
import { resolve } from 'node:path';
import manifest from '../data/seasons/season-16.json';

const apply = process.argv.includes('--apply');
const activate = process.argv.includes('--activate');
const prepareCurrent = process.argv.includes('--prepare-current');
const oldSeasonId = 'season-2026-tavasz-nyar';
const approvedNameCorrections = new Map([
  ['player-16-c-8', 'Bíró Zoltán'],
  ['player-16-e-4', 'Hajba Zóé'],
]);
const summary = {
  season: manifest.season.name, leagues: manifest.leagues.length,
  players: manifest.players.length, matches: manifest.matches.length,
  unresolvedNames: manifest.unresolvedNames,
};
assert.equal(summary.players, 41);
assert.equal(summary.matches, 148);
if (activate && summary.unresolvedNames.length) {
  throw new Error('Aktiválás előtt pontosítani kell a B/C liga két nevezését az importban.');
}
if (!apply) {
  console.log(JSON.stringify({ dryRun: true, ...summary }, null, 2));
} else {
  const env = Object.fromEntries(fs.readFileSync('.env', 'utf8').split(/\r?\n/)
    .filter(line => line.includes('=') && !line.startsWith('#')).map(line => {
      const i = line.indexOf('=');
      return [line.slice(0, i).trim(), line.slice(i + 1).trim().replace(/^['"]|['"]$/g, '')];
    }));
  const url = (process.env.SUPABASE_URL ?? env.SUPABASE_URL)?.replace(/\/$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Hiányzó Supabase szerverkonfiguráció.');
  async function request(path: string, method = 'GET', body?: unknown, ignoreDuplicates = false) {
    const response = await fetch(`${url}/rest/v1/${path}`, {
      method,
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json',
        Prefer: ignoreDuplicates ? 'resolution=ignore-duplicates,return=minimal' : 'return=minimal' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`Supabase ${method} ${path}: ${response.status}`);
    return method === 'GET' ? response.json() : undefined;
  }
  const tables = ['seasons', 'leagues', 'players', 'matches', 'results'];
  const snapshot = Object.fromEntries(await Promise.all(tables.map(async table =>
    [table, await request(`${table}?select=*&order=id.asc`)])));
  assert.ok(snapshot.seasons.some(row => row.id === oldSeasonId));
  const backupDirectory = resolve('.local/backups');
  fs.mkdirSync(backupDirectory, { recursive: true });
  const backupPath = resolve(backupDirectory, `before-season-16-${Date.now()}.json`);
  fs.writeFileSync(backupPath, JSON.stringify(snapshot, null, 2), { mode: 0o600 });

  // Insert only missing rows. A rerun must never reset scores or previous members.
  await request('seasons?on_conflict=id', 'POST', [manifest.season], true);
  const leagueRows = manifest.leagues.map(league => ({ ...league,
    rules: snapshot.leagues.find(old => old.season_id === oldSeasonId && old.display_order === league.display_order)?.rules ?? '',
  }));
  await request('leagues?on_conflict=id', 'POST', leagueRows, true);
  await request('players?on_conflict=id', 'POST', manifest.players, true);
  await request('matches?on_conflict=id', 'POST', manifest.matches, true);

  const [players, matches] = await Promise.all([
    request('players?select=*&league_id=like.league-16-*&order=id.asc'),
    request('matches?select=*&league_id=like.league-16-*&order=id.asc'),
  ]);
  assert.equal(players.length, 41);
  assert.equal(matches.length, 148);
  for (const expected of manifest.players) {
    const actual = players.find(row => row.id === expected.id);
    if (actual?.name !== expected.name &&
      (actual?.name.includes(' vagy ') || actual?.name === approvedNameCorrections.get(expected.id)) &&
      !expected.name.includes(' vagy ')) {
      await request(`players?id=eq.${expected.id}`, 'PATCH', { name: expected.name });
      actual.name = expected.name;
    }
    assert.equal(actual?.name, expected.name, `Név eltérés: ${expected.id}`);
    assert.equal(actual?.league_id, expected.league_id);
  }
  for (const expected of manifest.matches) {
    const actual = matches.find(row => row.id === expected.id);
    for (const field of ['league_id', 'player1_id', 'player2_id', 'round_number']) {
      assert.equal(actual?.[field], expected[field], `Sorsolás eltérés: ${expected.id} ${field}`);
    }
  }
  const existingResultIds = new Set(snapshot.results.map(row => row.id));
  const resultsAfter = await request('results?select=*&order=id.asc');
  for (const original of snapshot.results) {
    assert.deepEqual(resultsAfter.find(row => row.id === original.id), original, `Korábbi eredmény megváltozott: ${original.id}`);
  }
  assert.ok(resultsAfter.length >= existingResultIds.size);

  if (activate || prepareCurrent) {
    // All inserts and readback checks succeeded before the current season changes.
    if (activate) await request('leagues?season_id=eq.season-16', 'PATCH', { is_active: true });
    await request(`leagues?season_id=eq.${oldSeasonId}`, 'PATCH', { is_active: false });
    await request(`seasons?id=eq.${oldSeasonId}`, 'PATCH', { is_current: false });
    await request('seasons?id=eq.season-16', 'PATCH', { is_current: true });
    await request(`seasons?id=eq.${oldSeasonId}`, 'PATCH', { name: '15. liga' });
  }
  console.log(JSON.stringify({ applied: true, activated: activate, ...summary, backupPath }, null, 2));
}
