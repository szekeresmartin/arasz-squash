import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowDown, ArrowUp, Check, CheckCircle2, Loader2, RotateCcw, Save, UserPlus, X } from 'lucide-react';
import type { PublicLeagueData } from '../lib/public-leagues';
import { findPersonMatches, uniquePersonId, type PersonMatch } from '../lib/persons';
import { getPlayerDirectory } from '../lib/player-profiles';
import {
  fetchPendingPyramidMatches, pyramidCell, reviewPyramidMatch, savePyramid, type PendingPyramidMatch,
} from '../lib/pyramid';
import { getPlayerPath } from '../lib/routing';

interface AdminPyramidProps {
  publicData: PublicLeagueData;
  getAccessToken: () => Promise<string>;
  onDataChanged: () => void;
  onPendingCountChange?: (count: number) => void;
}

type DraftEntry = {
  key: string;
  personId: string;
  name: string;
  isNewPerson: boolean;
  candidates?: PersonMatch[];
  resolved: boolean;
};

const errorText = (error: unknown) => (error instanceof Error ? error.message : 'Ismeretlen hiba történt.');

export default function AdminPyramid({ publicData, getAccessToken, onDataChanged, onPendingCountChange }: AdminPyramidProps) {
  const entries = publicData.pyramid?.entries ?? [];
  const directory = useMemo(() => getPlayerDirectory(publicData), [publicData]);
  const nameOf = (personId: string) =>
    entries.find(entry => entry.personId === personId)?.name ?? publicData.persons.find(p => p.id === personId)?.name ?? personId;
  const positionOf = (personId: string) => entries.find(entry => entry.personId === personId)?.position;

  const [pending, setPending] = useState<PendingPyramidMatch[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [draft, setDraft] = useState<DraftEntry[] | null>(null);
  const [removed, setRemoved] = useState<DraftEntry[]>([]);
  const [paste, setPaste] = useState('');

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const rows = await fetchPendingPyramidMatches(await getAccessToken());
        if (!cancelled) {
          setPending(rows);
          setLoadError(null);
          onPendingCountChange?.(rows.length);
        }
      } catch (error) {
        if (!cancelled) setLoadError(errorText(error));
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadKey]);

  const baseList = useMemo<DraftEntry[]>(
    () => [...entries].sort((a, b) => a.position - b.position)
      .map(entry => ({ key: entry.personId, personId: entry.personId, name: entry.name, isNewPerson: false, resolved: true })),
    [entries],
  );
  const list = draft ?? baseList;
  const dirty = draft !== null;
  const unresolved = list.filter(entry => !entry.resolved).length;
  const duplicatePersons = useMemo(() => {
    const seen = new Set<string>();
    const dupes = new Set<string>();
    for (const entry of list) {
      if (!entry.resolved) continue;
      if (seen.has(entry.personId)) dupes.add(entry.personId);
      seen.add(entry.personId);
    }
    return dupes;
  }, [list]);

  const edit = (update: (current: DraftEntry[]) => DraftEntry[]) => setDraft(current => update(current ?? baseList));

  const move = (index: number, delta: number) => edit(current => {
    const next = current.slice();
    const target = index + delta;
    if (target < 0 || target >= next.length) return current;
    [next[index], next[target]] = [next[target], next[index]];
    return next;
  });

  const remove = (index: number) => {
    const entry = list[index];
    if (!entry.isNewPerson) setRemoved(current => [...current, entry]);
    edit(current => current.filter((_, i) => i !== index));
  };

  const restore = (key: string) => {
    const entry = removed.find(item => item.key === key);
    if (!entry) return;
    setRemoved(current => current.filter(item => item.key !== key));
    edit(current => [...current, entry]);
  };

  const describe = (personId: string) => {
    const profile = directory.byId.get(personId);
    const season = profile?.seasons[0];
    return season ? `utoljára ${season.seasonName} ${season.leagueName}` : profile?.honours.length ? 'csak a liga történetében' : 'nincs ligameccse';
  };

  const addPasted = () => {
    const names = paste.split(/[\n;,]+/).map(name => name.replace(/^\s*\d+[.)]\s*/, '').trim()).filter(Boolean);
    if (names.length === 0) return;
    edit(current => {
      const taken = new Set([...publicData.persons.map(p => p.id), ...current.filter(e => e.isNewPerson).map(e => e.personId)]);
      const added = names.map((name, index): DraftEntry => {
        const key = `new:${Date.now()}:${index}`;
        const matches = findPersonMatches(name, publicData.persons);
        const exact = matches.filter(match => match.kind === 'exact');
        if (exact.length === 1 && !matches.some(match => match.kind === 'base')) {
          return { key, personId: exact[0].person.id, name: exact[0].person.name, isNewPerson: false, resolved: true };
        }
        if (matches.length === 0) {
          const personId = uniquePersonId(name, taken);
          taken.add(personId);
          return { key, personId, name, isNewPerson: true, resolved: true };
        }
        return { key, personId: '', name, isNewPerson: false, candidates: matches, resolved: false };
      });
      return [...current, ...added];
    });
    setPaste('');
  };

  const resolve = (key: string, choice: string) => edit(current => {
    const taken = new Set([...publicData.persons.map(p => p.id), ...current.filter(e => e.isNewPerson && e.key !== key).map(e => e.personId)]);
    return current.map(entry => {
      if (entry.key !== key) return entry;
      if (choice === '') return { ...entry, resolved: false, personId: '', isNewPerson: false };
      if (choice === '__new__') return { ...entry, resolved: true, isNewPerson: true, personId: uniquePersonId(entry.name, taken) };
      const person = publicData.persons.find(p => p.id === choice);
      return { ...entry, resolved: true, isNewPerson: false, personId: choice, name: person?.name ?? entry.name };
    });
  });

  const discard = () => { setDraft(null); setRemoved([]); };

  const run = async (action: (token: string) => Promise<void>, success: string, after?: () => void) => {
    setBusy(true);
    setMessage(null);
    try {
      await action(await getAccessToken());
      setMessage({ tone: 'ok', text: success });
      after?.();
      setReloadKey(key => key + 1);
      onDataChanged();
    } catch (error) {
      setMessage({ tone: 'error', text: errorText(error) });
    } finally {
      setBusy(false);
    }
  };

  const handleSave = () => {
    if (unresolved > 0 || duplicatePersons.size > 0) return;
    const newPersons = list.filter(entry => entry.isNewPerson).map(entry => ({ id: entry.personId, name: entry.name }));
    void run(token => savePyramid(token, list, newPersons), 'A piramis új állása elmentve.', discard);
  };

  const handleReview = (match: PendingPyramidMatch, approve: boolean) => {
    if (!approve && !window.confirm('Elutasítod ezt az eredményt? A piramis nem változik.')) return;
    void run(
      token => reviewPyramidMatch(token, match.id, approve),
      approve ? 'Jóváhagyva, a piramis frissült.' : 'Elutasítva.',
    );
  };

  if (!publicData.pyramid) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 flex gap-2">
        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
        <span>A Piramis még nincs bekapcsolva: futtasd le a supabase/migrations/20261127_000022_pyramid.sql fájlt a Supabase SQL Editorban.</span>
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-fadeIn" id="admin-pyramid">
      <div className="bg-white p-5 rounded-xl border">
        <h3 className="font-display font-bold text-lg text-gray-900">Piramis ranglista</h3>
        <p className="text-xs text-gray-500 mt-1">
          A beküldött kihívásos eredményeket itt kell jóváhagyni; ha a kihívó nyert, a két játékos automatikusan helyet cserél.
          Lent a teljes sorrend kézzel is igazítható, és itt lehet új belépőket a lista aljára tenni.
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

      <section className="bg-white rounded-xl border p-5 space-y-3">
        <h4 className="text-sm font-bold text-gray-900">Jóváhagyásra vár ({pending?.length ?? 0})</h4>
        {pending === null && !loadError && (
          <p className="flex items-center gap-2 text-sm text-gray-500"><Loader2 className="w-4 h-4 animate-spin" /> Betöltés…</p>
        )}
        {pending !== null && pending.length === 0 && <p className="text-sm text-gray-500">Nincs beküldött eredmény.</p>}
        {dirty && pending && pending.length > 0 && (
          <p className="text-xs text-amber-700">A jóváhagyás előtt mentsd el vagy vesd el a sorrend módosításait.</p>
        )}
        {pending?.map(match => {
          const challengerWon = match.challengerSets > match.defenderSets;
          const nowChallenger = positionOf(match.challengerPersonId);
          const nowDefender = positionOf(match.defenderPersonId);
          const willSwap = challengerWon && nowChallenger !== undefined && nowDefender !== undefined && nowChallenger > nowDefender;
          const moved = nowChallenger !== match.challengerPosition || nowDefender !== match.defenderPosition;
          return (
            <div key={match.id} className="rounded-lg border border-gray-150 p-3 text-sm space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-gray-800">
                  <strong>{nameOf(match.challengerPersonId)}</strong> ({match.challengerPosition}.) kihívta{' '}
                  <strong>{nameOf(match.defenderPersonId)}</strong> ({match.defenderPosition}.)
                </span>
                <span className="rounded-md bg-gray-100 px-2 py-0.5 font-mono font-bold">
                  {match.isWalkover ? 'játék nélkül' : `${match.challengerSets}:${match.defenderSets}`}
                </span>
              </div>
              <p className="text-xs text-gray-500">
                {match.playedOn ? `${match.playedOn.replace(/-/g, '.')} · ` : ''}Beküldte: <strong className="text-gray-700">{match.submitterName || '–'}</strong>
                {match.comment ? ` · „${match.comment}”` : ''}
              </p>
              <p className={`text-xs ${willSwap ? 'text-emerald-700' : 'text-gray-500'}`}>
                {willSwap
                  ? `Jóváhagyás után helyet cserélnek: ${nameOf(match.challengerPersonId)} → ${nowDefender}., ${nameOf(match.defenderPersonId)} → ${nowChallenger}.`
                  : challengerWon ? 'A kihívó nyert, de már nem áll hátrébb – a helyek nem változnak.' : 'A kihívott nyert, a helyek nem változnak.'}
                {moved && ' (A beküldés óta változtak a helyek.)'}
              </p>
              <div className="flex gap-2">
                <button type="button" disabled={busy || dirty} onClick={() => handleReview(match, true)} className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-bold text-white disabled:opacity-50">
                  <Check className="w-3.5 h-3.5" /> Jóváhagyás
                </button>
                <button type="button" disabled={busy} onClick={() => handleReview(match, false)} className="inline-flex items-center gap-1 rounded-md border border-gray-200 bg-white px-2.5 py-1 text-xs font-bold text-gray-700 hover:border-rose-400 hover:text-rose-700 disabled:opacity-50">
                  <X className="w-3.5 h-3.5" /> Elutasítás
                </button>
              </div>
            </div>
          );
        })}
      </section>

      <section className="bg-white rounded-xl border p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm font-bold text-gray-900">Állás ({list.length} játékos)</h4>
          {dirty && (
            <span className="flex gap-2">
              <button type="button" onClick={discard} disabled={busy} className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-bold text-gray-600 hover:bg-gray-50">
                <RotateCcw className="w-3.5 h-3.5" /> Elvetés
              </button>
              <button type="button" onClick={handleSave} disabled={busy || unresolved > 0 || duplicatePersons.size > 0} className="inline-flex items-center gap-1 rounded-lg bg-brand-red px-3 py-1.5 text-xs font-bold text-white disabled:opacity-40">
                {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />} Mentés
              </button>
            </span>
          )}
        </div>
        {(unresolved > 0 || duplicatePersons.size > 0) && (
          <p className="text-xs text-amber-700">
            {unresolved > 0 && `${unresolved} új név még nincs párosítva. `}
            {duplicatePersons.size > 0 && 'Valaki kétszer szerepel a listában.'}
          </p>
        )}

        <ol className="divide-y divide-gray-100 rounded-lg border border-gray-150">
          {list.map((entry, index) => {
            const position = index + 1;
            const changed = !entry.isNewPerson && positionOf(entry.personId) !== position;
            return (
              <li key={entry.key} className={`flex flex-wrap items-center gap-2 px-3 py-2 text-sm ${!entry.resolved ? 'bg-amber-50/70' : duplicatePersons.has(entry.personId) ? 'bg-rose-50' : ''}`}>
                <span className="w-16 shrink-0 font-mono text-xs text-gray-400">
                  {position}. <span className="text-[10px]">({pyramidCell(position).row}. sor)</span>
                </span>
                <span className="min-w-0 flex-1">
                  {entry.resolved && !entry.isNewPerson ? (
                    <a href={getPlayerPath(entry.personId)} target="_blank" rel="noreferrer" className="font-semibold text-gray-900 hover:text-brand-red">{entry.name}</a>
                  ) : (
                    <span className="font-semibold text-gray-900">{entry.name}</span>
                  )}
                  <span className="ml-2 text-[11px] text-gray-400">
                    {entry.isNewPerson ? `új játékos · #${entry.personId}` : entry.resolved ? `#${entry.personId} · ${describe(entry.personId)}` : ''}
                    {changed && <span className="ml-1 text-brand-red">· korábban {positionOf(entry.personId)}.</span>}
                  </span>
                  {entry.candidates && (
                    <select
                      value={!entry.resolved ? '' : entry.isNewPerson ? '__new__' : entry.personId}
                      onChange={event => resolve(entry.key, event.target.value)}
                      className="mt-1 block w-full max-w-md rounded-md border border-amber-300 bg-white px-2 py-1 text-xs"
                      aria-label={`${entry.name}: melyik játékos?`}
                    >
                      <option value="">Melyik játékos? – válassz</option>
                      {entry.candidates.map(candidate => (
                        <option key={candidate.person.id} value={candidate.person.id}>
                          {candidate.person.name} · #{candidate.person.id} · {describe(candidate.person.id)}
                        </option>
                      ))}
                      <option value="__new__">Új játékos: {entry.name}</option>
                    </select>
                  )}
                </span>
                <span className="flex shrink-0 gap-1">
                  <button type="button" onClick={() => move(index, -1)} disabled={index === 0} aria-label="Feljebb" className="rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-800 disabled:opacity-30"><ArrowUp className="w-4 h-4" /></button>
                  <button type="button" onClick={() => move(index, 1)} disabled={index === list.length - 1} aria-label="Lejjebb" className="rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-800 disabled:opacity-30"><ArrowDown className="w-4 h-4" /></button>
                  <button type="button" onClick={() => remove(index)} aria-label="Kivétel a piramisból" className="rounded p-1 text-gray-400 hover:bg-rose-50 hover:text-rose-700"><X className="w-4 h-4" /></button>
                </span>
              </li>
            );
          })}
        </ol>

        {removed.length > 0 && (
          <div className="rounded-lg border border-gray-150 bg-gray-50 p-3 text-xs text-gray-600 space-y-1">
            <p className="font-bold">Kivéve (mentéskor kikerülnek, a mögöttük állók feljebb lépnek):</p>
            <div className="flex flex-wrap gap-1.5">
              {removed.map(entry => (
                <button key={entry.key} type="button" onClick={() => restore(entry.key)} className="rounded-md border border-gray-200 bg-white px-2 py-0.5 hover:border-brand-red">
                  {entry.name} ↺
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="space-y-2">
          <label className="block text-xs font-bold text-gray-600" htmlFor="pyramid-paste">Új belépők (a lista aljára kerülnek, soronként egy név)</label>
          <textarea
            id="pyramid-paste"
            value={paste}
            onChange={event => setPaste(event.target.value)}
            rows={3}
            placeholder={'Kiss Péter\nNagy Anna'}
            className="w-full rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm"
          />
          <button type="button" onClick={addPasted} disabled={!paste.trim()} className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-bold text-gray-700 hover:border-brand-red hover:text-brand-red disabled:opacity-40">
            <UserPlus className="w-3.5 h-3.5" /> Hozzáadás a lista aljára
          </button>
        </div>
      </section>
    </div>
  );
}
