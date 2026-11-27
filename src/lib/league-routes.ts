// Small route metadata: importing routes must not bundle historical match JSON.
export const LEAGUE_ROUTE_META = ['a', 'b', 'c', 'd', 'e'].flatMap((letter, index) => [
  { id: `league-${letter}`, slug: `${letter}-liga`, classLabel: `${index + 1}. osztály` },
  { id: `league-16-${letter}`, slug: `16-${letter}-liga`, classLabel: `${index + 1}. osztály` },
]);

// Az admin által indított új szezonok ligái: league-17-a ↔ 17-a-liga.
const SEASON_LEAGUE_ID = /^league-(\d+)-([a-z])$/;
const SEASON_LEAGUE_SLUG = /^(\d+)-([a-z])-liga$/;

function letterClassLabel(letter: string) {
  return `${letter.charCodeAt(0) - 96}. osztály`;
}

export function getLeagueRouteMeta(leagueId: string) {
  const known = LEAGUE_ROUTE_META.find(entry => entry.id === leagueId);
  if (known) return known;
  const match = leagueId.match(SEASON_LEAGUE_ID);
  return match
    ? { id: leagueId, slug: `${match[1]}-${match[2]}-liga`, classLabel: letterClassLabel(match[2]) }
    : undefined;
}

export function getLeagueBySlug(slug: string) {
  const known = LEAGUE_ROUTE_META.find(entry => entry.slug === slug);
  if (known) return known;
  const match = slug.match(SEASON_LEAGUE_SLUG);
  return match
    ? { id: `league-${match[1]}-${match[2]}`, slug, classLabel: letterClassLabel(match[2]) }
    : undefined;
}

export function getLeagueClassLabel(leagueId: string) {
  return getLeagueRouteMeta(leagueId)?.classLabel || 'Bajnokság';
}

export function getLeagueSlug(leagueId: string) {
  return getLeagueRouteMeta(leagueId)?.slug || encodeURIComponent(leagueId);
}
