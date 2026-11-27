import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle, ArrowDown, ArrowUp, CheckCircle2, ChevronLeft, ChevronRight, Plus,
  RotateCcw, Shuffle, Trash2, Undo2, UserPlus, X,
} from 'lucide-react';
import type { Person } from '../types';
import type { PublicLeagueData } from '../lib/public-leagues';
import {
  activateSeason, classifyAdminDataError, createSeason, deleteDraftSeason, fetchAdminPersons,
} from '../lib/admin-data';
import {
  buildNewSeasonPayload, generateRoundRobin, leagueClassLabel, leagueName, proposeRosters, shuffled,
  validateRosters, type BoundaryRule, type PreviousLeague, type RosterEntry,
} from '../lib/new-season';
import { findPersonMatches, uniquePersonId, type PersonMatch } from '../lib/persons';
import { getPlayerDirectory, parseSeasonNumber } from '../lib/player-profiles';

interface AdminNewSeasonProps {
  publicData: PublicLeagueData;
  getAccessToken: () => Promise<string>;
  onDataChanged: () => void;
}

type WizardEntry = RosterEntry & {
  /** Kétértelmű névnél az admin választ: meglévő személy vagy új. */
  candidates?: PersonMatch[];
  resolved?: boolean;
};

type WizardLeague = { rules: string; entries: WizardEntry[] };

type WizardState = {
  baseSeasonId: string;
  step: 1 | 2 | 3 | 4;
  seasonNumber: number;
  seasonName: string;
  startsAt: string;
  boundaries: BoundaryRule[];
  leagues: WizardLeague[];
  removed: WizardEntry[];
  activate: boolean;
};

const STORAGE_KEY = 'arasz-squash-new-season-draft-v1';

function readDraft(baseSeasonId: string): WizardState | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as WizardState;
    return parsed.baseSeasonId === baseSeasonId && Array.isArray(parsed.leagues) ? parsed : null;
  } catch {
    return null;
  }
}

function writeDraft(state: WizardState | null) {
  try {
    if (state) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    else window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // A piszkozat mentése csak kényelmi funkció.
  }
}

const MOVEMENT_BADGE: Record<string, { label: string; className: string }> = {
  up: { label: 'feljutó', className: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  down: { label: 'kieső', className: 'bg-red-50 text-red-600 border-red-200' },
  stay: { label: 'marad', className: 'bg-gray-50 text-gray-500 border-gray-200' },
  new: { label: 'új', className: 'bg-sky-50 text-sky-700 border-sky-200' },
  manual: { label: 'áthelyezve', className: 'bg-violet-50 text-violet-700 border-violet-200' },
};

export default function AdminNewSeason({ publicData, getAccessToken, onDataChanged }: AdminNewSeasonProps) {
  const directory = useMemo(() => getPlayerDirectory(publicData), [publicData]);
  const baseSeason = publicData.seasons.find(season => season.isCurrent);
  const baseLeagues = useMemo(
    () => publicData.leagues
      .filter(league => league.seasonId === baseSeason?.id)
      .sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0)),
    [publicData.leagues, baseSeason?.id],
  );

  const seasonNumbers = publicData.seasons.map(season => parseSeasonNumber(season.name) ?? 0);
  const baseNumber = baseSeason ? parseSeasonNumber(baseSeason.name) ?? 0 : 0;
  const nextNumber = Math.max(0, ...seasonNumbers) + 1;

  const [adminPersons, setAdminPersons] = useState<Person[] | null>(null);
  const [personsError, setPersonsError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [state, setState] = useState<WizardState | null>(() => (baseSeason ? readDraft(baseSeason.id) : null));
  const [newNames, setNewNames] = useState<Record<number, string>>({});
  const [editingKey, setEditingKey] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void getAccessToken()
      .then(token => fetchAdminPersons(token))
      .then(rows => { if (!cancelled) setAdminPersons(rows); })
      .catch(error => { if (!cancelled) setPersonsError(classifyAdminDataError(error).message); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [publicData]);

  useEffect(() => { if (state) writeDraft(state); }, [state]);

  const persons = adminPersons ?? publicData.persons;
  const noteById = useMemo(() => new Map((adminPersons ?? []).map(person => [person.id, person.note ?? ''])), [adminPersons]);

  const previousLeagues: PreviousLeague[] = useMemo(() => {
    const personIdByPlayerId = directory.personIdByPlayerId;
    return baseLeagues.map(league => ({
      name: league.name,
      standings: publicData.standings
        .filter(standing => standing.leagueId === league.id)
        .sort((a, b) => a.position - b.position || a.playerName.localeCompare(b.playerName, 'hu'))
        .map(standing => ({
          playerId: standing.playerId,
          personId: personIdByPlayerId.get(standing.playerId) ?? standing.playerId,
          name: standing.playerName,
          position: standing.position,
        })),
    }));
  }, [baseLeagues, publicData.standings, directory]);

  const unplayedInBase = useMemo(() => {
    const ids = new Set(baseLeagues.map(league => league.id));
    return publicData.matches.filter(match => ids.has(match.leagueId) && match.status !== 'Jóváhagyva' && match.round > 0).length;
  }, [baseLeagues, publicData.matches]);

  const draftSeasons = useMemo(() => publicData.seasons.filter(season => {
    if (season.isCurrent) return false;
    const number = parseSeasonNumber(season.name) ?? 0;
    return number > baseNumber;
  }), [publicData.seasons, baseNumber]);

  const describePerson = (personId: string) => {
    const profile = directory.byId.get(personId);
    const latest = profile?.seasons[0];
    const parts = [`#${personId}`];
    if (latest) parts.push(`utoljára ${latest.seasonName} ${latest.leagueName}`);
    else if (profile?.honours.length) parts.push('csak a liga történetében');
    const note = noteById.get(personId);
    if (note) parts.push(note);
    return parts.join(' · ');
  };

  const startWizard = () => {
    if (!baseSeason) return;
    setState({
      baseSeasonId: baseSeason.id,
      step: 1,
      seasonNumber: nextNumber,
      seasonName: `${nextNumber}. liga`,
      startsAt: '',
      boundaries: baseLeagues.slice(1).map(() => ({ up: 2, down: 2 })),
      leagues: baseLeagues.map(league => ({ rules: league.rules, entries: [] })),
      removed: [],
      activate: false,
    });
    setMessage(null);
  };

  const update = (patch: Partial<WizardState> | ((current: WizardState) => Partial<WizardState>)) => {
    setState(current => (current ? { ...current, ...(typeof patch === 'function' ? patch(current) : patch) } : current));
  };

  const buildProposal = () => {
    if (!state) return;
    const proposal = proposeRosters(previousLeagues, state.boundaries);
    update(current => ({
      step: 2,
      removed: [],
      leagues: proposal.map((entries, index) => ({ rules: current.leagues[index]?.rules ?? baseLeagues[index]?.rules ?? '', entries })),
    }));
  };

  // --- Névsor-szerkesztés ---------------------------------------------------

  const moveEntry = (leagueIndex: number, key: string, direction: -1 | 1) => {
    update(current => {
      const target = leagueIndex + direction;
      if (target < 0 || target >= current.leagues.length) return {};
      const leagues = current.leagues.map(league => ({ ...league, entries: league.entries.slice() }));
      const position = leagues[leagueIndex].entries.findIndex(entry => entry.key === key);
      if (position < 0) return {};
      const [entry] = leagues[leagueIndex].entries.splice(position, 1);
      const moved = { ...entry, movement: entry.movement === 'new' ? 'new' as const : 'manual' as const };
      if (direction > 0) leagues[target].entries.unshift(moved);
      else leagues[target].entries.push(moved);
      return { leagues };
    });
  };

  const removeEntry = (leagueIndex: number, key: string) => {
    update(current => {
      const entry = current.leagues[leagueIndex].entries.find(item => item.key === key);
      if (!entry) return {};
      return {
        leagues: current.leagues.map((league, index) => index === leagueIndex
          ? { ...league, entries: league.entries.filter(item => item.key !== key) }
          : league),
        removed: entry.movement === 'new' && entry.isNewPerson ? current.removed : [...current.removed, entry],
      };
    });
  };

  const restoreEntry = (key: string, leagueIndex: number) => {
    update(current => {
      const entry = current.removed.find(item => item.key === key);
      if (!entry) return {};
      return {
        removed: current.removed.filter(item => item.key !== key),
        leagues: current.leagues.map((league, index) => index === leagueIndex
          ? { ...league, entries: [...league.entries, { ...entry, movement: 'manual' as const }] }
          : league),
      };
    });
  };

  const renameEntry = (leagueIndex: number, key: string, name: string) => {
    update(current => ({
      leagues: current.leagues.map((league, index) => index === leagueIndex
        ? { ...league, entries: league.entries.map(entry => entry.key === key ? { ...entry, name } : entry) }
        : league),
    }));
  };

  const resolveEntry = (leagueIndex: number, key: string, choice: string) => {
    update(current => {
      const takenIds = new Set([...persons.map(person => person.id), ...current.leagues.flatMap(l => l.entries.filter(e => e.isNewPerson && e.key !== key).map(e => e.personId))]);
      return {
        leagues: current.leagues.map((league, index) => index !== leagueIndex ? league : {
          ...league,
          entries: league.entries.map(entry => {
            if (entry.key !== key) return entry;
            if (choice === '') return { ...entry, resolved: false };
            if (choice === '__new__') {
              return { ...entry, resolved: true, isNewPerson: true, personId: uniquePersonId(entry.name, takenIds) };
            }
            return { ...entry, resolved: true, isNewPerson: false, personId: choice };
          }),
        }),
      };
    });
  };

  const addNames = (leagueIndex: number) => {
    const raw = newNames[leagueIndex] ?? '';
    const names = raw.split(/[\n;,]+/).map(name => name.replace(/\s+/g, ' ').trim()).filter(Boolean);
    if (names.length === 0 || !state) return;
    update(current => {
      const takenIds = new Set([...persons.map(person => person.id), ...current.leagues.flatMap(l => l.entries.map(e => e.personId))]);
      const added: WizardEntry[] = names.map((name, index) => {
        const matches = findPersonMatches(name, persons);
        const exact = matches.filter(match => match.kind === 'exact');
        const key = `new:${Date.now()}:${leagueIndex}:${index}`;
        // Egyetlen azonos nevű játékos (és nincs „Nagy Zoltán2”-féle névrokon): automatikusan ő az.
        if (exact.length === 1 && !matches.some(match => match.kind === 'base')) {
          return { key, name: exact[0].person.name, personId: exact[0].person.id, isNewPerson: false, movement: 'new', resolved: true };
        }
        if (matches.length === 0) {
          const personId = uniquePersonId(name, takenIds);
          takenIds.add(personId);
          return { key, name, personId, isNewPerson: true, movement: 'new', resolved: true };
        }
        const personId = uniquePersonId(name, takenIds);
        takenIds.add(personId);
        return { key, name, personId, isNewPerson: true, movement: 'new', candidates: matches, resolved: false };
      });
      return {
        leagues: current.leagues.map((league, index) => index === leagueIndex
          ? { ...league, entries: [...league.entries, ...added] }
          : league),
      };
    });
    setNewNames(current => ({ ...current, [leagueIndex]: '' }));
  };

  const addLeague = () => update(current => ({ leagues: [...current.leagues, { rules: current.leagues.at(-1)?.rules ?? '', entries: [] }] }));
  const removeLastLeague = () => update(current => (
    current.leagues.length > 1 && current.leagues.at(-1)!.entries.length === 0
      ? { leagues: current.leagues.slice(0, -1) }
      : {}
  ));

  const shuffleLeague = (leagueIndex: number) => update(current => ({
    leagues: current.leagues.map((league, index) => index === leagueIndex ? { ...league, entries: shuffled(league.entries) } : league),
  }));

  // --- Ellenőrzés és mentés ---------------------------------------------------

  const issues = useMemo(() => {
    if (!state) return [];
    const list = validateRosters(state.leagues);
    state.leagues.forEach((league, index) => {
      for (const entry of league.entries) {
        if (entry.candidates && !entry.resolved) {
          list.push({ level: 'error', message: `${leagueName(index)}: „${entry.name}” – válaszd ki, melyik játékosról van szó.` });
        }
      }
    });
    if (publicData.seasons.some(season => season.id === `season-${state.seasonNumber}`)) {
      list.push({ level: 'error', message: `A season-${state.seasonNumber} azonosítójú szezon már létezik. Adj meg másik sorszámot, vagy töröld a piszkozatot.` });
    }
    if (!state.seasonName.trim()) list.push({ level: 'error', message: 'Add meg a bajnokság nevét.' });
    return list;
  }, [state, publicData.seasons]);
  const blocking = issues.filter(issue => issue.level === 'error');

  const handleCreate = async () => {
    if (!state || blocking.length > 0) return;
    setBusy(true);
    setMessage(null);
    try {
      const payload = buildNewSeasonPayload({
        seasonNumber: state.seasonNumber,
        seasonName: state.seasonName,
        startsAt: state.startsAt,
        leagues: state.leagues,
        activate: state.activate,
      });
      const token = await getAccessToken();
      await createSeason(token, payload);
      writeDraft(null);
      setState(null);
      setMessage({
        tone: 'ok',
        text: state.activate
          ? `A(z) ${payload.season.name} elindult: ${payload.leagues.length} liga, ${payload.players.length} nevezés, ${payload.matches.length} mérkőzés. Az előző szezon lezárult.`
          : `A(z) ${payload.season.name} piszkozatként elmentve (${payload.matches.length} mérkőzés). Indítsd el lent, amikor kész.`,
      });
      onDataChanged();
    } catch (error) {
      setMessage({ tone: 'error', text: classifyAdminDataError(error).message });
    } finally {
      setBusy(false);
    }
  };

  const handleActivate = async (seasonId: string, name: string) => {
    if (!window.confirm(`Elindítod a(z) ${name} bajnokságot? A mostani szezon ligái lezárulnak, az eredménybeküldés az új ligákban nyílik meg.`)) return;
    setBusy(true);
    try {
      await activateSeason(await getAccessToken(), seasonId);
      setMessage({ tone: 'ok', text: `A(z) ${name} lett az aktuális bajnokság.` });
      onDataChanged();
    } catch (error) {
      setMessage({ tone: 'error', text: classifyAdminDataError(error).message });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteDraft = async (seasonId: string, name: string) => {
    if (!window.confirm(`Törlöd a(z) ${name} piszkozatot a ligáival, nevezéseivel és sorsolásával együtt? Ez nem vonható vissza.`)) return;
    setBusy(true);
    try {
      await deleteDraftSeason(await getAccessToken(), seasonId);
      setMessage({ tone: 'ok', text: `A(z) ${name} piszkozat törölve.` });
      onDataChanged();
    } catch (error) {
      setMessage({ tone: 'error', text: classifyAdminDataError(error).message });
    } finally {
      setBusy(false);
    }
  };

  // --- Megjelenítés ---------------------------------------------------------

  const stepTitles = ['Alapok', 'Nevezések', 'Sorsolás', 'Indítás'];

  return (
    <div className="space-y-6 animate-fadeIn" id="admin-new-season">
      <div className="bg-white p-5 rounded-xl border">
        <h3 className="font-display font-bold text-lg text-gray-900">Új bajnokság indítása</h3>
        <p className="text-xs text-gray-500 mt-1">
          A jelenlegi tabellák alapján javaslatot készít a feljutókra és kiesőkre, ezt szabadon módosíthatod,
          új nevezőket adhatsz hozzá egyszerre több névvel, majd minden ligának elkészíti a körmérkőzéses sorsolást.
        </p>
      </div>

      {personsError && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 flex gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{personsError}</span>
        </div>
      )}

      {message && (
        <div className={`rounded-xl border px-4 py-3 text-sm flex gap-2 ${message.tone === 'ok' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-rose-200 bg-rose-50 text-rose-800'}`}>
          {message.tone === 'ok' ? <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" /> : <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />}
          <span>{message.text}</span>
        </div>
      )}

      {draftSeasons.length > 0 && (
        <div className="bg-white rounded-xl border p-5 space-y-3">
          <h4 className="font-bold text-sm text-gray-900">Elmentett, még el nem indított bajnokság</h4>
          {draftSeasons.map(season => {
            const leagueCount = publicData.leagues.filter(league => league.seasonId === season.id).length;
            const playerCount = publicData.players.filter(player => publicData.leagues.some(league => league.id === player.leagueId && league.seasonId === season.id)).length;
            return (
              <div key={season.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-gray-150 bg-gray-50/60 px-4 py-3">
                <span className="text-sm"><strong>{season.name}</strong> · {leagueCount} liga · {playerCount} nevezés</span>
                <span className="flex gap-2">
                  <button type="button" disabled={busy} onClick={() => handleActivate(season.id, season.name)} className="rounded-lg bg-brand-red px-3 py-2 text-xs font-bold text-white hover:bg-brand-maroon disabled:opacity-50">
                    Indítás most
                  </button>
                  <button type="button" disabled={busy} onClick={() => handleDeleteDraft(season.id, season.name)} className="rounded-lg border border-gray-200 px-3 py-2 text-xs font-bold text-gray-600 hover:bg-white disabled:opacity-50">
                    Piszkozat törlése
                  </button>
                </span>
              </div>
            );
          })}
        </div>
      )}

      {!baseSeason ? (
        <p className="text-sm text-gray-500">Nincs aktuális szezon az adatbázisban.</p>
      ) : !state ? (
        <div className="bg-white rounded-xl border p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="text-sm text-gray-600">
            Kiindulás: <strong>{baseSeason.name}</strong> ({baseLeagues.length} liga).
            {unplayedInBase > 0 && <span className="block text-amber-700 mt-1">Figyelem: ebben a szezonban még {unplayedInBase} mérkőzés nincs jóváhagyva, a javaslat a mostani állást veszi alapul.</span>}
          </div>
          <button type="button" onClick={startWizard} className="rounded-lg bg-brand-red px-5 py-3 text-xs font-mono font-bold uppercase tracking-wider text-white hover:bg-brand-maroon">
            {nextNumber}. liga előkészítése
          </button>
        </div>
      ) : (
        <>
          <ol className="grid grid-cols-4 gap-2">
            {stepTitles.map((title, index) => {
              const stepNumber = (index + 1) as WizardState['step'];
              const active = state.step === stepNumber;
              const reachable = stepNumber === 1 || state.leagues.some(league => league.entries.length > 0);
              return (
                <li key={title}>
                  <button
                    type="button"
                    disabled={!reachable}
                    onClick={() => update({ step: stepNumber })}
                    className={`w-full rounded-lg border px-2 py-2 text-left text-xs font-bold disabled:opacity-40 ${active ? 'border-brand-red bg-brand-red/10 text-brand-red' : 'border-gray-200 bg-white text-gray-500 hover:bg-gray-50'}`}
                  >
                    <span className="font-mono">{index + 1}.</span> {title}
                  </button>
                </li>
              );
            })}
          </ol>

          {state.step === 1 && (
            <div className="bg-white rounded-xl border p-5 space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <label className="space-y-1 text-xs font-semibold text-gray-600">
                  Sorszám
                  <input type="number" min={1} value={state.seasonNumber} onChange={e => update({ seasonNumber: Number(e.target.value) || 0, seasonName: `${Number(e.target.value) || 0}. liga` })} className="w-full rounded-lg border bg-gray-50 px-3 py-2 text-sm" />
                </label>
                <label className="space-y-1 text-xs font-semibold text-gray-600">
                  Megnevezés
                  <input value={state.seasonName} onChange={e => update({ seasonName: e.target.value })} className="w-full rounded-lg border bg-gray-50 px-3 py-2 text-sm" />
                </label>
                <label className="space-y-1 text-xs font-semibold text-gray-600">
                  Kezdés (nem kötelező)
                  <input type="date" value={state.startsAt} onChange={e => update({ startsAt: e.target.value })} className="w-full rounded-lg border bg-gray-50 px-3 py-2 text-sm" />
                </label>
              </div>

              <div>
                <h4 className="text-sm font-bold text-gray-900">Feljutók és kiesők ligánként</h4>
                <p className="text-xs text-gray-500 mb-3">A {baseSeason.name} állása alapján. A következő lépésben egyenként is átrakhatsz bárkit.</p>
                <div className="space-y-2">
                  {state.boundaries.map((rule, index) => (
                    <div key={index} className="flex flex-wrap items-center gap-3 rounded-lg border border-gray-150 bg-gray-50/60 px-4 py-2.5 text-sm">
                      <span className="font-bold w-28">{baseLeagues[index]?.name} ↔ {baseLeagues[index + 1]?.name}</span>
                      <label className="flex items-center gap-2 text-xs text-gray-600">
                        <ArrowDown className="w-3.5 h-3.5 text-red-500" /> kiesik ({baseLeagues[index]?.name} utolsó)
                        <input type="number" min={0} max={4} value={rule.down} onChange={e => update(current => ({ boundaries: current.boundaries.map((b, i) => i === index ? { ...b, down: Math.max(0, Number(e.target.value) || 0) } : b) }))} className="w-14 rounded border bg-white px-2 py-1" />
                      </label>
                      <label className="flex items-center gap-2 text-xs text-gray-600">
                        <ArrowUp className="w-3.5 h-3.5 text-emerald-600" /> feljut ({baseLeagues[index + 1]?.name} első)
                        <input type="number" min={0} max={4} value={rule.up} onChange={e => update(current => ({ boundaries: current.boundaries.map((b, i) => i === index ? { ...b, up: Math.max(0, Number(e.target.value) || 0) } : b) }))} className="w-14 rounded border bg-white px-2 py-1" />
                      </label>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap justify-between gap-3">
                <button type="button" onClick={() => { writeDraft(null); setState(null); }} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-4 py-2.5 text-xs font-bold text-gray-600 hover:bg-gray-50">
                  <RotateCcw className="w-4 h-4" /> Elvetés
                </button>
                <button type="button" onClick={buildProposal} className="inline-flex items-center gap-1.5 rounded-lg bg-brand-red px-5 py-2.5 text-xs font-bold text-white hover:bg-brand-maroon">
                  {state.leagues.some(l => l.entries.length) ? 'Javaslat újragenerálása' : 'Javaslat elkészítése'} <ChevronRight className="w-4 h-4" />
                </button>
              </div>
              {state.leagues.some(l => l.entries.length) && (
                <p className="text-[11px] text-amber-700 text-right">Az újragenerálás felülírja a 2. lépésben végzett módosításokat.</p>
              )}
            </div>
          )}

          {state.step === 2 && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                {state.leagues.map((league, leagueIndex) => (
                  <div key={leagueIndex} className="bg-white rounded-xl border overflow-hidden">
                    <div className="flex items-center justify-between bg-gray-900 px-4 py-2.5 text-white">
                      <span className="font-bold text-sm">{leagueName(leagueIndex)} <span className="font-normal text-gray-400">· {leagueClassLabel(leagueIndex)}</span></span>
                      <span className="font-mono text-xs text-gray-300">{league.entries.length} fő · {league.entries.length % 2 === 0 ? league.entries.length - 1 : league.entries.length} forduló</span>
                    </div>
                    <ul className="divide-y divide-gray-100">
                      {league.entries.map((entry, entryIndex) => {
                        const badge = MOVEMENT_BADGE[entry.movement];
                        return (
                          <li key={entry.key} className={`px-3 py-2 text-sm ${entry.candidates && !entry.resolved ? 'bg-amber-50/70' : ''}`}>
                            <div className="flex items-center gap-2">
                              <span className="w-5 text-right font-mono text-[11px] text-gray-400">{entryIndex + 1}.</span>
                              {editingKey === entry.key ? (
                                <input
                                  autoFocus
                                  value={entry.name}
                                  onChange={e => renameEntry(leagueIndex, entry.key, e.target.value)}
                                  onBlur={() => setEditingKey(null)}
                                  onKeyDown={e => { if (e.key === 'Enter') setEditingKey(null); }}
                                  className="flex-1 min-w-0 rounded border px-2 py-0.5 text-sm"
                                />
                              ) : (
                                <button type="button" onClick={() => setEditingKey(entry.key)} title="Név a tabellában (kattints a szerkesztéshez)" className="flex-1 min-w-0 truncate text-left font-semibold text-gray-900 hover:text-brand-red">
                                  {entry.name}
                                </button>
                              )}
                              <span className={`hidden sm:inline rounded border px-1.5 py-0.5 text-[10px] font-mono ${badge.className}`}>
                                {badge.label}{entry.previousLeagueName && entry.movement !== 'manual' ? ` · ${entry.previousLeagueName} ${entry.previousPosition}.` : ''}
                              </span>
                              <span className="flex shrink-0">
                                <IconButton title="Eggyel feljebb" disabled={leagueIndex === 0} onClick={() => moveEntry(leagueIndex, entry.key, -1)}><ArrowUp className="w-3.5 h-3.5" /></IconButton>
                                <IconButton title="Eggyel lejjebb" disabled={leagueIndex === state.leagues.length - 1} onClick={() => moveEntry(leagueIndex, entry.key, 1)}><ArrowDown className="w-3.5 h-3.5" /></IconButton>
                                <IconButton title="Nem nevez" onClick={() => removeEntry(leagueIndex, entry.key)}><X className="w-3.5 h-3.5" /></IconButton>
                              </span>
                            </div>
                            <div className="pl-7 pt-0.5 text-[10px] font-mono text-gray-400 truncate">
                              {entry.isNewPerson && !entry.candidates ? `új játékos · #${entry.personId}` : entry.candidates ? '' : describePerson(entry.personId)}
                            </div>
                            {entry.candidates && (
                              <div className="pl-7 pt-1">
                                <select
                                  value={!entry.resolved ? '' : entry.isNewPerson ? '__new__' : entry.personId}
                                  onChange={e => resolveEntry(leagueIndex, entry.key, e.target.value)}
                                  className="w-full rounded border border-amber-300 bg-white px-2 py-1 text-xs"
                                >
                                  <option value="">Hasonló nevű játékos már van – ki ő?</option>
                                  {entry.candidates.map(candidate => (
                                    <option key={candidate.person.id} value={candidate.person.id}>
                                      {candidate.person.name} ({describePerson(candidate.person.id)}){candidate.kind === 'similar' ? ' – elírás?' : ''}
                                    </option>
                                  ))}
                                  <option value="__new__">Új játékos (külön személy)</option>
                                </select>
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                    <div className="border-t bg-gray-50/60 p-3 space-y-2">
                      <textarea
                        rows={2}
                        value={newNames[leagueIndex] ?? ''}
                        onChange={e => setNewNames(current => ({ ...current, [leagueIndex]: e.target.value }))}
                        placeholder="Új vagy visszatérő nevezők – soronként egy név (Excelből is bemásolható)"
                        className="w-full rounded-lg border bg-white px-3 py-2 text-xs"
                      />
                      <button type="button" onClick={() => addNames(leagueIndex)} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-bold text-gray-700 hover:border-brand-red">
                        <UserPlus className="w-3.5 h-3.5" /> Hozzáadás: {leagueName(leagueIndex)}
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={addLeague} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-bold text-gray-700 hover:bg-gray-50">
                  <Plus className="w-3.5 h-3.5" /> Új liga ({leagueName(state.leagues.length)})
                </button>
                {state.leagues.length > 1 && state.leagues.at(-1)!.entries.length === 0 && (
                  <button type="button" onClick={removeLastLeague} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-bold text-gray-700 hover:bg-gray-50">
                    <Trash2 className="w-3.5 h-3.5" /> Üres {leagueName(state.leagues.length - 1)} törlése
                  </button>
                )}
              </div>

              {state.removed.length > 0 && (
                <div className="bg-white rounded-xl border p-4">
                  <h4 className="text-sm font-bold text-gray-900 mb-2">Nem nevez ({state.removed.length})</h4>
                  <ul className="flex flex-wrap gap-2">
                    {state.removed.map(entry => (
                      <li key={entry.key} className="flex items-center gap-1.5 rounded-lg border border-gray-200 bg-gray-50 pl-3 pr-1 py-1 text-xs">
                        {entry.name}
                        <select
                          value=""
                          onChange={e => restoreEntry(entry.key, Number(e.target.value))}
                          className="rounded border bg-white px-1 py-0.5 text-[11px]"
                          aria-label={`${entry.name} visszahelyezése`}
                        >
                          <option value="" disabled>vissza…</option>
                          {state.leagues.map((_, index) => <option key={index} value={index}>{leagueName(index)}</option>)}
                        </select>
                        <Undo2 className="w-3 h-3 text-gray-400" />
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <IssueList issues={issues} />

              <div className="flex justify-between">
                <button type="button" onClick={() => update({ step: 1 })} className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-4 py-2.5 text-xs font-bold text-gray-600 hover:bg-gray-50">
                  <ChevronLeft className="w-4 h-4" /> Vissza
                </button>
                <button type="button" onClick={() => update({ step: 3 })} className="inline-flex items-center gap-1 rounded-lg bg-brand-red px-5 py-2.5 text-xs font-bold text-white hover:bg-brand-maroon">
                  Sorsolás <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {state.step === 3 && (
            <div className="space-y-4">
              <p className="text-xs text-gray-500">
                Körmérkőzés: mindenki mindenkivel egyszer játszik. Páratlan létszámnál fordulónként egy játékos pihen.
                A „Keverés” új párosítási sorrendet ad.
              </p>
              {state.leagues.map((league, leagueIndex) => {
                const { pairs, byes } = generateRoundRobin(league.entries.map(entry => entry.key));
                const nameByKey = new Map(league.entries.map(entry => [entry.key, entry.name]));
                const rounds = [...new Set(pairs.map(pair => pair.round))];
                return (
                  <div key={leagueIndex} className="bg-white rounded-xl border overflow-hidden">
                    <div className="flex items-center justify-between bg-gray-900 px-4 py-2.5 text-white">
                      <span className="font-bold text-sm">{leagueName(leagueIndex)} · {pairs.length} mérkőzés</span>
                      <button type="button" onClick={() => shuffleLeague(leagueIndex)} className="inline-flex items-center gap-1 rounded-md bg-white/10 px-2.5 py-1 text-xs font-bold hover:bg-white/20">
                        <Shuffle className="w-3.5 h-3.5" /> Keverés
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-px bg-gray-100">
                      {rounds.map(round => (
                        <div key={round} className="bg-white p-3 text-xs">
                          <div className="font-mono font-bold text-gray-400 mb-1">{round}. forduló</div>
                          <ul className="space-y-0.5">
                            {pairs.filter(pair => pair.round === round).map(pair => (
                              <li key={`${pair.home}-${pair.away}`} className="text-gray-800">{nameByKey.get(pair.home)} – {nameByKey.get(pair.away)}</li>
                            ))}
                          </ul>
                          {byes.filter(bye => bye.round === round).map(bye => (
                            <div key={bye.id} className="mt-1 text-gray-400">pihen: {nameByKey.get(bye.id)}</div>
                          ))}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
              <div className="flex justify-between">
                <button type="button" onClick={() => update({ step: 2 })} className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-4 py-2.5 text-xs font-bold text-gray-600 hover:bg-gray-50">
                  <ChevronLeft className="w-4 h-4" /> Vissza
                </button>
                <button type="button" onClick={() => update({ step: 4 })} className="inline-flex items-center gap-1 rounded-lg bg-brand-red px-5 py-2.5 text-xs font-bold text-white hover:bg-brand-maroon">
                  Tovább <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {state.step === 4 && (
            <div className="bg-white rounded-xl border p-5 space-y-5">
              <h4 className="font-bold text-gray-900">{state.seasonName} – összesítő</h4>
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[11px] uppercase tracking-wider text-gray-400 font-mono border-b">
                    <th className="py-2">Liga</th><th className="py-2 text-center">Nevezés</th><th className="py-2 text-center">Új játékos</th><th className="py-2 text-center">Forduló</th><th className="py-2 text-center">Mérkőzés</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {state.leagues.map((league, index) => {
                    const n = league.entries.length;
                    return (
                      <tr key={index}>
                        <td className="py-2 font-semibold">{leagueName(index)}</td>
                        <td className="py-2 text-center font-mono">{n}</td>
                        <td className="py-2 text-center font-mono">{league.entries.filter(entry => entry.isNewPerson).length}</td>
                        <td className="py-2 text-center font-mono">{n < 2 ? 0 : n % 2 === 0 ? n - 1 : n}</td>
                        <td className="py-2 text-center font-mono">{(n * (n - 1)) / 2}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              <IssueList issues={issues} />

              <label className="flex items-start gap-3 rounded-lg border border-gray-200 bg-gray-50 p-4 text-sm cursor-pointer">
                <input type="checkbox" checked={state.activate} onChange={e => update({ activate: e.target.checked })} className="mt-1" />
                <span>
                  <strong>Azonnali indítás</strong>
                  <span className="block text-xs text-gray-500">
                    A(z) {baseSeason.name} lezárul, a nyilvános oldalon az új ligák jelennek meg, és megnyílik az eredménybeküldés.
                    Ha nincs bejelölve, a bajnokság piszkozatként mentődik, és később ezen az oldalon indítható.
                  </span>
                </span>
              </label>

              <div className="flex justify-between">
                <button type="button" onClick={() => update({ step: 3 })} className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-4 py-2.5 text-xs font-bold text-gray-600 hover:bg-gray-50">
                  <ChevronLeft className="w-4 h-4" /> Vissza
                </button>
                <button
                  type="button"
                  disabled={busy || blocking.length > 0 || !!personsError}
                  onClick={handleCreate}
                  className="rounded-lg bg-brand-red px-5 py-3 text-xs font-mono font-bold uppercase tracking-wider text-white hover:bg-brand-maroon disabled:opacity-40"
                >
                  {busy ? 'Mentés...' : state.activate ? 'Létrehozás és indítás' : 'Mentés piszkozatként'}
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function IconButton({ children, title, onClick, disabled }: { children: React.ReactNode; title: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" title={title} aria-label={title} disabled={disabled} onClick={onClick} className="rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-800 disabled:opacity-25 disabled:hover:bg-transparent">
      {children}
    </button>
  );
}

function IssueList({ issues }: { issues: Array<{ level: 'error' | 'warning'; message: string }> }) {
  if (issues.length === 0) {
    return (
      <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-800 flex items-center gap-2">
        <CheckCircle2 className="w-4 h-4" /> Minden rendben, a névsor menthető.
      </div>
    );
  }
  return (
    <ul className="space-y-1.5">
      {issues.map((issue, index) => (
        <li key={index} className={`rounded-lg border px-4 py-2 text-xs flex gap-2 ${issue.level === 'error' ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-amber-200 bg-amber-50 text-amber-800'}`}>
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" /> {issue.message}
        </li>
      ))}
    </ul>
  );
}
