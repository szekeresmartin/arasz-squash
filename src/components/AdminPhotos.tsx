import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Camera, Check, CheckCircle2, Loader2, Trash2, X } from 'lucide-react';
import type { PublicLeagueData } from '../lib/public-leagues';
import {
  approvePhotoSubmission, downloadPhotoSubmission, fetchPendingPhotoSubmissions, rejectPhotoSubmission, removePersonPhoto,
  type PhotoSubmission,
} from '../lib/player-photos';
import { getPlayerPath } from '../lib/routing';
import { fetchPendingBirthYears, reviewBirthYear, type BirthYearSubmission } from '../lib/birth-year';

interface AdminPhotosProps {
  publicData: PublicLeagueData;
  getAccessToken: () => Promise<string>;
  onDataChanged: () => void;
  onPendingCountChange?: (count: number) => void;
}

type LoadedSubmission = PhotoSubmission & { blob: Blob | null; previewUrl: string | null };

const errorText = (error: unknown) => (error instanceof Error ? error.message : 'Ismeretlen hiba történt.');

export default function AdminPhotos({ publicData, getAccessToken, onDataChanged, onPendingCountChange }: AdminPhotosProps) {
  const [submissions, setSubmissions] = useState<LoadedSubmission[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [birthYears, setBirthYears] = useState<BirthYearSubmission[]>([]);

  const personById = useMemo(() => new Map(publicData.persons.map(person => [person.id, person])), [publicData]);
  const withPhoto = useMemo(
    () => publicData.persons.filter(person => person.photoUrl).sort((a, b) => a.name.localeCompare(b.name, 'hu')),
    [publicData],
  );

  useEffect(() => {
    let cancelled = false;
    const created: string[] = [];
    void (async () => {
      try {
        const token = await getAccessToken();
        // A születési évek a 000024 előtt még nincsenek: ilyenkor üres lista.
        const birthYearRows = await fetchPendingBirthYears(token).catch(() => []);
        if (!cancelled) setBirthYears(birthYearRows);
        const rows = await fetchPendingPhotoSubmissions(token);
        const loaded = await Promise.all(rows.map(async row => {
          const blob = await downloadPhotoSubmission(token, row.storagePath).catch(() => null);
          const previewUrl = blob ? URL.createObjectURL(blob) : null;
          if (previewUrl) created.push(previewUrl);
          return { ...row, blob, previewUrl };
        }));
        if (!cancelled) {
          setSubmissions(loaded);
          setLoadError(null);
          onPendingCountChange?.(loaded.filter(row => row.blob).length + birthYearRows.length);
        }
      } catch (error) {
        if (!cancelled) setLoadError(errorText(error));
      }
    })();
    return () => {
      cancelled = true;
      created.forEach(url => URL.revokeObjectURL(url));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadKey]);

  const run = async (id: string, action: (token: string) => Promise<void>, success: string) => {
    setBusyId(id);
    setMessage(null);
    try {
      await action(await getAccessToken());
      setMessage({ tone: 'ok', text: success });
      setReloadKey(key => key + 1);
      onDataChanged();
    } catch (error) {
      setMessage({ tone: 'error', text: errorText(error) });
    } finally {
      setBusyId(null);
    }
  };

  const handleApprove = (submission: LoadedSubmission) => {
    if (!submission.blob) return;
    const person = personById.get(submission.personId);
    const blob = submission.blob;
    void run(
      submission.id,
      token => approvePhotoSubmission(token, submission, blob, person?.photoPath),
      `Jóváhagyva: ${person?.name ?? submission.personId} képe kikerült az adatlapra.`,
    );
  };

  const handleReject = (submission: LoadedSubmission) => {
    const person = personById.get(submission.personId);
    if (!window.confirm(`Elutasítod és törlöd ${person?.name ?? submission.personId} beküldött képét?`)) return;
    void run(submission.id, token => rejectPhotoSubmission(token, submission), 'Elutasítva, a kép törölve.');
  };

  const handleRemove = (personId: string, name: string, path: string) => {
    if (!window.confirm(`Leveszed ${name} képét az adatlapról? A kép végleg törlődik.`)) return;
    void run(personId, token => removePersonPhoto(token, personId, path), `${name} képe levéve.`);
  };

  const pending = submissions ?? [];

  return (
    <div className="space-y-6 animate-fadeIn" id="admin-photos">
      <div className="bg-white p-5 rounded-xl border">
        <h3 className="font-display font-bold text-lg text-gray-900">Adatlap-beküldések</h3>
        <p className="text-xs text-gray-500 mt-1">
          A játékos-adatlapon bárki beküldhet képet és születési évet; ezek csak itt, a jóváhagyás után jelennek meg.
          Jóváhagyáskor a játékos korábbi képe, illetve születési éve lecserélődik.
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

      <section className="bg-white rounded-xl border p-5 space-y-4">
        <h4 className="text-sm font-bold text-gray-900">Jóváhagyásra vár ({pending.filter(row => row.blob).length})</h4>
        {submissions === null && !loadError && (
          <p className="flex items-center gap-2 text-sm text-gray-500"><Loader2 className="w-4 h-4 animate-spin" /> Betöltés…</p>
        )}
        {submissions !== null && pending.length === 0 && <p className="text-sm text-gray-500">Nincs beküldött kép.</p>}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {pending.map(submission => {
            const person = personById.get(submission.personId);
            const busy = busyId === submission.id;
            return (
              <div key={submission.id} className="flex gap-3 rounded-lg border border-gray-150 p-3">
                <div className="flex gap-2 shrink-0">
                  <PhotoThumb url={submission.previewUrl} label="Beküldött" />
                  <PhotoThumb url={person?.photoUrl ?? null} label="Jelenlegi" />
                </div>
                <div className="min-w-0 flex-1 space-y-2 text-xs text-gray-500">
                  <a href={getPlayerPath(submission.personId)} target="_blank" rel="noreferrer" className="block text-sm font-bold text-gray-900 hover:text-brand-red">
                    {person?.name ?? submission.personId}
                  </a>
                  <p>Beküldte: <strong className="text-gray-700">{submission.submitterName || '–'}</strong></p>
                  <p>{new Date(submission.createdAt).toLocaleString('hu-HU', { dateStyle: 'short', timeStyle: 'short' })}</p>
                  {!submission.blob && <p className="text-amber-700">A feltöltés félbemaradt, a kép nem érkezett meg.</p>}
                  <div className="flex flex-wrap gap-2 pt-1">
                    {submission.blob && (
                      <button type="button" disabled={busyId !== null} onClick={() => handleApprove(submission)} className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 font-bold text-white disabled:opacity-50">
                        {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />} Jóváhagyás
                      </button>
                    )}
                    <button type="button" disabled={busyId !== null} onClick={() => handleReject(submission)} className="inline-flex items-center gap-1 rounded-md border border-gray-200 bg-white px-2.5 py-1 font-bold text-gray-700 hover:border-rose-400 hover:text-rose-700 disabled:opacity-50">
                      <X className="w-3.5 h-3.5" /> {submission.blob ? 'Elutasítás' : 'Törlés'}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section className="bg-white rounded-xl border p-5 space-y-3">
        <h4 className="text-sm font-bold text-gray-900">Születési évek jóváhagyásra ({birthYears.length})</h4>
        {birthYears.length === 0 && <p className="text-sm text-gray-500">Nincs beküldött születési év.</p>}
        <ul className="divide-y divide-gray-100">
          {birthYears.map(item => {
            const person = personById.get(item.personId);
            return (
              <li key={item.id} className="flex flex-col sm:flex-row sm:items-center gap-2 py-2.5 text-sm">
                <span className="flex-1">
                  <a href={getPlayerPath(item.personId)} target="_blank" rel="noreferrer" className="font-bold text-gray-900 hover:text-brand-red">
                    {person?.name ?? item.personId}
                  </a>
                  <span className="ml-2 rounded-md bg-gray-100 px-2 py-0.5 font-mono font-bold text-gray-800">{item.birthYear}</span>
                  {person?.birthYear && person.birthYear !== item.birthYear && (
                    <span className="ml-2 text-xs text-amber-700">(most: {person.birthYear})</span>
                  )}
                  <span className="block text-xs text-gray-500">
                    Beküldte: <strong className="text-gray-700">{item.submitterName || '–'}</strong> · {new Date(item.createdAt).toLocaleString('hu-HU', { dateStyle: 'short', timeStyle: 'short' })}
                  </span>
                </span>
                <span className="flex gap-2">
                  <button type="button" disabled={busyId !== null} onClick={() => void run(item.id, token => reviewBirthYear(token, item.id, true), `Jóváhagyva: ${person?.name ?? item.personId} születési éve ${item.birthYear}.`)} className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-bold text-white disabled:opacity-50">
                    <Check className="w-3.5 h-3.5" /> Jóváhagyás
                  </button>
                  <button type="button" disabled={busyId !== null} onClick={() => void run(item.id, token => reviewBirthYear(token, item.id, false), 'Elutasítva.')} className="inline-flex items-center gap-1 rounded-md border border-gray-200 bg-white px-2.5 py-1 text-xs font-bold text-gray-700 hover:border-rose-400 hover:text-rose-700 disabled:opacity-50">
                    <X className="w-3.5 h-3.5" /> Elutasítás
                  </button>
                </span>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="bg-white rounded-xl border p-5 space-y-4">
        <h4 className="text-sm font-bold text-gray-900">Adatlapon lévő képek ({withPhoto.length})</h4>
        {withPhoto.length === 0 && <p className="text-sm text-gray-500">Még egy játékosnak sincs képe.</p>}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
          {withPhoto.map(person => (
            <div key={person.id} className="space-y-1 text-xs">
              <img src={person.photoUrl} alt={person.name} className="w-full aspect-[4/5] rounded-lg border object-cover bg-gray-100" />
              <p className="font-semibold text-gray-800 truncate">{person.name}</p>
              {person.photoPath && (
                <button type="button" disabled={busyId !== null} onClick={() => handleRemove(person.id, person.name, person.photoPath!)} className="inline-flex items-center gap-1 text-gray-500 hover:text-rose-700 disabled:opacity-50">
                  <Trash2 className="w-3 h-3" /> Levétel
                </button>
              )}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

function PhotoThumb({ url, label }: { url: string | null; label: string }) {
  return (
    <figure className="w-20 space-y-1 text-center">
      {url ? (
        <img src={url} alt={label} className="w-20 aspect-[4/5] rounded-md border object-cover bg-gray-100" />
      ) : (
        <div className="flex w-20 aspect-[4/5] items-center justify-center rounded-md border-2 border-dashed border-gray-200 bg-gray-50 text-gray-300">
          <Camera className="w-6 h-6" />
        </div>
      )}
      <figcaption className="text-[10px] uppercase tracking-wide text-gray-400">{label}</figcaption>
    </figure>
  );
}
