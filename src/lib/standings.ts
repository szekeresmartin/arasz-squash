import type { Player, Match, Result, Standing } from '../types';

export function calculateStandings(players: Player[], matches: Match[], results: Result[]): Standing[] {
  const playerRows = new Map<string, Standing>();
  const headToHeadWinsByPlayerId = new Map<string, number>();

  for (const player of players) {
    playerRows.set(player.id, {
      playerId: player.id,
      playerName: player.name,
      matchesPlayed: 0,
      wins: 0,
      losses: 0,
      setsWon: 0,
      setsLost: 0,
      setDifference: 0,
      basePoints: 0,
      rankingScore: 0,
      position: 0,
      form: [],
    });
  }

  const matchOrder = new Map(matches.map((match, index) => [match.id, index]));
  const approvedResults = results
    .filter(result => result.status === 'approved' && playerRows.has(result.player1Id) && playerRows.has(result.player2Id))
    .slice()
    .sort((a, b) => (matchOrder.get(a.matchId) ?? 0) - (matchOrder.get(b.matchId) ?? 0));

  const getBasePointsForPlayer = (result: Result, isPlayer1: boolean) => {
    const playerWon = isPlayer1
      ? result.normalizedSetsWon > result.normalizedSetsLost
      : result.normalizedSetsLost > result.normalizedSetsWon;

    if (result.kind === 'walkover') {
      return playerWon ? 5 : 0;
    }

    if (playerWon) {
      return 5;
    }

    const loserSets = isPlayer1 ? result.normalizedSetsWon : result.normalizedSetsLost;
    return loserSets + 1;
  };

  const getPairKey = (player1Id: string, player2Id: string) => {
    return player1Id < player2Id ? `${player1Id}::${player2Id}` : `${player2Id}::${player1Id}`;
  };

  const pairWins = new Map<string, { player1Id: string; player2Id: string; player1Wins: number; player2Wins: number }>();

  for (const result of approvedResults) {
    const row1 = playerRows.get(result.player1Id);
    const row2 = playerRows.get(result.player2Id);

    if (!row1 || !row2) {
      continue;
    }

    row1.matchesPlayed += 1;
    row2.matchesPlayed += 1;
    if (result.kind !== 'walkover') {
      row1.setsWon += result.normalizedSetsWon;
      row1.setsLost += result.normalizedSetsLost;
      row2.setsWon += result.normalizedSetsLost;
      row2.setsLost += result.normalizedSetsWon;
    }

    const row1Won = result.normalizedSetsWon > result.normalizedSetsLost;
    const row2Won = result.normalizedSetsLost > result.normalizedSetsWon;

    row1.basePoints += getBasePointsForPlayer(result, true);
    row2.basePoints += getBasePointsForPlayer(result, false);

    const pairKey = getPairKey(result.player1Id, result.player2Id);
    const pair = pairWins.get(pairKey) ?? {
      player1Id: result.player1Id,
      player2Id: result.player2Id,
      player1Wins: 0,
      player2Wins: 0,
    };

    if (row1Won) {
      row1.wins += 1;
      row1.form.push('W');
      row2.losses += 1;
      row2.form.push('L');
      if (pair.player1Id === result.player1Id) {
        pair.player1Wins += 1;
      } else {
        pair.player2Wins += 1;
      }
    } else if (row2Won) {
      row2.wins += 1;
      row2.form.push('W');
      row1.losses += 1;
      row1.form.push('L');
      if (pair.player1Id === result.player1Id) {
        pair.player2Wins += 1;
      } else {
        pair.player1Wins += 1;
      }
    }

    pairWins.set(pairKey, pair);
  }

  for (const pair of pairWins.values()) {
    const row1 = playerRows.get(pair.player1Id);
    const row2 = playerRows.get(pair.player2Id);

    if (!row1 || !row2) {
      continue;
    }

    const sameRankingStats =
      row1.basePoints === row2.basePoints &&
      row1.wins === row2.wins &&
      (row1.setsWon - row1.setsLost) === (row2.setsWon - row2.setsLost) &&
      row1.setsWon === row2.setsWon;

    if (!sameRankingStats) {
      continue;
    }

    if (pair.player1Wins > pair.player2Wins) {
      headToHeadWinsByPlayerId.set(pair.player1Id, (headToHeadWinsByPlayerId.get(pair.player1Id) ?? 0) + 1);
    } else if (pair.player2Wins > pair.player1Wins) {
      headToHeadWinsByPlayerId.set(pair.player2Id, (headToHeadWinsByPlayerId.get(pair.player2Id) ?? 0) + 1);
    }
  }

  const standings = [...playerRows.values()].map(row => {
    const setDifference = row.setsWon - row.setsLost;
    return {
      ...row,
      setDifference,
      rankingScore: row.basePoints * 1_000_000 + row.wins * 10_000 + setDifference * 100 + row.setsWon,
      form: row.form.slice(-4),
    };
  });

  standings.sort((a, b) => {
    if (b.basePoints !== a.basePoints) return b.basePoints - a.basePoints;
    if (b.wins !== a.wins) return b.wins - a.wins;
    if (b.setDifference !== a.setDifference) return b.setDifference - a.setDifference;
    if (b.setsWon !== a.setsWon) return b.setsWon - a.setsWon;
    const aHeadToHeadWins = headToHeadWinsByPlayerId.get(a.playerId) ?? 0;
    const bHeadToHeadWins = headToHeadWinsByPlayerId.get(b.playerId) ?? 0;
    if (bHeadToHeadWins !== aHeadToHeadWins) return bHeadToHeadWins - aHeadToHeadWins;
    const nameOrder = a.playerName.localeCompare(b.playerName, 'hu');
    if (nameOrder !== 0) return nameOrder;
    return a.playerId.localeCompare(b.playerId, 'hu');
  });

  let currentPosition = 0;
  let previousKey = '';

  return standings.map((row, index) => {
    const headToHead = headToHeadWinsByPlayerId.get(row.playerId) ?? 0;
    const key = `${row.basePoints}|${row.wins}|${row.setDifference}|${row.setsWon}|${headToHead}`;

    if (key !== previousKey) {
      currentPosition = index + 1;
      previousKey = key;
    }

    return {
      ...row,
      position: currentPosition,
    };
  });
}
