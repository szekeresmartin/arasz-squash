import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, GitMerge, Save, Search, Split } from 'lucide-react';
import type { Person } from '../types';
import type { PublicLeagueData } from '../lib/public-leagues';
import {
  classifyAdminDataError, createPerson, fetchAdminPersons, mergePersons, setPlayerPerson, updatePerson,
} from '../lib/admin-data';
import { findLikelyDuplicates, normalizeName, uniquePersonId } from '../lib/persons';
import { getPlayerDirectory } from '../lib/player-profiles';
import { getPlayerPath } from '../lib/routing';
import { isValidBirthYear, maxBirthYear, MIN_BIRTH_YEAR } from '../lib/birth-year';

interface AdminPersonsProps {
  publicData: PublicLeagueData;
  getAccessToken: () => Promise<string>;
  onDataChanged: () => void;
}

export default function AdminPersons({ publicData, getAccessToken, onDataChanged }: AdminPersonsProps) {
  const directory = useMemo(() => getPlayerDirectory(publicData), [publicData]);
  const [persons, setPersons] = useState<Person[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, { name: string; note: string; birthYear: string }>>({});
  const [dismissedPairs, setDismissedPairs] = useState<Set<string>>(new Set());

  useEffect(() => {
    let cancelled = false;
    void getAccessToken()
      .then(token => fetchAdminPersons(token))
      .then(rows => { if (!cancelled) { setPersons(rows); setLoadError(null); } })
      .catch(error => { if (!cancelled) setLoadError(classifyAdminDataError(error).message); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [publicData]);

  const entriesByPerson = useMemo(() => {
    const map = new Map<string, Array<{ playerId: string; label: string }>>();
    for (const profile of directory.profiles) {
      map.set(profile.id, profile.seasons.map(season => ({
        playerId: season.playerId,
        label: `${season.seasonName} · ${season.leagueName} · „${season.entryName}”`,
      })));
    }
    return map;
  }, [directory]);

  const duplicates = useMemo(
    () => (persons ? findLikelyDuplicates(persons).filter(([a, b]) => !dismissedPairs.has(`${a.id}|${b.id}`)) : []),
    [persons, dismissedPairs],
  );

  const visible = useMemo(() => {
    if (!persons) return [];
    const needle = normalizeName(query);
    return persons.filter(person => !needle || normalizeName(person.name).includes(needle) || person.id.includes(needle.replace(/\s+/g, '-')));
  }, [persons, query]);

  const run = async (action: (token: string) => Promise<void>, success: string) => {
    setBusy(true);
    setMessage(null);
    try {
      await action(await getAccessToken());
      setMessage({ tone: 'ok', text: success });
      onDataChanged();
    } catch (error) {
      setMessage({ tone: 'error', text: classifyAdminDataError(error).message });
    } finally {
      setBusy(false);
    }
  };

  const describe = (person: Person) => {
    const entries = entriesByPerson.get(person.id) ?? [];
    const pyramidPosition = directory.byId.get(person.id)?.pyramid?.position;
    const parts = entries.map(entry => entry.label);
    if (pyramidPosition) parts.push(`Piramis ${pyramidPosition}. hely`);
    return parts.length > 0 ? parts.join('; ') : 'nincs nevezése';
  };

  const handleMerge = (source: Person, target: Person) => {
    if (!window.confirm(`Összevonod? „${source.name}” (#${source.id}) minden nevezése „${target.name}” (#${target.id}) adatlapjára kerül, a #${source.id} azonosító megszűnik.`)) return;
    void run(token => mergePersons(token, source.id, target.id), `${source.name} összevonva: #${target.id}.`);
  };

  const handleDetach = (person: Person, playerId: string, label: string) => {
    if (!persons) return;
    const newId = uniquePersonId(person.name, new Set(persons.map(p => p.id)));
    if (!window.confirm(`A(z) ${label} nevezés külön személyhez kerül (#${newId}). Folytatod?`)) return;
    void run(async token => {
      await createPerson(token, { id: newId, name: person.name, note: '' });
      await setPlayerPerson(token, playerId, newId);
    }, `Leválasztva: #${newId}. Adj neki megkülönböztető megjegyzést.`);
  };

  const handleSave = (person: Person) => {
    const draft = drafts[person.id];
    if (!draft || !draft.name.trim()) return;
    const year = draft.birthYear.trim() ? Number(draft.birthYear) : 0;
    if (year && !isValidBirthYear(year)) {
      setMessage({ tone: 'error', text: `Érvénytelen születési év (${MIN_BIRTH_YEAR}–${maxBirthYear()}).` });
      return;
    }
    void run(token => updatePerson(token, { id: person.id, name: draft.name, note: draft.note, birthYear: year }), 'Mentve.').then(() => {
      setDrafts(current => { const next = { ...current }; delete next[person.id]; return next; });
    });
  };

  return (
    <div className="space-y-6 animate-fadeIn" id="admin-persons">
      <div className="bg-white p-5 rounded-xl border">
        <h3 className="font-display font-bold text-lg text-gray-900">Játékos-azonosítók</h3>
        <p className="text-xs text-gray-500 mt-1">
          Minden játékos egyedi azonosítót kap (pl. <code>nagy-zoltan</code>, <code>nagy-zoltan-2</code>), ez köti össze a szezonjait
          az adatlapon. Azonos nevű játékosokat a megjegyzés különbözteti meg (csak itt látszik). Ha valaki két azonosítón szerepel,
          vond össze; ha egy azonosító alatt két ember van, válaszd le a nevezést.
        </p>
      </div>

      {loadError && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 flex gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" /> <span>{loadError}</span>
        </div>
      )}
      {message && (
        <div className={`rounded-xl border px-4 py-3 text-sm flex gap-2 ${message.tone === 'ok' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-rose-200 bg-rose-50 text-rose-800'}`}>
          {message.tone === 'ok' ? <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" /> : <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />}
          <span>{message.text}</span>
        </div>
      )}

      {duplicates.length > 0 && (
        <div className="bg-white rounded-xl border p-5 space-y-3">
          <h4 className="text-sm font-bold text-gray-900">Hasonló nevek – ugyanaz a személy?</h4>
          {duplicates.map(([a, b]) => (
            <div key={`${a.id}|${b.id}`} className="rounded-lg border border-amber-200 bg-amber-50/50 p-3 text-xs space-y-2">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {[a, b].map(person => (
                  <div key={person.id}>
                    <strong className="text-sm text-gray-900">{person.name}</strong> <span className="font-mono text-gray-400">#{person.id}</span>
                    {person.note && <span className="text-gray-600"> · {person.note}</span>}
                    <div className="text-gray-500">{describe(person)}</div>
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={busy} onClick={() => handleMerge(b, a)} className="inline-flex items-center gap-1 rounded-md border border-gray-200 bg-white px-2.5 py-1 font-bold text-gray-700 hover:border-brand-red disabled:opacity-50">
                  <GitMerge className="w-3.5 h-3.5" /> Összevonás → #{a.id}
                </button>
                <button type="button" disabled={busy} onClick={() => handleMerge(a, b)} className="inline-flex items-center gap-1 rounded-md border border-gray-200 bg-white px-2.5 py-1 font-bold text-gray-700 hover:border-brand-red disabled:opacity-50">
                  <GitMerge className="w-3.5 h-3.5" /> Összevonás → #{b.id}
                </button>
                <button type="button" onClick={() => setDismissedPairs(current => new Set(current).add(`${a.id}|${b.id}`))} className="rounded-md px-2.5 py-1 font-bold text-gray-500 hover:bg-white">
                  Különböző emberek
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <label className="flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-3 focus-within:border-brand-red">
        <Search className="w-4 h-4 text-gray-400" />
        <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Keresés név vagy azonosító szerint" className="w-full bg-transparent text-sm outline-none" />
      </label>

      {persons && (
        <div className="bg-white rounded-xl border divide-y">
          {visible.map(person => {
            const draft = drafts[person.id] ?? { name: person.name, note: person.note ?? '', birthYear: person.birthYear ? String(person.birthYear) : '' };
            const dirty = draft.name !== person.name || draft.note !== (person.note ?? '') || draft.birthYear !== (person.birthYear ? String(person.birthYear) : '');
            const entries = entriesByPerson.get(person.id) ?? [];
            return (
              <div key={person.id} className="p-4 space-y-2">
                <div className="flex flex-col lg:flex-row lg:items-center gap-2">
                  <input
                    value={draft.name}
                    onChange={e => setDrafts(current => ({ ...current, [person.id]: { ...draft, name: e.target.value } }))}
                    className="lg:w-56 rounded-lg border bg-gray-50 px-3 py-1.5 text-sm font-semibold"
                    aria-label="Név"
                  />
                  <input
                    value={draft.note}
                    onChange={e => setDrafts(current => ({ ...current, [person.id]: { ...draft, note: e.target.value } }))}
                    placeholder="Megjegyzés (pl. település) – csak az adminban látszik"
                    className="flex-1 rounded-lg border bg-gray-50 px-3 py-1.5 text-sm"
                    aria-label="Megjegyzés"
                  />
                  <input
                    value={draft.birthYear}
                    onChange={e => setDrafts(current => ({ ...current, [person.id]: { ...draft, birthYear: e.target.value.replace(/\D/g, '').slice(0, 4) } }))}
                    inputMode="numeric"
                    placeholder="Szül. év"
                    title="Születési év – az adatlapon nyilvánosan látszik"
                    className="w-24 rounded-lg border bg-gray-50 px-3 py-1.5 text-sm"
                    aria-label="Születési év"
                  />
                  <span className="flex items-center gap-2">
                    <a href={getPlayerPath(person.id)} target="_blank" rel="noreferrer" className="font-mono text-xs text-gray-400 hover:text-brand-red">#{person.id}</a>
                    <button type="button" disabled={!dirty || busy} onClick={() => handleSave(person)} className="inline-flex items-center gap-1 rounded-lg bg-brand-red px-3 py-1.5 text-xs font-bold text-white disabled:opacity-30">
                      <Save className="w-3.5 h-3.5" /> Mentés
                    </button>
                    <select
                      value=""
                      disabled={busy}
                      onChange={e => {
                        const target = persons.find(p => p.id === e.target.value);
                        if (target) handleMerge(person, target);
                      }}
                      className="max-w-40 rounded-lg border bg-white px-2 py-1.5 text-xs"
                      aria-label="Összevonás"
                    >
                      <option value="">Összevonás ezzel…</option>
                      {persons.filter(p => p.id !== person.id).map(p => <option key={p.id} value={p.id}>{p.name} (#{p.id})</option>)}
                    </select>
                  </span>
                </div>
                <ul className="flex flex-wrap gap-1.5 text-[11px] text-gray-500">
                  {entries.length === 0 && !directory.byId.get(person.id)?.pyramid?.position && <li className="italic">nincs nevezése</li>}
                  {directory.byId.get(person.id)?.pyramid?.position && (
                    <li className="rounded-md border border-gray-150 bg-gray-50 px-2 py-0.5">Piramis · {directory.byId.get(person.id)?.pyramid?.position}. hely</li>
                  )}
                  {entries.map(entry => (
                    <li key={entry.playerId} className="inline-flex items-center gap-1 rounded-md border border-gray-150 bg-gray-50 pl-2 pr-1 py-0.5">
                      {entry.label}
                      {entries.length > 1 && (
                        <button type="button" title="Leválasztás külön személyre" disabled={busy} onClick={() => handleDetach(person, entry.playerId, entry.label)} className="rounded p-0.5 text-gray-400 hover:bg-white hover:text-gray-800">
                          <Split className="w-3 h-3" />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
