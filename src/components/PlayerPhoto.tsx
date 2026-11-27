import React, { useEffect, useRef, useState } from 'react';
import { Camera, CheckCircle2, ImagePlus, Loader2, X } from 'lucide-react';
import { preparePlayerPhoto, submitPlayerPhoto } from '../lib/player-photos';

interface PlayerPhotoProps {
  personId: string;
  name: string;
  photoUrl?: string;
  canUpload: boolean;
}

/** Az adatlap képe; ha nincs, kamera ikonos helykitöltő, amivel képet lehet beküldeni. */
export default function PlayerPhoto({ personId, name, photoUrl, canUpload }: PlayerPhotoProps) {
  const [open, setOpen] = useState(false);
  const [broken, setBroken] = useState(false);
  const showPhoto = Boolean(photoUrl) && !broken;

  return (
    <div className="relative shrink-0 w-32 sm:w-40 aspect-[4/5]" id="player-photo">
      {showPhoto ? (
        <img
          src={photoUrl}
          alt={name}
          onError={() => setBroken(true)}
          className="h-full w-full rounded-xl border border-gray-150 object-cover bg-gray-100"
        />
      ) : canUpload ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="group flex h-full w-full flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-gray-200 bg-gray-50 text-gray-300 transition-colors hover:border-brand-red/50 hover:bg-brand-red/5 hover:text-brand-red"
        >
          <Camera className="h-10 w-10" />
          <span className="text-xs font-semibold text-gray-400 group-hover:text-brand-red">Kép feltöltése</span>
        </button>
      ) : (
        <div className="flex h-full w-full items-center justify-center rounded-xl border-2 border-dashed border-gray-200 bg-gray-50 text-gray-300" aria-hidden="true">
          <Camera className="h-10 w-10" />
        </div>
      )}

      {showPhoto && canUpload && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          title="Új kép beküldése"
          aria-label="Új kép beküldése"
          className="absolute bottom-2 right-2 rounded-full bg-white/90 p-2 text-gray-600 shadow-sm ring-1 ring-gray-200 transition-colors hover:text-brand-red"
        >
          <Camera className="h-4 w-4" />
        </button>
      )}

      {open && <PhotoUploadDialog personId={personId} name={name} hasPhoto={showPhoto} onClose={() => setOpen(false)} />}
    </div>
  );
}

function PhotoUploadDialog({ personId, name, hasPhoto, onClose }: { personId: string; name: string; hasPhoto: boolean; onClose: () => void }) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [submitter, setSubmitter] = useState('');
  const [consent, setConsent] = useState(false);
  const [state, setState] = useState<'idle' | 'preparing' | 'sending' | 'done'>('idle');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl); }, [previewUrl]);

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setState('preparing');
    try {
      const prepared = await preparePlayerPhoto(file);
      setPhoto(prepared);
      setPreviewUrl(URL.createObjectURL(prepared));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'A kép feldolgozása nem sikerült.');
    } finally {
      setState('idle');
    }
  };

  const canSend = Boolean(photo) && submitter.trim().length >= 2 && consent && state === 'idle';

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!photo || !canSend) return;
    setError(null);
    setState('sending');
    try {
      await submitPlayerPhoto(personId, submitter.trim(), photo);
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
        aria-labelledby="photo-dialog-title"
        className="w-full sm:max-w-md max-h-[92vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-white p-5 shadow-xl"
        onClick={event => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="photo-dialog-title" className="font-display font-bold text-lg text-gray-900">
              {hasPhoto ? 'Új kép beküldése' : 'Kép feltöltése'}
            </h2>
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
              <p>Köszönjük! A kép az admin jóváhagyása után jelenik meg az adatlapon.</p>
            </div>
            <button type="button" onClick={onClose} className="w-full rounded-xl bg-gray-900 px-4 py-2.5 text-sm font-bold text-white">
              Bezárás
            </button>
          </div>
        ) : (
          <form className="mt-5 space-y-4" onSubmit={handleSubmit}>
            <div className="flex gap-4">
              <button
                type="button"
                onClick={() => fileInput.current?.click()}
                className="relative flex w-28 shrink-0 aspect-[4/5] items-center justify-center overflow-hidden rounded-xl border-2 border-dashed border-gray-200 bg-gray-50 text-gray-300 hover:border-brand-red/50 hover:text-brand-red"
                aria-label={previewUrl ? 'Másik kép választása' : 'Kép kiválasztása'}
              >
                {previewUrl ? (
                  <img src={previewUrl} alt="A beküldendő kép előnézete" className="h-full w-full object-cover" />
                ) : state === 'preparing' ? (
                  <Loader2 className="h-7 w-7 animate-spin" />
                ) : (
                  <ImagePlus className="h-8 w-8" />
                )}
              </button>
              <div className="space-y-2 text-xs text-gray-500">
                <button
                  type="button"
                  onClick={() => fileInput.current?.click()}
                  className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm font-semibold text-gray-700 hover:border-brand-red hover:text-brand-red"
                >
                  {previewUrl ? 'Másik kép' : 'Kép kiválasztása'}
                </button>
                <p>Álló, arcot jól mutató képet válassz. A kép közepét vágjuk ki 4:5 arányban, és kicsinyítjük.</p>
              </div>
              <input
                ref={fileInput}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={event => { void handleFile(event.target.files?.[0]); event.target.value = ''; }}
              />
            </div>

            <label className="block space-y-1">
              <span className="text-xs font-bold text-gray-600">A neved</span>
              <input
                value={submitter}
                onChange={event => setSubmitter(event.target.value)}
                maxLength={80}
                autoComplete="name"
                className="w-full rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm outline-none focus:border-brand-red"
                placeholder="Ki küldi a képet?"
              />
            </label>

            <label className="flex items-start gap-2 text-xs text-gray-600">
              <input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)} className="mt-0.5" />
              <span>A képen {name} látható, és hozzájárult, hogy a kép megjelenjen a liga oldalán.</span>
            </label>

            {error && <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">{error}</p>}

            <button
              type="submit"
              disabled={!canSend}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand-red px-4 py-2.5 text-sm font-bold text-white disabled:opacity-40"
            >
              {state === 'sending' && <Loader2 className="h-4 w-4 animate-spin" />}
              Beküldés jóváhagyásra
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
