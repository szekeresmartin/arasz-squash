import React, { useEffect, useMemo, useRef, useState } from 'react';
import { League, Match, Player, Result, Season } from '../types';
import { Trophy, Calendar, CheckSquare, ArrowRight, Newspaper, Send, ChevronDown } from 'lucide-react';
import { getLeagueClassLabel } from '../lib/league-routes';
import { navigateToPath } from '../lib/routing';
import { getLatestPublicResultsCache, loadLatestPublicResults, type LatestPublicResultRow } from '../lib/public-results';

interface PublicHomeProps {
  seasons: Season[];
  players: Player[];
  leagues: League[];
  matches: Match[];
  results: Result[];
  setView: (view: 'home' | 'leagues' | 'rules' | 'history' | 'admin', extra?: { leagueId?: string; subTab?: string }) => void;
  publicResultsRevision: number;
  /** Van-e Piramis ranglista (a 000022-es migráció után). */
  showPyramid?: boolean;
}

const LAST_SUBMIT_LEAGUE_KEY = 'arasz-squash-last-submit-league';

function readLastSubmitLeague(): string | null {
  try {
    return window.localStorage.getItem(LAST_SUBMIT_LEAGUE_KEY);
  } catch {
    return null;
  }
}

function rememberSubmitLeague(leagueId: string) {
  try {
    window.localStorage.setItem(LAST_SUBMIT_LEAGUE_KEY, leagueId);
  } catch {
    // Privát módban nincs tárhely; ilyenkor egyszerűen nem emlékszünk.
  }
}

export default function PublicHome({ seasons, players, leagues, matches, results, setView, publicResultsRevision, showPyramid = false }: PublicHomeProps) {
  const currentSeason = seasons.find(season => season.isCurrent);
  const activeLeagues = useMemo(() => leagues.filter(league => currentSeason ? league.seasonId === currentSeason.id : league.isActive), [leagues, currentSeason]);
  const activeLeagueIds = useMemo(() => new Set(activeLeagues.map(league => league.id)), [activeLeagues]);
  const plannedMatchesCount = useMemo(() => matches.filter(m => activeLeagueIds.has(m.leagueId) && m.status === 'Tervezett').length, [matches, activeLeagueIds]);
  const completedMatchesCount = useMemo(() => matches.filter(m => activeLeagueIds.has(m.leagueId) && m.status === 'Jóváhagyva').length, [matches, activeLeagueIds]);
  const playerNameById = useMemo(() => new Map(players.map(player => [player.id, player.name])), [players]);
  const cachedLatestResults = getLatestPublicResultsCache();
  const [latestPublicResults, setLatestPublicResults] = useState<LatestPublicResultRow[]>(cachedLatestResults ?? []);
  const [latestResultsStatus, setLatestResultsStatus] = useState<'loading' | 'ready' | 'error'>(cachedLatestResults ? 'ready' : 'loading');
  const hasVisibleLatestResultsRef = useRef(Boolean(cachedLatestResults));
  const submitLeagues = useMemo(() => activeLeagues.filter(league => league.isActive), [activeLeagues]);
  const [submitPickerOpen, setSubmitPickerOpen] = useState(false);
  const [lastSubmitLeagueId] = useState(() => readLastSubmitLeague());

  const openSubmit = (leagueId: string) => {
    rememberSubmitLeague(leagueId);
    setView('leagues', { leagueId, subTab: 'eredmeny_bekuldese' });
  };

  const openPyramidSubmit = () => {
    rememberSubmitLeague('piramis');
    navigateToPath('/piramis?bekuldes=1');
  };

  const handleSubmitClick = () => {
    if (submitLeagues.length === 1 && !showPyramid) {
      openSubmit(submitLeagues[0].id);
      return;
    }
    setSubmitPickerOpen(open => !open);
  };

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      if (!hasVisibleLatestResultsRef.current) {
        setLatestResultsStatus('loading');
      }

      try {
        const rows = await loadLatestPublicResults();
        if (cancelled) {
          return;
        }

        setLatestPublicResults(rows);
        hasVisibleLatestResultsRef.current = true;
        setLatestResultsStatus('ready');
      } catch {
        if (cancelled) {
          return;
        }

        if (!hasVisibleLatestResultsRef.current) {
          setLatestPublicResults([]);
          setLatestResultsStatus('error');
        }
      }
    };

    void load();

    return () => {
      cancelled = true;
    };
  }, [publicResultsRevision]);

  const latestResults = useMemo(() => {
    return latestPublicResults.map((row) => ({
      id: row.id,
      leagueId: row.league_id,
      player1Id: row.player1_id,
      player2Id: row.player2_id,
      normalizedSetsWon: row.normalized_sets_won,
      normalizedSetsLost: row.normalized_sets_lost,
    }));
  }, [latestPublicResults]);

  const getPlayerName = (id: string) => playerNameById.get(id) || 'Ismeretlen játékos';
  const getLeagueName = (leagueId: string) => leagues.find(league => league.id === leagueId)?.name ?? 'Liga';

  return (
    <div className="space-y-12 pb-16 animate-fadeIn bg-radial-pattern">
      <section className="relative overflow-hidden bg-gradient-to-br from-brand-maroon via-brand-red to-brand-maroon text-white rounded-3xl py-16 px-8 sm:px-12 shadow-xl border border-brand-maroon">
        <div className="absolute inset-0 opacity-10 bg-[linear-gradient(to_right,#808080_1px,transparent_1px),linear-gradient(to_bottom,#808080_1px,transparent_1px)] bg-[size:40px_40px]"></div>

        <div className="relative z-10 max-w-3xl space-y-6">
          <div className="inline-flex items-center gap-2 bg-white/10 backdrop-blur-md px-4 py-2 rounded-full text-sm font-display font-black tracking-[0.18em] uppercase border border-white/10">
            <Trophy className="w-4 h-4 text-yellow-400" />
            {currentSeason?.name ?? 'Squash liga'}
          </div>

          <h1 className="font-display text-4xl sm:text-5xl lg:text-6xl font-black tracking-[-0.05em] leading-[0.92] drop-shadow-[0_4px_18px_rgba(0,0,0,0.18)]">
            Arasz-Öntöde <br />
            <span className="text-white/95">Squashliga</span>
          </h1>

          <p className="text-base sm:text-lg text-white/85 max-w-xl font-normal leading-relaxed">
            Válassz bajnokságot, és utána nézd meg a tabellát, a sorsolást, az eredményeket vagy küldj be új meccseredményt.
          </p>

          {submitLeagues.length > 0 && (
            <div className="space-y-4 pt-2">
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={handleSubmitClick}
                  aria-expanded={submitLeagues.length > 1 ? submitPickerOpen : undefined}
                  aria-controls="home-submit-picker"
                  className="inline-flex items-center gap-2 rounded-xl bg-white px-5 py-3.5 text-sm font-bold text-brand-maroon shadow-lg shadow-black/10 transition-all hover:-translate-y-0.5 hover:shadow-xl"
                  id="home-submit-result"
                >
                  <Send className="h-4 w-4" />
                  Eredmény beküldése
                  {submitLeagues.length > 1 && (
                    <ChevronDown className={`h-4 w-4 transition-transform ${submitPickerOpen ? 'rotate-180' : ''}`} />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => document.getElementById('home-leagues')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                  className="inline-flex items-center gap-2 rounded-xl border border-white/25 px-5 py-3.5 text-sm font-semibold text-white/90 transition-colors hover:bg-white/10"
                >
                  Tabellák
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>

              {submitPickerOpen && (
                <div id="home-submit-picker" className="max-w-xl rounded-2xl border border-white/15 bg-white/10 p-4 backdrop-blur-md animate-fadeIn">
                  <p className="mb-3 text-xs font-mono font-bold uppercase tracking-[0.18em] text-white/75">Melyik ligában játszottál?</p>
                  <div className="flex flex-wrap gap-2">
                    {submitLeagues.map(league => {
                      const isLast = league.id === lastSubmitLeagueId;
                      return (
                        <button
                          key={league.id}
                          type="button"
                          onClick={() => openSubmit(league.id)}
                          className={`rounded-lg px-4 py-2.5 text-sm font-bold transition-colors ${
                            isLast
                              ? 'bg-white text-brand-maroon hover:bg-white/90'
                              : 'border border-white/25 text-white hover:bg-white hover:text-brand-maroon'
                          }`}
                          id={`home-submit-${league.id}`}
                        >
                          {league.name}
                          {isLast && <span className="ml-1.5 text-[10px] font-mono font-semibold uppercase tracking-wider text-brand-red">legutóbb</span>}
                        </button>
                      );
                    })}
                    {showPyramid && (
                      <button
                        type="button"
                        onClick={openPyramidSubmit}
                        className={`rounded-lg px-4 py-2.5 text-sm font-bold transition-colors ${
                          lastSubmitLeagueId === 'piramis'
                            ? 'bg-white text-brand-maroon hover:bg-white/90'
                            : 'border border-white/25 text-white hover:bg-white hover:text-brand-maroon'
                        }`}
                        id="home-submit-pyramid"
                      >
                        Piramis
                        {lastSubmitLeagueId === 'piramis' && <span className="ml-1.5 text-[10px] font-mono font-semibold uppercase tracking-wider text-brand-red">legutóbb</span>}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="hidden lg:block absolute -right-12 -bottom-12 w-64 h-64 bg-yellow-400/10 rounded-full blur-3xl"></div>
        <div className="hidden md:block absolute right-16 top-1/2 -translate-y-1/2 opacity-15 border-[12px] border-white/20 w-48 h-48 rounded-full"></div>
      </section>

      <section className="rounded-3xl border border-slate-200 bg-white/95 p-6 sm:p-8 shadow-[0_10px_30px_rgba(15,23,42,0.04)] backdrop-blur-sm">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-2">
            <span className="inline-flex w-fit items-center gap-2 rounded-full bg-brand-red/10 px-3 py-1 text-[10px] font-mono font-bold uppercase tracking-[0.24em] text-brand-red">
              <Newspaper className="h-3.5 w-3.5" />
              Friss hírek
            </span>
            <h2 className="text-2xl sm:text-3xl font-display font-extrabold text-slate-950">
              Legutóbbi eredmények
            </h2>
          </div>
        </div>

        <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-3">
          {latestResultsStatus === 'loading' ? (
            <div className="lg:col-span-3 rounded-2xl border border-dashed border-slate-200 bg-slate-50 px-6 py-8 text-sm text-slate-500">
              Legutóbbi eredmények betöltése...
            </div>
          ) : latestResults.length > 0 ? (
            latestResults.map((result) => (
              <article
                key={result.id}
                className="group rounded-2xl border border-slate-200 bg-slate-50/70 p-5 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-brand-red/30 hover:bg-white"
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="space-y-3">
                    <span className="inline-flex w-fit items-center gap-2 rounded-full bg-brand-red/10 px-2.5 py-1 text-[10px] font-mono font-bold uppercase tracking-[0.22em] text-brand-red">
                      {getLeagueClassLabel(result.leagueId)}
                    </span>
                    <div>
                      <h3 className="text-lg font-bold text-slate-950 leading-tight">
                        {getPlayerName(result.player1Id)} - {getPlayerName(result.player2Id)}
                      </h3>
                    </div>
                  </div>

                  <div className="min-w-[84px] self-stretch rounded-2xl border border-slate-200 bg-white px-4 py-3 text-center shadow-sm flex flex-col items-center justify-center">
                    <p className="text-[10px] font-mono font-bold uppercase tracking-[0.22em] text-slate-400">
                      Eredmény
                    </p>
                    <p className="mt-1 text-3xl font-display font-extrabold text-brand-red leading-none">
                      {result.normalizedSetsWon}:{result.normalizedSetsLost}
                    </p>
                  </div>
                </div>

                <div className="mt-4 flex items-center justify-between gap-3 text-xs text-slate-500">
                  <span className="inline-flex items-center gap-1.5 font-mono font-semibold uppercase tracking-[0.18em] text-slate-400 group-hover:text-brand-red">
                    {getLeagueName(result.leagueId)}
                  </span>
                </div>
              </article>
            ))
          ) : (
            <div className="lg:col-span-3 rounded-2xl border border-dashed border-slate-200 bg-slate-50 px-6 py-8 text-sm text-slate-500">
              {latestResultsStatus === 'error'
                ? 'A legutóbbi eredmények most nem elérhetők. Kérjük, próbáld újra később.'
                : 'Jelenleg nincs megjeleníthető eredmény.'}
            </div>
          )}
        </div>
      </section>

      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
        <div className="bg-white p-6 rounded-2xl border border-gray-150 shadow-xs flex items-center justify-between">
          <div className="space-y-1">
            <p className="text-xs font-mono text-gray-500 uppercase tracking-widest">Ligacsoportok</p>
            <h4 className="text-3xl font-display font-extrabold text-gray-900">{activeLeagues.length} Liga</h4>
          </div>
          <div className="bg-brand-red/10 text-brand-red p-3 rounded-xl">
            <Trophy className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-white p-6 rounded-2xl border border-gray-150 shadow-xs flex items-center justify-between">
          <div className="space-y-1">
            <p className="text-xs font-mono text-gray-500 uppercase tracking-widest">Tervezett meccsek</p>
            <h4 className="text-3xl font-display font-extrabold text-gray-900">{plannedMatchesCount} Meccs</h4>
          </div>
          <div className="bg-amber-50 text-amber-600 p-3 rounded-xl">
            <Calendar className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-white p-6 rounded-2xl border border-gray-150 shadow-xs flex items-center justify-between">
          <div className="space-y-1">
            <p className="text-xs font-mono text-gray-500 uppercase tracking-widest">Lejátszott mérkőzések</p>
            <h4 className="text-3xl font-display font-extrabold text-gray-900">{completedMatchesCount} Lejátszva</h4>
          </div>
          <div className="bg-emerald-50 text-emerald-600 p-3 rounded-xl">
            <CheckSquare className="w-6 h-6" />
          </div>
        </div>
      </section>

      <section className="space-y-6 scroll-mt-24" id="home-leagues">
        <div className="flex flex-col gap-2">
          <span className="bg-brand-red/10 text-brand-red font-mono font-bold text-xs px-2.5 py-1 rounded-md uppercase tracking-wider w-fit">
            Válassz bajnokságot
          </span>
          <h2 className="text-3xl font-display font-extrabold text-gray-900">Bajnokságok</h2>
          <p className="text-sm text-gray-500 font-sans max-w-2xl">
            Az öt liga közül válassz, majd nyisd meg a részletes tabellát és a hozzá tartozó sorsolást.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-5">
          {activeLeagues.map((league) => (
            <div
              key={league.id}
              className="group bg-white rounded-2xl border border-gray-150 p-5 shadow-xs hover:border-brand-red hover:shadow-md transition-all duration-200 flex flex-col justify-between relative overflow-hidden"
              id={`league-select-card-${league.id}`}
            >
              <div className="absolute top-0 left-0 right-0 h-1.5 bg-gray-100 group-hover:bg-brand-red transition-colors"></div>

              <div className="space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-display font-bold text-xl text-gray-950 group-hover:text-brand-red transition-colors">
                      {league.name}
                    </h3>
                    <p className="text-xs font-mono text-gray-500 mt-1">
                      {getLeagueClassLabel(league.id)}
                    </p>
                  </div>
                  <span className="text-[10px] font-mono font-bold px-2.5 py-1 bg-gray-100 text-gray-600 rounded-md whitespace-nowrap">
                    {league.isActive ? 'AKTÍV' : 'ELŐKÉSZÍTÉS'}
                  </span>
                </div>

                <button
                  onClick={() => setView('leagues', { leagueId: league.id, subTab: 'tabella' })}
                  className="w-full bg-gray-50 group-hover:bg-brand-red group-hover:text-white group-hover:border-brand-red border border-gray-200 text-gray-700 font-semibold py-3 px-4 rounded-xl text-xs font-mono uppercase tracking-wider transition-all duration-200 flex items-center justify-center gap-2"
                  id={`view-league-${league.id}`}
                >
                  Megnézem
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="bg-white rounded-3xl p-8 border border-gray-150 shadow-xs relative overflow-hidden">
        <div className="max-w-2xl text-center mx-auto space-y-4">
          <h3 className="text-2xl font-display font-extrabold text-gray-900">Első lépés: liga kiválasztása</h3>
          <p className="text-sm text-gray-600 leading-relaxed">
            A részletes tabella és a fordulók az adott bajnokság oldalán találhatók. Eredményt a fenti „Eredmény beküldése” gombbal is beküldhetsz.
          </p>
          <div className="pt-2 flex justify-center gap-3">
            <button
              onClick={() => setView('leagues')}
              className="text-xs font-mono font-bold uppercase tracking-wider text-brand-red border border-brand-red/20 hover:border-brand-red px-5 py-3 rounded-xl hover:bg-brand-red/5 transition-colors"
              id="home-open-leagues"
            >
              Összes bajnokság
            </button>
            <button
              onClick={() => setView('history')}
              className="text-xs font-mono font-bold uppercase tracking-wider text-gray-700 border border-gray-200 hover:border-teal-400 px-5 py-3 rounded-xl hover:bg-teal-50 transition-colors"
              id="home-open-history"
            >
              Liga története
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
