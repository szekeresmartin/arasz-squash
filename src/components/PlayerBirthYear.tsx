import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Loader2, X } from 'lucide-react';
import { formatBirthYear, maxBirthYear, MIN_BIRTH_YEAR, submitBirthYear } from '../lib/birth-year';

interface PlayerBirthYearProps {
  personId: string;
  name: string;
  birthYear?: number;
  canSubmit: boolean;
}

/** Az adatlap „Születési év” sora: érték, vagy beküldés jóváhagyásra. */
export default function PlayerBirthYear({ personId, name, birthYear, canSubmit }: PlayerBirthYearProps) {
  const [open, setOpen] = useState(false);

  return (
    <>
      {birthYear ? (
        <span>
          {formatBirthYear(birthYear)}
          {canSubmit && (
            <button type="button" onClick={() => setOpen(true)} className="ml-2 text-xs text-gray-400 hover:text-brand-red hover:underline">
              javítás
            </button>
          )}
        </span>
      ) : canSubmit ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="rounded-lg border border-dashed border-gray-300 px-2.5 py-0.5 text-sm font-semibold text-gray-500 hover:border-brand-red hover:text-brand-red"
          id="birth-year-open"
        >
          Megadom
        </button>
      ) : (
        '–'
      )}
      {open && <BirthYearDialog personId={personId} name={name} current={birthYear} onClose={() => setOpen(false)} />}
    </>
  );
}

function BirthYearDialog({ personId, name, current, onClose }: { personId: string; name: string; current?: number; onClose: () => void }) {
  const years = useMemo(() => {
    const list: number[] = [];
    for (let year = maxBirthYear(); year >= MIN_BIRTH_YEAR; year -= 1) list.push(year);
    return list;
  }, []);
  const [year, setYear] = useState(current ? String(current) : '');
  const [submitter, setSubmitter] = useState('');
  const [consent, setConsent] = useState(false);
  const [state, setState] = useState<'idle' | 'sending' | 'done'>('idle');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const canSend = Boolean(year) && submitter.trim().length >= 2 && consent && state === 'idle';

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!canSend) return;
    setError(null);
    setState('sending');
    try {
      await submitBirthYear(personId, Number(year), submitter.trim());
      setState('done');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'A beküldés nem sikerült.');
      setState('idle');
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-slate-950/60 p-0 sm:p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="birth-year-title"
        className="w-full sm:max-w-sm rounded-t-2xl sm:rounded-2xl bg-white p-5 shadow-xl"
        onClick={event => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="birth-year-title" className="font-display font-bold text-lg text-gray-900">Születési év</h2>
            <p className="text-sm text-gray-500">{name}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Bezárás" className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700">
            <X className="h-5 w-5" />
          </button>
        </div>

        {state === 'done' ? (
          <div className="mt-5 space-y-4">
            <div className="flex gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
              <CheckCircle2 className="h-5 w-5 shrink-0" />
              <p>Köszönjük! Az admin jóváhagyása után jelenik meg az adatlapon.</p>
            </div>
            <button type="button" onClick={onClose} className="w-full rounded-xl bg-gray-900 px-4 py-2.5 text-sm font-bold text-white">Bezárás</button>
          </div>
        ) : (
          <form className="mt-5 space-y-4" onSubmit={handleSubmit}>
            <label className="block space-y-1">
              <span className="text-xs font-bold text-gray-600">Születési év (csak az év látszik)</span>
              <select value={year} onChange={event => setYear(event.target.value)} className="w-full rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm">
                <option value="">– Válassz –</option>
                {years.map(value => <option key={value} value={value}>{value}</option>)}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-bold text-gray-600">A neved</span>
              <input
                value={submitter}
                onChange={event => setSubmitter(event.target.value)}
                maxLength={80}
                autoComplete="name"
                placeholder="Ki küldi?"
                className="w-full rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm"
              />
            </label>
            <label className="flex items-start gap-2 text-xs text-gray-600">
              <input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)} className="mt-0.5" />
              <span>A saját adatlapomat töltöm ki, vagy {name} hozzájárult, hogy a születési éve megjelenjen a liga oldalán.</span>
            </label>
            {error && <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">{error}</p>}
            <button type="submit" disabled={!canSend} className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand-red px-4 py-2.5 text-sm font-bold text-white disabled:opacity-40">
              {state === 'sending' && <Loader2 className="h-4 w-4 animate-spin" />}
              Beküldés jóváhagyásra
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
