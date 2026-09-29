// Small route metadata: importing routes must not bundle historical match JSON.
export const LEAGUE_ROUTE_META = ['a', 'b', 'c', 'd', 'e'].flatMap((letter, index) => [
  { id: `league-${letter}`, slug: `${letter}-liga`, classLabel: `${index + 1}. osztály` },
  { id: `league-16-${letter}`, slug: `16-${letter}-liga`, classLabel: `${index + 1}. osztály` },
]);

export function getLeagueRouteMeta(leagueId: string) {
  return LEAGUE_ROUTE_META.find(entry => entry.id === leagueId);
}

export function getLeagueBySlug(slug: string) {
  return LEAGUE_ROUTE_META.find(entry => entry.slug === slug);
}

export function getLeagueClassLabel(leagueId: string) {
  return getLeagueRouteMeta(leagueId)?.classLabel || 'Bajnokság';
}

export function getLeagueSlug(leagueId: string) {
  return getLeagueRouteMeta(leagueId)?.slug || encodeURIComponent(leagueId);
}
