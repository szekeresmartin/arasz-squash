import type { Match, Player } from '../types';

export interface ScheduleRow {
  lineNum: number;
  round: number;
  player1Name: string;
  player2Name: string;
  player1Id?: string;
  player2Id?: string;
  date: string;
  court: string;
  errors: string[];
  isValid: boolean;
}

export function parseScheduleCsv(text: string, leagueId: string, players: Player[], matches: Match[]): ScheduleRow[] {
  const members = players.filter(player => player.leagueId === leagueId);
  const pairKey = (a: string, b: string) => [a, b].sort().join('::');
  const seenPairs = new Set(matches.filter(match => match.leagueId === leagueId).map(match => pairKey(match.player1Id, match.player2Id)));
  return text.split(/\r?\n/).map(line => line.trim()).filter(Boolean).slice(1).map((line, index) => {
    const [rawRound, player1Name = '', player2Name = '', date = '', court = '1-es pálya'] = line.split(',').map(value => value.trim());
    const errors: string[] = [];
    const round = Number(rawRound);
    if (!/^\d+$/.test(rawRound) || round <= 0) errors.push('A forduló sorszáma csak pozitív egész szám lehet.');
    if (!leagueId) errors.push('Válaszd ki a cél bajnokságot.');
    const findPlayer = (name: string) => members.find(player => player.name.toLocaleLowerCase('hu') === name.toLocaleLowerCase('hu'));
    const p1 = findPlayer(player1Name), p2 = findPlayer(player2Name);
    if (!p1) errors.push(`A hazai játékos nincs a választott ligában: ${player1Name || 'hiányzó név'}.`);
    if (!p2) errors.push(`A vendégjátékos nincs a választott ligában: ${player2Name || 'hiányzó név'}.`);
    if (p1 && p2) {
      const key = pairKey(p1.id, p2.id);
      if (p1.id === p2.id) errors.push('A játékos nem játszhat önmaga ellen.');
      if (seenPairs.has(key)) errors.push('Ez a párosítás már szerepel a sorsolásban vagy az importban.');
      seenPairs.add(key);
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) {
      errors.push(`Érvénytelen dátum: ${date}. Elvárt: ÉÉÉÉ-HH-NN.`);
    }
    return { lineNum: index + 2, round, player1Name, player2Name, player1Id: p1?.id,
      player2Id: p2?.id, date, court, errors, isValid: errors.length === 0 };
  });
}
