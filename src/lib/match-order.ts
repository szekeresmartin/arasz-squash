import { Match, MatchScore } from '../types';

export function getMatchDisplayPlayerIds(
  match: Pick<Match, 'player1Id' | 'player2Id' | 'submittedPlayer1Id' | 'submittedPlayer2Id'>,
) {
  return [
    match.submittedPlayer1Id ?? match.player1Id,
    match.submittedPlayer2Id ?? match.player2Id,
  ] as const;
}

export function formatMatchScoreLabel(score: Pick<MatchScore, 'player1Sets' | 'player2Sets' | 'isWalkover'>) {
  if (score.isWalkover) {
    const player1Label = score.player1Sets > score.player2Sets ? '5' : '-';
    const player2Label = score.player2Sets > score.player1Sets ? '5' : '-';
    return `${player1Label}:${player2Label}`;
  }

  return `${score.player1Sets}:${score.player2Sets}`;
}
