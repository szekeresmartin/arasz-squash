import { League, Match, Player, Result, Sponsor, Standing } from './types';
import rawLeagues from '../data/generated/leagues.json';
import rawPlayers from '../data/generated/players.json';
import rawMatches from '../data/generated/matches.json';
import rawResults from '../data/generated/results.json';

type GeneratedLeague = {
  id: string;
  sheetName: string;
  name: string;
  classLabel: string;
  order: number;
  playerCount: number;
};

type GeneratedPlayer = {
  id: string;
  leagueId: string;
  name: string;
  sourceSheetName: string;
  headerCell: string;
  rowCell: string;
  order: number;
  active: boolean;
};

type GeneratedMatch = {
  id: string;
  leagueId: string;
  player1Id: string;
  player2Id: string;
  sourceCell: string;
  reverseSourceCell?: string;
  status: 'scheduled' | 'approved';
  resultId?: string;
};

type GeneratedResult = Result;

const GENERATED_LEAGUES = rawLeagues as GeneratedLeague[];
const GENERATED_PLAYERS = rawPlayers as GeneratedPlayer[];
const GENERATED_MATCHES = rawMatches as GeneratedMatch[];
const GENERATED_RESULTS = rawResults as GeneratedResult[];

const LEAGUE_SLUGS = ['a-liga', 'b-liga', 'c-liga', 'd-liga', 'e-liga'] as const;

const RULE_TEXT = `A liga meccsre a WSF szabályrendszere vonatkozik, minden labdamenet pontot ér és 11 pontig tart egy szett. 10-10 után két pont különbséggel lehet nyerni. A mérkőzés öt lejátszott szettből áll.
Pontozás: Győzelemért 5 pont, vereségért 2/3 szett aránynál 3 pont, 1/4 szett aránynál 2 pont, 0/5 szett aránynál 1 pont, játék nélkül 0 pont jár.
Visszalépő játékos esetén a pontok elosztásáról a versenybizottság dönt a sportszerűség elve alapján. Ha valakivel többszöri próbálkozás ellenére sem sikerül időpontot egyeztetni,(és ennek nyoma van a viber csoportban) akkor a rendezőség egyedi elbírálása alapján is jár az 5 pont játék nélkül. Egyenlő pontszám, győzelmi szám, szettkülönbség és megnyert szett esetén az egymás elleni eredmény dönt, ennek hiányában a névsor szerinti sorrend érvényes. Ha minden összehasonlított mutató teljesen egyezik és nincs egymás elleni eredmény, azonos helyezés jár.(a megnyert szetteket, csak lejátszott mérkőzéseknél vesszük alapul, tehát ha az ellenfél nem tudta lejátszani a meccsét sérülés miatt, akkor két játékos eredményének összehasonlításánál a megnyert szetteket nem veszük számításba egyik félnél sem, de a pontokat természetesen igen)
Fontos, hogy küzdj minden szettért, mert a végén sokszor számít, hogy hány szettet tudtál megnyerni és ezen múlhat a helyezésed a ligában.
Labda: "A" ligában 2 sárga pöttyös labda az alap! Ettől eltérni kétféleképpen lehet: 1. Amennyiben mindkét játékos beleegyezik úgy használható a piros pöttyös labda is.    2. Az +50 feletti játékosok kérhetik a piros labdát meccslabdának. 
B - C - D - E  ligában az alap labda az 1 piros pöttyös. Amennyiben mindkét játékos beleegyezik úgy használható bármelyik típus.`;

const LEGACY_RULES_BY_ORDER = [RULE_TEXT, RULE_TEXT, RULE_TEXT, RULE_TEXT, RULE_TEXT] as const;

function getLeagueSlugByOrder(order: number) {
  return LEAGUE_SLUGS[order - 1] || `liga-${order}`;
}

function buildRoundRobinRounds(playerIds: string[]) {
  const ids = [...playerIds];
  const hasBye = ids.length % 2 === 1;
  if (hasBye) {
    ids.push('__BYE__');
  }

  const rounds: Array<Array<[string, string]>> = [];
  const fixed = ids[0];
  let rotating = ids.slice(1);
  const roundCount = ids.length - 1;

  for (let roundIndex = 0; roundIndex < roundCount; roundIndex += 1) {
    const arrangement = [fixed, ...rotating];
    const pairs: Array<[string, string]> = [];

    for (let i = 0; i < arrangement.length / 2; i += 1) {
      const left = arrangement[i];
      const right = arrangement[arrangement.length - 1 - i];
      if (left !== '__BYE__' && right !== '__BYE__') {
        pairs.push([left, right]);
      }
    }

    rounds.push(pairs);

    if (rotating.length > 0) {
      rotating = [rotating[rotating.length - 1], ...rotating.slice(0, -1)];
    }
  }

  return rounds;
}

function buildRoundMap() {
  const roundMap = new Map<string, number>();

  for (const league of GENERATED_LEAGUES) {
    const orderedPlayers = GENERATED_PLAYERS
      .filter(player => player.leagueId === league.id && player.active)
      .sort((a, b) => a.order - b.order)
      .map(player => player.id);

    const rounds = buildRoundRobinRounds(orderedPlayers);

    rounds.forEach((pairs, roundIndex) => {
      pairs.forEach(([player1Id, player2Id]) => {
        const key = [player1Id, player2Id].sort().join('::');
        roundMap.set(`${league.id}:${key}`, roundIndex + 1);
      });
    });
  }

  return roundMap;
}

function buildResultMap() {
  return new Map(GENERATED_RESULTS.map(result => [result.matchId, result]));
}

const ROUND_MAP = buildRoundMap();
const RESULT_MAP = buildResultMap();
export const DEFAULT_LEAGUES: League[] = GENERATED_LEAGUES.map((league) => ({
  id: league.id,
  name: league.name,
  season: '2026 Tavasz / Nyár',
  rules: LEGACY_RULES_BY_ORDER[league.order - 1] || 'Standard squash liga szabályok érvényesek.',
  isActive: true,
  playerIds: GENERATED_PLAYERS
    .filter(player => player.leagueId === league.id && player.active)
    .sort((a, b) => a.order - b.order)
    .map(player => player.id),
}));

export const DEFAULT_PLAYERS: Player[] = GENERATED_PLAYERS.map((player) => ({
  id: player.id,
  name: player.name,
  leagueId: player.leagueId,
  order: player.order,
  active: player.active,
  sourceSheetName: player.sourceSheetName,
}));

export const DEFAULT_RESULTS: Result[] = GENERATED_RESULTS.map(result => ({
  ...result,
  playedOnCourt: result.kind === 'score',
  isForfeit: result.kind === 'walkover',
}));

export const DEFAULT_MATCHES: Match[] = GENERATED_MATCHES.map((match) => {
  const result = RESULT_MAP.get(match.id);
  const round = ROUND_MAP.get(`${match.leagueId}:${[match.player1Id, match.player2Id].sort().join('::')}`) || 1;

  return {
    id: match.id,
    leagueId: match.leagueId,
    round,
    player1Id: match.player1Id,
    player2Id: match.player2Id,
    status: match.status === 'approved' ? 'Jóváhagyva' : 'Tervezett',
    submittedScore: result ? {
      player1Sets: result.normalizedSetsWon,
      player2Sets: result.normalizedSetsLost,
      sets: [],
    } : undefined,
    sourceCell: match.sourceCell,
    reverseSourceCell: match.reverseSourceCell,
    resultId: match.resultId,
  };
});

export { DEFAULT_SPONSORS, normalizeSponsors } from './lib/sponsors';
export { calculateStandings } from './lib/standings';
export { getLeagueClassLabel, getLeagueSlug, getLeagueBySlug, getLeagueRouteMeta, LEAGUE_ROUTE_META } from './lib/league-routes';
