import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, ImagePlus, Loader2, Save, Trash2, Upload, X } from 'lucide-react';
import type { PublicLeagueData } from '../lib/public-leagues';
import { deleteGalleryPhoto, updateGalleryPhoto, uploadGalleryPhoto, type GalleryPhoto } from '../lib/gallery';

interface AdminGalleryProps {
  publicData: PublicLeagueData;
  getAccessToken: () => Promise<string>;
  onDataChanged: () => void;
}

const errorText = (error: unknown) => (error instanceof Error ? error.message : 'Ismeretlen hiba történt.');

export default function AdminGallery({ publicData, getAccessToken, onDataChanged }: AdminGalleryProps) {
  const photos = publicData.gallery ?? [];
  const currentSeason = publicData.seasons.find(season => season.isCurrent)?.name ?? '';
  const seasonOptions = useMemo(() => {
    const names = [...publicData.seasons].map(season => season.name).reverse();
    for (const photo of photos) if (photo.seasonLabel && !names.includes(photo.seasonLabel)) names.push(photo.seasonLabel);
    return names;
  }, [publicData.seasons, photos]);

  const fileInput = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [previews, setPreviews] = useState<string[]>([]);
  const [seasonLabel, setSeasonLabel] = useState(currentSeason);
  const [caption, setCaption] = useState('');
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [drafts, setDrafts] = useState<Record<string, { caption: string; seasonLabel: string }>>({});

  useEffect(() => { if (!seasonLabel && currentSeason) setSeasonLabel(currentSeason); }, [currentSeason, seasonLabel]);

  useEffect(() => {
    const urls = files.map(file => URL.createObjectURL(file));
    setPreviews(urls);
    return () => urls.forEach(url => URL.revokeObjectURL(url));
  }, [files]);

  const handleUpload = async () => {
    if (files.length === 0) return;
    setMessage(null);
    setProgress({ done: 0, total: files.length });
    const failed: string[] = [];
    try {
      const token = await getAccessToken();
      for (let index = 0; index < files.length; index += 1) {
        try {
          await uploadGalleryPhoto(token, files[index], seasonLabel, caption);
        } catch (error) {
          failed.push(`${files[index].name}: ${errorText(error)}`);
        }
        setProgress({ done: index + 1, total: files.length });
      }
    } catch (error) {
      failed.push(errorText(error));
    }
    const uploaded = files.length - failed.length;
    setProgress(null);
    setFiles([]);
    setCaption('');
    setMessage(failed.length === 0
      ? { tone: 'ok', text: `${uploaded} kép feltöltve a galériába.` }
      : { tone: 'error', text: `${uploaded} kép feltöltve, ${failed.length} nem sikerült. ${failed.join(' · ')}` });
    if (uploaded > 0) onDataChanged();
  };

  const run = async (id: string, action: (token: string) => Promise<void>, success: string) => {
    setBusyId(id);
    setMessage(null);
    try {
      await action(await getAccessToken());
      setMessage({ tone: 'ok', text: success });
      setDrafts(current => { const next = { ...current }; delete next[id]; return next; });
      onDataChanged();
    } catch (error) {
      setMessage({ tone: 'error', text: errorText(error) });
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = (photo: GalleryPhoto) => {
    if (!window.confirm('Törlöd ezt a képet a galériából? A kép véglegesen törlődik.')) return;
    void run(photo.id, token => deleteGalleryPhoto(token, photo), 'A kép törölve.');
  };

  const uploading = progress !== null;

  return (
    <div className="space-y-6 animate-fadeIn" id="admin-gallery">
      <div className="bg-white p-5 rounded-xl border">
        <h3 className="font-display font-bold text-lg text-gray-900">Galéria</h3>
        <p className="text-xs text-gray-500 mt-1">
          A képek a liga történeti oldalán, a galériában jelennek meg (a legújabbak elöl). Feltöltés előtt a böngésző
          kicsinyíti őket, és eltávolítja a helyadatokat.
        </p>
      </div>

      {publicData.gallery === null && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 flex gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>A galéria-feltöltés még nincs bekapcsolva: futtasd le a supabase/migrations/20261127_000023_gallery.sql fájlt a Supabase SQL Editorban.</span>
        </div>
      )}
      {message && (
        <div className={`rounded-xl border px-4 py-3 text-sm flex gap-2 ${message.tone === 'ok' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-rose-200 bg-rose-50 text-rose-800'}`}>
          {message.tone === 'ok' ? <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" /> : <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />}
          <span>{message.text}</span>
        </div>
      )}

      <section className="bg-white rounded-xl border p-5 space-y-4">
        <h4 className="text-sm font-bold text-gray-900">Új képek feltöltése</h4>
        <div className="flex flex-wrap gap-2">
          {previews.map((url, index) => (
            <div key={url} className="relative">
              <img src={url} alt={files[index]?.name ?? ''} className="h-20 w-20 rounded-lg border object-cover" />
              {!uploading && (
                <button
                  type="button"
                  onClick={() => setFiles(current => current.filter((_, i) => i !== index))}
                  aria-label="Kivétel"
                  className="absolute -right-1.5 -top-1.5 rounded-full bg-white p-0.5 text-gray-600 shadow ring-1 ring-gray-200 hover:text-rose-700"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          ))}
          <button
            type="button"
            onClick={() => fileInput.current?.click()}
            disabled={uploading}
            className="flex h-20 w-20 flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed border-gray-200 text-xs font-semibold text-gray-400 hover:border-brand-red hover:text-brand-red disabled:opacity-40"
          >
            <ImagePlus className="h-6 w-6" /> Képek
          </button>
          <input
            ref={fileInput}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={event => {
              const picked = Array.from(event.target.files ?? []);
              setFiles(current => [...current, ...picked].slice(0, 30));
              event.target.value = '';
            }}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block space-y-1">
            <span className="text-xs font-bold text-gray-600">Melyik ligához (szezonhoz)?</span>
            <input
              list="gallery-season-options"
              value={seasonLabel}
              onChange={event => setSeasonLabel(event.target.value)}
              placeholder="pl. 16. liga"
              className="w-full rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm"
            />
            <datalist id="gallery-season-options">
              {seasonOptions.map(name => <option key={name} value={name} />)}
            </datalist>
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-bold text-gray-600">Felirat (nem kötelező, minden képre)</span>
            <input
              value={caption}
              onChange={event => setCaption(event.target.value)}
              maxLength={200}
              placeholder="pl. A ligazáró díjátadó"
              className="w-full rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm"
            />
          </label>
        </div>

        <button
          type="button"
          onClick={() => void handleUpload()}
          disabled={files.length === 0 || uploading || publicData.gallery === null}
          className="inline-flex items-center gap-2 rounded-xl bg-brand-red px-4 py-2.5 text-sm font-bold text-white disabled:opacity-40"
          id="admin-gallery-upload"
        >
          {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
          {uploading ? `Feltöltés… ${progress.done}/${progress.total}` : files.length > 0 ? `Feltöltés (${files.length} kép)` : 'Feltöltés'}
        </button>
      </section>

      <section className="bg-white rounded-xl border p-5 space-y-4">
        <h4 className="text-sm font-bold text-gray-900">Feltöltött képek ({photos.length})</h4>
        {photos.length === 0 && <p className="text-sm text-gray-500">Még nincs feltöltött kép. A galériában addig a korábbi képek látszanak.</p>}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {photos.map(photo => {
            const draft = drafts[photo.id] ?? { caption: photo.caption, seasonLabel: photo.seasonLabel };
            const dirty = draft.caption !== photo.caption || draft.seasonLabel !== photo.seasonLabel;
            const busy = busyId === photo.id;
            return (
              <div key={photo.id} className="rounded-lg border border-gray-150 overflow-hidden">
                <img src={photo.url} alt={photo.caption || photo.seasonLabel} className="aspect-[4/3] w-full object-cover bg-gray-100" loading="lazy" />
                <div className="space-y-2 p-3">
                  <input
                    list="gallery-season-options"
                    value={draft.seasonLabel}
                    onChange={event => setDrafts(current => ({ ...current, [photo.id]: { ...draft, seasonLabel: event.target.value } }))}
                    aria-label="Liga"
                    className="w-full rounded-md border border-gray-200 bg-gray-50 px-2 py-1 text-xs font-semibold"
                  />
                  <input
                    value={draft.caption}
                    onChange={event => setDrafts(current => ({ ...current, [photo.id]: { ...draft, caption: event.target.value } }))}
                    placeholder="Felirat"
                    maxLength={200}
                    aria-label="Felirat"
                    className="w-full rounded-md border border-gray-200 bg-gray-50 px-2 py-1 text-xs"
                  />
                  <div className="flex justify-between gap-2">
                    <button
                      type="button"
                      disabled={!dirty || busyId !== null}
                      onClick={() => void run(photo.id, token => updateGalleryPhoto(token, photo.id, draft), 'Mentve.')}
                      className="inline-flex items-center gap-1 rounded-md bg-brand-red px-2.5 py-1 text-xs font-bold text-white disabled:opacity-30"
                    >
                      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />} Mentés
                    </button>
                    <button
                      type="button"
                      disabled={busyId !== null}
                      onClick={() => handleDelete(photo)}
                      className="inline-flex items-center gap-1 rounded-md border border-gray-200 px-2.5 py-1 text-xs font-bold text-gray-600 hover:border-rose-400 hover:text-rose-700 disabled:opacity-40"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Törlés
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
