import type { Person, Player } from '../types';

/** Ismert elírások a ligák nevezéseiben: a hibás alak → a helyes név. */
export const ENTRY_NAME_CORRECTIONS: Record<string, string> = {
  'Némeh Balázs': 'Németh Balázs',
};

/**
 * Egy adott liga nevezése, amely egy másik néven szereplő játékoshoz tartozik
 * (kulcs: „ligaazonosító|név”). A 15. liga E ligájának „Nagy Zoltán”-ja
 * a 16. liga E ligájának „Nagy Zoltán2”-je.
 */
export const LEAGUE_ENTRY_CORRECTIONS: Record<string, string> = {
  'league-e|Nagy Zoltán': 'Nagy Zoltán2',
};

/** A liga történeti táblájában előforduló becenevek és elírások. */
export const HISTORY_NAME_ALIASES: Record<string, string> = {
  'Hajdú Péter': 'Hajdu Péter',
  'Cseh Olivr': 'Cseh Olivér',
  'Czupos András': 'Czupor András',
  'Khmet Alex': 'Kmet Alex',
  'Székely Árpi': 'Székely Árpád',
  'Szerdahelyi Dani': 'Szerdahelyi Dániel',
};

const ACCENTS_FROM = 'áàâäãéèêëíìîïóòôöõőúùûüűçñ';
const ACCENTS_TO = 'aaaaaeeeeiiiiooooooouuuuucn';

function stripAccents(value: string) {
  let out = '';
  for (const char of value) {
    const index = ACCENTS_FROM.indexOf(char);
    out += index >= 0 ? ACCENTS_TO[index] : char;
  }
  return out;
}

/** Ugyanaz a szabály, mint az adatbázis public.person_slug() függvénye. */
export function personSlug(name: string): string {
  const slug = stripAccents(name.trim().toLowerCase())
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'jatekos';
}

/** Összehasonlításhoz: kisbetű, ékezet nélkül, egyszerű szóközökkel. */
export function normalizeName(name: string): string {
  return stripAccents(name.trim().toLowerCase()).replace(/[^a-z0-9]+/g, ' ').trim();
}

/** A név a sorszám nélkül (pl. „Nagy Zoltán2” → „nagy zoltan”). */
export function baseNameKey(name: string): string {
  return normalizeName(name).replace(/\s*\d+$/, '');
}

export function correctEntryName(name: string, leagueId?: string): string {
  const trimmed = name.trim();
  return (leagueId && LEAGUE_ENTRY_CORRECTIONS[`${leagueId}|${trimmed}`]) ?? ENTRY_NAME_CORRECTIONS[trimmed] ?? trimmed;
}

/** Egyedi azonosító egy új személynek: nagy-zoltan, nagy-zoltan-2, ... */
export function uniquePersonId(name: string, taken: Set<string>): string {
  const base = personSlug(name);
  if (!taken.has(base)) return base;
  for (let suffix = 2; ; suffix += 1) {
    const candidate = `${base}-${suffix}`;
    if (!taken.has(candidate)) return candidate;
  }
}

/**
 * Minden nevezéshez személyt rendel. Ha az adatbázisban már van person_id,
 * azt használjuk; különben (a migráció előtt) a javított névből képzünk
 * azonosítót, így az oldal a séma frissítése nélkül is működik.
 */
export function derivePersonsFromPlayers(
  players: Player[],
  personRows: Array<Pick<Person, 'id' | 'name' | 'photoUrl' | 'photoPath' | 'birthYear'>>,
): { players: Player[]; persons: Person[] } {
  const persons = new Map<string, Person>(personRows.map(row => [row.id, { ...row }]));
  const linked = players.map(player => {
    if (player.personId) return player;
    const name = correctEntryName(player.name, player.leagueId);
    const personId = personSlug(name);
    if (!persons.has(personId)) persons.set(personId, { id: personId, name });
    return { ...player, personId };
  });
  return { players: linked, persons: [...persons.values()] };
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    let diagonal = previous[0];
    previous[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const temp = previous[j];
      previous[j] = Math.min(previous[j] + 1, previous[j - 1] + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
      diagonal = temp;
    }
  }
  return previous[b.length];
}

export type PersonMatch = {
  person: Person;
  /** exact: azonos név; base: sorszámtól eltekintve azonos; similar: elírás gyanú */
  kind: 'exact' | 'base' | 'similar';
};

/** Hasonló nevű személyek keresése egy beírt névhez (új nevezőknél). */
export function findPersonMatches(name: string, persons: Person[]): PersonMatch[] {
  const normalized = normalizeName(name);
  const base = baseNameKey(name);
  if (!normalized) return [];
  const matches: PersonMatch[] = [];
  for (const person of persons) {
    const personNormalized = normalizeName(person.name);
    if (personNormalized === normalized) {
      matches.push({ person, kind: 'exact' });
    } else if (baseNameKey(person.name) === base) {
      matches.push({ person, kind: 'base' });
    } else if (Math.abs(personNormalized.length - normalized.length) <= 2 && levenshtein(personNormalized, normalized) <= 2) {
      matches.push({ person, kind: 'similar' });
    }
  }
  const order = { exact: 0, base: 1, similar: 2 };
  return matches.sort((a, b) => order[a.kind] - order[b.kind] || a.person.name.localeCompare(b.person.name, 'hu'));
}

/** Valószínűleg ugyanazt az embert jelölő személypárok (admin összevonáshoz). */
export function findLikelyDuplicates(persons: Person[]): Array<[Person, Person]> {
  const pairs: Array<[Person, Person]> = [];
  for (let i = 0; i < persons.length; i += 1) {
    for (let j = i + 1; j < persons.length; j += 1) {
      const a = normalizeName(persons[i].name);
      const b = normalizeName(persons[j].name);
      if (baseNameKey(persons[i].name) === baseNameKey(persons[j].name) || (Math.abs(a.length - b.length) <= 2 && levenshtein(a, b) <= 2)) {
        pairs.push([persons[i], persons[j]]);
      }
    }
  }
  return pairs;
}
