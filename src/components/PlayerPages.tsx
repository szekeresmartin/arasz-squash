import React, { useMemo, useState } from 'react';
import { ArrowLeft, ArrowLeftRight, ChevronDown, Medal, Search, Trophy } from 'lucide-react';
import type { PublicLeagueData } from '../lib/public-leagues';
import { getPlayerDirectory, type PlayerProfile, type ProfilePyramid, type ProfileSeason } from '../lib/player-profiles';
import { pyramidCell } from '../lib/pyramid';
import { getLeaguePath, navigateToPath, PYRAMID_PATH } from '../lib/routing';
import { normalizeName } from '../lib/persons';
import PlayerLink from './PlayerLink';
import PlayerPhoto from './PlayerPhoto';
import PlayerBirthYear from './PlayerBirthYear';

interface PlayerPagesProps {
  publicData: PublicLeagueData;
  dataStatus: 'loading' | 'ready' | 'error';
  personId: string | null;
}

export default function PlayerPages({ publicData, dataStatus, personId }: PlayerPagesProps) {
  const directory = useMemo(() => getPlayerDirectory(publicData), [publicData]);

  if (!personId) {
    return <PlayersIndex profiles={directory.profiles} />;
  }

  const profile = directory.byId.get(personId);
  if (!profile) {
    return (
      <div className="rounded-2xl border border-gray-150 bg-white px-6 py-10 text-sm text-gray-600 space-y-4">
        <BackLink />
        <p>{dataStatus === 'loading' ? 'Adatlap betöltése...' : 'Nincs ilyen játékos az adatbázisban.'}</p>
      </div>
    );
  }

  const person = publicData.persons.find(p => p.id === profile.id);
  // Képet csak az adatbázisban is meglévő személyhez lehet beküldeni.
  const canUpload = Boolean(publicData.hasPersonTable && person);
  return <PlayerProfileView profile={profile} photoUrl={person?.photoUrl} birthYear={person?.birthYear} canUpload={canUpload} />;
}

function BackLink() {
  return (
    <a
      href="/jatekosok"
      onClick={(event) => { event.preventDefault(); navigateToPath('/jatekosok'); }}
      className="inline-flex items-center gap-1.5 text-xs font-mono font-bold uppercase tracking-wider text-gray-500 hover:text-brand-red"
    >
      <ArrowLeft className="w-4 h-4" /> Összes játékos
    </a>
  );
}

function placeLabel(season: ProfileSeason) {
  if (!season.position || season.matchesPlayed === 0) return '–';
  return `${season.position}.`;
}

function medalClass(place: number) {
  if (place === 1) return 'bg-yellow-100 text-yellow-800 border-yellow-200';
  if (place === 2) return 'bg-gray-100 text-gray-700 border-gray-200';
  return 'bg-amber-100 text-amber-800 border-amber-200';
}

// ---------------------------------------------------------------------------
// Játékoslista
// ---------------------------------------------------------------------------

function PlayersIndex({ profiles }: { profiles: PlayerProfile[] }) {
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<'current' | 'all'>('current');

  const visible = useMemo(() => {
    const needle = normalizeName(query);
    return profiles.filter(profile => {
      if (needle && !normalizeName(profile.name).includes(needle)) return false;
      if (scope === 'current' && !needle) return profile.seasons.some(season => season.isCurrent);
      return true;
    });
  }, [profiles, query, scope]);

  const grouped = useMemo(() => {
    if (scope !== 'current' || query) return null;
    const groups = new Map<string, { title: string; order: number; leagueId: string; rows: Array<{ profile: PlayerProfile; season: ProfileSeason }> }>();
    for (const profile of visible) {
      const season = profile.seasons.find(s => s.isCurrent);
      if (!season) continue;
      const group = groups.get(season.leagueId) ?? { title: `${season.leagueName}${season.classLabel ? ` · ${season.classLabel}` : ''}`, order: season.leagueOrder, leagueId: season.leagueId, rows: [] };
      group.rows.push({ profile, season });
      groups.set(season.leagueId, group);
    }
    return [...groups.values()]
      .sort((a, b) => a.order - b.order)
      .map(group => ({ ...group, rows: group.rows.sort((a, b) => (a.season.position ?? 99) - (b.season.position ?? 99) || a.profile.name.localeCompare(b.profile.name, 'hu')) }));
  }, [visible, scope, query]);

  return (
    <div className="space-y-6 animate-fadeIn">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b-2 border-gray-200 pb-4">
        <div>
          <h1 className="font-display font-black text-3xl sm:text-4xl uppercase tracking-tight text-gray-800">Játékosok</h1>
          <p className="text-sm text-gray-500 mt-1">Kattints egy névre az adatlapért: ligák, helyezések, mérkőzések.</p>
        </div>
        <div className="flex rounded-xl border border-gray-200 bg-white p-1 text-xs font-bold">
          {([['current', 'Aktuális liga'], ['all', 'Mindenki']] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setScope(id)}
              className={`px-3 py-2 rounded-lg ${scope === id ? 'bg-brand-red text-white' : 'text-gray-600 hover:bg-gray-50'}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <label className="flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-3 focus-within:border-brand-red">
        <Search className="w-4 h-4 text-gray-400" />
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Keresés név szerint (minden ligában)"
          className="w-full bg-transparent text-sm outline-none"
        />
      </label>

      {grouped ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {grouped.map(group => (
            <section key={group.leagueId} className="bg-white border border-gray-150 rounded-2xl overflow-hidden shadow-xs">
              <a
                href={getLeaguePath(group.leagueId)}
                onClick={(event) => { event.preventDefault(); navigateToPath(getLeaguePath(group.leagueId)); }}
                className="flex items-center justify-between bg-brand-red px-4 py-3 text-white font-display font-bold hover:bg-brand-maroon"
              >
                <span>{group.title}</span>
                <Trophy className="w-4 h-4 opacity-80" />
              </a>
              <ul className="divide-y divide-gray-100">
                {group.rows.map(({ profile, season }) => (
                  <li key={profile.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                    <span className="flex items-center gap-3 min-w-0">
                      <span className="w-6 text-center font-mono text-xs text-gray-400">{placeLabel(season)}</span>
                      <PlayerLink personId={profile.id} className="font-semibold text-gray-900 truncate">{season.entryName}</PlayerLink>
                    </span>
                    <span className="font-mono text-xs text-gray-500 shrink-0">
                      <span className="text-emerald-600 font-bold">{season.wins}</span>
                      <span className="text-gray-300 px-1">/</span>
                      <span className="text-red-500">{season.losses}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      ) : (
        <div className="bg-white border border-gray-150 rounded-2xl shadow-xs overflow-hidden">
          {visible.length === 0 ? (
            <p className="px-5 py-8 text-sm text-gray-500">Nincs találat.</p>
          ) : (
            <ul className="divide-y divide-gray-100">
              {visible.map(profile => {
                const latest = profile.seasons[0];
                const titles = profile.honours.filter(h => h.place === 1).length;
                return (
                  <li key={profile.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-4 px-5 py-3 text-sm">
                    <PlayerLink personId={profile.id} className="font-semibold text-gray-900">{profile.name}</PlayerLink>
                    <span className="flex items-center gap-3 text-xs text-gray-500">
                      {latest ? (
                        <span>{latest.seasonName} · {latest.leagueName}</span>
                      ) : (
                        <span className="italic">csak a liga történetében</span>
                      )}
                      {profile.totals.matchesPlayed > 0 && (
                        <span className="font-mono">
                          <span className="text-emerald-600 font-bold">{profile.totals.wins}</span>
                          <span className="text-gray-300 px-1">/</span>
                          <span className="text-red-500">{profile.totals.losses}</span>
                        </span>
                      )}
                      {titles > 0 && (
                        <span className="inline-flex items-center gap-1 rounded-md border border-yellow-200 bg-yellow-50 px-1.5 py-0.5 font-mono text-yellow-800">
                          <Medal className="w-3 h-3" /> {titles}
                        </span>
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Adatlap
// ---------------------------------------------------------------------------

function WinDonut({ wins, losses, winRate }: { wins: number; losses: number; winRate: number }) {
  const total = wins + losses;
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  const winLength = total > 0 ? (wins / total) * circumference : 0;
  return (
    <div className="flex flex-col items-center gap-3">
      <div className="relative w-40 h-40">
        <svg viewBox="0 0 128 128" className="w-full h-full -rotate-90" aria-hidden="true">
          <circle cx="64" cy="64" r={radius} fill="none" stroke="#E5E7EB" strokeWidth="14" />
          {total > 0 && (
            <>
              <circle cx="64" cy="64" r={radius} fill="none" stroke="#EF4444" strokeWidth="14" />
              <circle
                cx="64" cy="64" r={radius} fill="none" stroke="#008C91" strokeWidth="14"
                strokeDasharray={`${winLength} ${circumference}`}
              />
            </>
          )}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="font-display text-4xl font-light text-gray-700">{total}</span>
          <span className="text-xs text-gray-400">mérkőzés</span>
        </div>
      </div>
      <div className="flex gap-4 text-xs text-gray-500">
        <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-brand-red" /> győzelem</span>
        <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-red-500" /> vereség</span>
      </div>
      {total > 0 && <p className="text-sm text-gray-600">Győzelmi arány: <strong className="text-gray-900">{winRate}%</strong></p>}
    </div>
  );
}

function StatBars({ items }: { items: Array<{ label: string; value: number; display?: string }> }) {
  const max = Math.max(1, ...items.map(item => item.value));
  return (
    <div className="grid grid-cols-5 gap-2 sm:gap-4 w-full">
      {items.map(item => (
        <div key={item.label} className="flex flex-col items-center gap-2">
          <div className="relative h-36 w-full max-w-[4.5rem] rounded-md bg-gray-100 overflow-hidden flex items-end">
            <div className="w-full bg-[#524559] rounded-t-md transition-all" style={{ height: `${Math.max(4, (item.value / max) * 100)}%` }} />
            <span className="absolute left-1/2 -translate-x-1/2 bottom-2 rounded bg-white/95 px-1.5 py-0.5 font-mono text-xs font-bold text-gray-800 shadow-xs">
              {item.display ?? item.value}
            </span>
          </div>
          <span className="text-[11px] text-center text-gray-500 leading-tight">{item.label}</span>
        </div>
      ))}
    </div>
  );
}

function PlayerProfileView({ profile, photoUrl, birthYear, canUpload }: { profile: PlayerProfile; photoUrl?: string; birthYear?: number; canUpload: boolean }) {
  const current = profile.seasons.find(season => season.isCurrent);
  const { totals } = profile;
  const winRate = totals.matchesPlayed > 0 ? Math.round((totals.wins / totals.matchesPlayed) * 100) : 0;
  const titles = profile.honours.filter(h => h.place === 1).length;

  return (
    <div className="space-y-8 animate-fadeIn" id="player-profile">
      <BackLink />

      <div>
        <h1 className="font-display font-black text-3xl sm:text-5xl uppercase tracking-tight text-gray-700 border-b-2 border-gray-200 pb-3">
          {profile.name}
        </h1>
        <p className="font-display text-lg text-gray-400 mt-3">Játékos adatlap</p>
      </div>

      <div className="flex flex-col sm:flex-row gap-6 sm:gap-8 sm:items-start">
      <PlayerPhoto personId={profile.id} name={profile.name} photoUrl={photoUrl} canUpload={canUpload} />
      <dl className="grid grid-cols-[auto_1fr] gap-x-8 gap-y-3 text-sm sm:text-base max-w-2xl content-start">
        <dt className="text-gray-400">Név</dt>
        <dd className="text-gray-800">{profile.name}</dd>
        {(birthYear || canUpload) && (
          <>
            <dt className="text-gray-400">Születési év</dt>
            <dd className="text-gray-800">
              <PlayerBirthYear personId={profile.id} name={profile.name} birthYear={birthYear} canSubmit={canUpload} />
            </dd>
          </>
        )}
        <dt className="text-gray-400">Aktuális liga</dt>
        <dd className="text-gray-800">
          {current ? (
            <a
              href={getLeaguePath(current.leagueId)}
              onClick={(event) => { event.preventDefault(); navigateToPath(getLeaguePath(current.leagueId)); }}
              className="hover:text-brand-red hover:underline"
            >
              {current.seasonName} · {current.leagueName}{current.classLabel ? ` (${current.classLabel})` : ''}
              {current.position && current.matchesPlayed > 0 ? ` · jelenleg ${current.position}.` : ''}
            </a>
          ) : '–'}
        </dd>
        {profile.pyramid?.position && (
          <>
            <dt className="text-gray-400">Piramis</dt>
            <dd className="text-gray-800">
              <a
                href={PYRAMID_PATH}
                onClick={(event) => { event.preventDefault(); navigateToPath(PYRAMID_PATH); }}
                className="hover:text-brand-red hover:underline"
              >
                {profile.pyramid.position}. hely ({pyramidCell(profile.pyramid.position).row}. sor) / {profile.pyramid.size} fő
              </a>
            </dd>
          </>
        )}
        <dt className="text-gray-400">Ligák</dt>
        <dd className="text-gray-800">
          {profile.seasons.length > 0 ? String(profile.seasons.length) : '–'}
        </dd>
        <dt className="text-gray-400">Díjazott helyezés</dt>
        <dd className="text-gray-800">{profile.honours.length > 0 ? `${profile.honours.length}, ebből ${titles} bajnoki cím` : '–'}</dd>
      </dl>
      </div>

      {(profile.seasons.length > 0 || totals.matchesPlayed > 0) && (
        <section className="bg-white border border-gray-150 rounded-2xl overflow-hidden shadow-xs">
          <h2 className="bg-[#4FADC9] text-white font-display font-bold text-xl px-5 py-3">Karrier</h2>
          {profile.pyramid && profile.pyramid.matchesPlayed > 0 && (
            <p className="px-5 pt-3 text-xs text-gray-400">A ligameccsek és a Piramis-meccsek együtt.</p>
          )}
          <div className="flex flex-col lg:flex-row items-center gap-8 px-5 py-8">
            <WinDonut wins={totals.wins} losses={totals.losses} winRate={winRate} />
            <StatBars
              items={[
                { label: 'Győzelem', value: totals.wins },
                { label: 'Vereség', value: totals.losses },
                { label: 'Nyert szett', value: totals.setsWon },
                { label: 'Vesztett szett', value: totals.setsLost },
                { label: 'Játék nélkül', value: totals.walkovers },
              ]}
            />
          </div>
        </section>
      )}

      {profile.honours.length > 0 && (
        <section className="bg-white border border-gray-150 rounded-2xl overflow-hidden shadow-xs">
          <h2 className="bg-gray-800 text-white font-display font-bold text-xl px-5 py-3 flex items-center gap-2">
            <Medal className="w-5 h-5" /> Díjazott helyezések
          </h2>
          <ul className="flex flex-wrap gap-2 p-5">
            {profile.honours.map(honour => (
              <li key={`${honour.seasonNumber}-${honour.leagueTitle}-${honour.place}`} className={`rounded-lg border px-3 py-1.5 text-sm ${medalClass(honour.place)}`}>
                <span className="font-bold">{honour.place}. hely</span>
                <span className="opacity-80"> · {honour.seasonLabel} · {honour.leagueTitle}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="bg-white border border-gray-150 rounded-2xl overflow-hidden shadow-xs">
        <h2 className="bg-brand-red text-white font-display font-bold text-xl px-5 py-3">Ligánkénti bontás</h2>
        {profile.seasons.length === 0 && profile.pyramid ? (
          <p className="px-5 py-6 text-sm text-gray-500">Ligában nem szerepelt; a Piramis-meccsei lent láthatók.</p>
        ) : profile.seasons.length === 0 ? (
          <p className="px-5 py-6 text-sm text-gray-500">
            Részletes mérkőzésadat a 15. ligától érhető el; ebből az időszakból nincs nevezése.
            A korábbi díjazott helyezések fent láthatók.
          </p>
        ) : (
          <div className="divide-y divide-gray-150">
            {profile.seasons.map(season => <SeasonRow key={season.playerId} season={season} />)}
          </div>
        )}
      </section>

      {profile.pyramid && <PyramidSection pyramid={profile.pyramid} />}
    </div>
  );
}

function PyramidSection({ pyramid }: { pyramid: ProfilePyramid }) {
  const [open, setOpen] = useState(true);
  const setDiff = pyramid.setsWon - pyramid.setsLost;

  return (
    <section className="bg-white border border-gray-150 rounded-2xl overflow-hidden shadow-xs" id="profile-pyramid">
      <h2 className="bg-brand-maroon text-white font-display font-bold text-xl px-5 py-3 flex items-center justify-between gap-3">
        <span>Piramis</span>
        <a
          href={PYRAMID_PATH}
          onClick={(event) => { event.preventDefault(); navigateToPath(PYRAMID_PATH); }}
          className="text-xs font-sans font-semibold text-white/80 hover:text-white hover:underline"
        >
          Ranglista →
        </a>
      </h2>
      <div className="flex items-stretch">
        <div className="w-1 bg-brand-maroon shrink-0" />
        <div className="flex-1 min-w-0 px-4 sm:px-5 pt-4 pb-1 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h3 className="font-display font-bold text-lg text-gray-700">Kihívásos ranglista</h3>
          <span className="text-sm font-bold text-gray-600">
            {pyramid.position ? `${pyramid.position}. hely` : 'már nem szerepel'}
            {pyramid.position && <span className="font-normal text-gray-400"> / {pyramid.size} fő</span>}
          </span>
        </div>
      </div>

      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="w-full grid grid-cols-[repeat(4,minmax(0,1fr))_2rem] sm:grid-cols-[repeat(5,minmax(0,1fr))_2.5rem] items-center gap-1 bg-gray-50/80 hover:bg-gray-100 px-4 sm:px-5 py-3 text-center text-sm"
      >
        <Stat label="Mérk." value={pyramid.matchesPlayed} />
        <Stat label="Győz." value={pyramid.wins} tone="text-emerald-600" />
        <Stat label="Vereség" value={pyramid.losses} tone="text-red-500" />
        <Stat label="Szett" value={`${pyramid.setsWon}:${pyramid.setsLost}`} />
        <span className="hidden sm:block"><Stat label="Szettkül." value={setDiff > 0 ? `+${setDiff}` : setDiff} /></span>
        <ChevronDown className={`w-5 h-5 text-gray-500 justify-self-end transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="px-4 sm:px-5 pb-4">
          {pyramid.matches.length === 0 ? (
            <p className="pt-3 text-sm text-gray-500">Még nem játszott kihívásos meccset.</p>
          ) : (
            <table className="w-full text-sm mt-2">
              <thead>
                <tr className="text-[11px] uppercase tracking-wider text-gray-400 font-mono border-b border-gray-100">
                  <th className="py-2 text-left font-semibold w-24">Dátum</th>
                  <th className="py-2 text-left font-semibold">Ellenfél</th>
                  <th className="py-2 text-center font-semibold w-20">Eredm.</th>
                  <th className="py-2 text-right font-semibold w-28 hidden sm:table-cell">Hely</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {pyramid.matches.map(match => (
                  <tr key={match.id}>
                    <td className="py-2 font-mono text-xs text-gray-400">{match.date.slice(0, 10).replace(/-/g, '.')}</td>
                    <td className="py-2">
                      <PlayerLink personId={match.opponentPersonId} className="text-gray-800">{match.opponentName}</PlayerLink>
                      <span className="text-xs text-gray-400"> · {match.role === 'challenger' ? 'kihívta' : 'kihívta őt'}</span>
                    </td>
                    <td className="py-2 text-center">
                      {match.status === 'played' ? (
                        <span className={`inline-block min-w-12 rounded-md px-2 py-0.5 font-mono font-bold text-xs ${match.won ? 'bg-emerald-50 text-emerald-700 border border-emerald-100' : 'bg-red-50 text-red-600 border border-red-100'}`}>
                          {match.walkover ? (match.won ? 'GY*' : 'V*') : `${match.setsFor}:${match.setsAgainst}`}
                        </span>
                      ) : (
                        <span className="text-[11px] text-gray-400">jóváhagyásra vár</span>
                      )}
                    </td>
                    <td className="py-2 text-right text-xs text-gray-500 hidden sm:table-cell">
                      {match.status === 'played' && match.swapped ? (
                        <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                          <ArrowLeftRight className="w-3 h-3" /> {match.ownPosition}. → {match.opponentPosition}.
                        </span>
                      ) : `${match.ownPosition}.`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {pyramid.matches.some(match => match.walkover) && (
            <p className="mt-2 text-[11px] text-gray-400">* A kihívott 2 héten belül nem állt ki (játék nélküli eredmény).</p>
          )}
        </div>
      )}
    </section>
  );
}

function SeasonRow({ season }: { season: ProfileSeason; key?: string }) {
  const [open, setOpen] = useState(season.isCurrent);
  const setDiff = season.setsWon - season.setsLost;
  const positionText = season.position && season.matchesPlayed > 0
    ? `${season.position}. hely${season.isCurrent ? ' (folyamatban)' : ''}`
    : season.isCurrent ? 'folyamatban' : '–';

  return (
    <div>
      <div className="flex items-stretch">
        <div className="w-1 bg-brand-red shrink-0" />
        <div className="flex-1 min-w-0 px-4 sm:px-5 pt-4 pb-1">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h3 className="font-display font-bold text-lg text-gray-700">
              {season.seasonName} –{' '}
              <a
                href={getLeaguePath(season.leagueId)}
                onClick={(event) => { event.preventDefault(); navigateToPath(getLeaguePath(season.leagueId)); }}
                className="hover:text-brand-red hover:underline"
              >
                {season.leagueName}
              </a>
            </h3>
            <span className={`text-sm font-bold ${season.position === 1 && !season.isCurrent ? 'text-yellow-700' : 'text-gray-600'}`}>
              {positionText}
              {season.leagueSize > 0 && <span className="font-normal text-gray-400"> / {season.leagueSize} fő</span>}
            </span>
          </div>
        </div>
      </div>

      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="w-full grid grid-cols-[repeat(5,minmax(0,1fr))_2rem] sm:grid-cols-[repeat(6,minmax(0,1fr))_2.5rem] items-center gap-1 bg-gray-50/80 hover:bg-gray-100 px-4 sm:px-5 py-3 text-center text-sm"
      >
        <Stat label="Mérk." value={season.matchesPlayed} />
        <Stat label="Győz." value={season.wins} tone="text-emerald-600" />
        <Stat label="Vereség" value={season.losses} tone="text-red-500" />
        <Stat label="Szett" value={`${season.setsWon}:${season.setsLost}`} />
        <Stat label="Pont" value={season.points} tone="text-brand-red" />
        <span className="hidden sm:block"><Stat label="Szettkül." value={setDiff > 0 ? `+${setDiff}` : setDiff} /></span>
        <ChevronDown className={`w-5 h-5 text-gray-500 justify-self-end transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="px-4 sm:px-5 pb-4">
          {season.entryName && (
            <p className="text-[11px] text-gray-400 font-mono pt-3">{season.entryName}{season.remaining > 0 ? ` · még ${season.remaining} mérkőzés hátra` : ''}</p>
          )}
          <table className="w-full text-sm mt-2">
            <thead>
              <tr className="text-[11px] uppercase tracking-wider text-gray-400 font-mono border-b border-gray-100">
                <th className="py-2 text-left font-semibold w-14">Ford.</th>
                <th className="py-2 text-left font-semibold">Ellenfél</th>
                <th className="py-2 text-center font-semibold w-20">Eredm.</th>
                <th className="py-2 text-right font-semibold w-24 hidden sm:table-cell">Pont</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {season.matches.map(match => (
                <tr key={match.id}>
                  <td className="py-2 font-mono text-xs text-gray-400">{match.round > 0 ? `${match.round}.` : '–'}</td>
                  <td className="py-2">
                    <PlayerLink personId={match.opponentPersonId} className="text-gray-800">{match.opponentName}</PlayerLink>
                  </td>
                  <td className="py-2 text-center">
                    {match.status === 'played' ? (
                      <span className={`inline-block min-w-12 rounded-md px-2 py-0.5 font-mono font-bold text-xs ${match.won ? 'bg-emerald-50 text-emerald-700 border border-emerald-100' : 'bg-red-50 text-red-600 border border-red-100'}`}>
                        {match.walkover ? (match.won ? 'GY*' : 'V*') : `${match.setsFor}:${match.setsAgainst}`}
                      </span>
                    ) : (
                      <span className="text-[11px] text-gray-400">{match.status === 'pending' ? 'jóváhagyásra vár' : 'tervezett'}</span>
                    )}
                  </td>
                  <td className="py-2 text-right font-mono text-xs text-gray-500 hidden sm:table-cell">{match.points ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {season.matches.some(match => match.walkover) && (
            <p className="mt-2 text-[11px] text-gray-400">* Nem lejátszott (játék nélküli) mérkőzés.</p>
          )}
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, tone = 'text-gray-800' }: { label: string; value: React.ReactNode; tone?: string }) {
  return (
    <span className="flex flex-col">
      <span className="text-[10px] uppercase tracking-wider text-gray-400">{label}</span>
      <span className={`font-mono font-bold ${tone}`}>{value}</span>
    </span>
  );
}
