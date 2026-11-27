import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeftRight, CheckCircle2, Clock, Info, Loader2, Maximize2, RotateCw, Send, Triangle, X } from 'lucide-react';
import type { PublicLeagueData } from '../lib/public-leagues';
import {
  PYRAMID_CONTACT_EMAIL, PYRAMID_START_DATE, isValidPyramidScore, pyramidCell, pyramidRows, pyramidTargets,
  submitPyramidMatch, type PyramidEntry, type PyramidMatch,
} from '../lib/pyramid';
import { getPlayerPath, navigateToPath } from '../lib/routing';
import PlayerLink from './PlayerLink';

interface PyramidPageProps {
  publicData: PublicLeagueData;
  dataStatus: 'loading' | 'ready' | 'error';
  onSubmitted: () => void;
}

/** A sorok színei az eredeti Excel-táblát követik. */
const ROW_STYLES = [
  'bg-yellow-300 border-yellow-400',
  'bg-orange-300 border-orange-400',
  'bg-sky-200 border-sky-300',
  'bg-rose-200 border-rose-300',
  'bg-lime-200 border-lime-300',
  'bg-violet-200 border-violet-300',
  'bg-cyan-100 border-cyan-200',
  'bg-gray-200 border-gray-300',
];

export function pyramidRowStyle(row: number) {
  return ROW_STYLES[(row - 1) % ROW_STYLES.length];
}

/** „Tóth Zoltán” → „Tóth Z.”; „dr. Tóth Ádám” → „Tóth Á.” (szűk cellákhoz). */
export function shortPyramidName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(part => !/^dr\.?$/i.test(part));
  if (parts.length < 2) return parts[0] ?? name;
  return `${parts[0]} ${parts[1].charAt(0)}.`;
}

function surname(name: string): string {
  return name.trim().split(/\s+/).filter(part => !/^dr\.?$/i.test(part))[0] ?? name;
}

const formatDate = (value?: string) =>
  value ? new Date(value.length === 10 ? `${value}T12:00:00` : value).toLocaleDateString('hu-HU', { year: 'numeric', month: 'long', day: 'numeric' }) : '–';

export default function PyramidPage({ publicData, dataStatus, onSubmitted }: PyramidPageProps) {
  const pyramid = publicData.pyramid;
  const entries = pyramid?.entries ?? [];
  const byPosition = useMemo(() => new Map(entries.map(entry => [entry.position, entry])), [entries]);
  const byPerson = useMemo(() => new Map(entries.map(entry => [entry.personId, entry])), [entries]);
  const rows = useMemo(() => pyramidRows(entries), [entries]);
  const [selected, setSelected] = useState<number | null>(null);
  const [submitOpen, setSubmitOpen] = useState(false);
  const [submitChallenger, setSubmitChallenger] = useState<string | null>(null);
  const [fullscreen, setFullscreen] = useState(false);

  // A főoldali „Eredmény beküldése → Piramis” ide visz, nyitott űrlappal.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).has('bekuldes')) {
      setSubmitOpen(true);
      window.history.replaceState({}, '', '/piramis');
    }
  }, []);

  const targets = useMemo(() => new Set(selected ? pyramidTargets(selected) : []), [selected]);
  const selectedEntry = selected ? byPosition.get(selected) : undefined;

  const lastChange = useMemo(() => {
    const stamps = [
      ...entries.map(entry => entry.updatedAt ?? ''),
      ...(pyramid?.matches ?? []).filter(match => match.status === 'approved').map(match => match.reviewedAt ?? ''),
    ].filter(Boolean).sort();
    return stamps.at(-1);
  }, [entries, pyramid]);

  const openSubmit = (challengerId: string | null) => {
    setSubmitChallenger(challengerId);
    setSubmitOpen(true);
  };

  if (!pyramid) {
    return (
      <div className="rounded-2xl border border-gray-150 bg-white px-6 py-10 text-sm text-gray-600">
        {dataStatus === 'loading' ? 'Piramis betöltése...' : 'A Piramis ranglista hamarosan elérhető.'}
      </div>
    );
  }

  return (
    <div className="space-y-8 animate-fadeIn" id="pyramid-page">
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-brand-maroon via-brand-red to-brand-maroon px-6 py-10 sm:px-10 text-white shadow-xl">
        <div className="relative z-10 max-w-3xl space-y-4">
          <span className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/10 px-4 py-1.5 text-xs font-display font-black uppercase tracking-[0.18em]">
            <Triangle className="h-3.5 w-3.5 text-yellow-300" /> Kihívásos rendszer
          </span>
          <h1 className="font-display text-4xl sm:text-5xl font-black tracking-[-0.04em] leading-[0.95]">Piramis ranglista</h1>
          <p className="text-sm sm:text-base text-white/85">
            Indulás: {formatDate(PYRAMID_START_DATE)} · {entries.length} játékos
            {lastChange ? ` · utolsó változás: ${formatDate(lastChange)}` : ''}
          </p>
          <div className="flex flex-wrap gap-3 pt-1">
            <button
              type="button"
              onClick={() => openSubmit(selectedEntry?.personId ?? null)}
              className="inline-flex items-center gap-2 rounded-xl bg-white px-5 py-3 text-sm font-bold text-brand-maroon shadow-lg shadow-black/10 transition-all hover:-translate-y-0.5"
              id="pyramid-submit-open"
            >
              <Send className="h-4 w-4" /> Eredmény beküldése
            </button>
            <button
              type="button"
              onClick={() => document.getElementById('pyramid-rules')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
              className="inline-flex items-center gap-2 rounded-xl border border-white/25 px-5 py-3 text-sm font-semibold text-white/90 hover:bg-white/10"
            >
              <Info className="h-4 w-4" /> Szabályok
            </button>
          </div>
        </div>
      </section>

      <section className="rounded-3xl border border-gray-150 bg-white p-3 sm:p-6 shadow-xs space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-xl sm:text-2xl font-extrabold text-gray-900">Állás</h2>
          <button
            type="button"
            onClick={() => setFullscreen(true)}
            className="inline-flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-3.5 py-2 text-sm font-bold text-gray-700 hover:border-brand-red hover:text-brand-red"
            id="pyramid-fullscreen-open"
          >
            <Maximize2 className="h-4 w-4" /> Teljes képernyő
          </button>
        </div>
        <div className="sticky top-20 z-20 lg:static min-h-[3.5rem] rounded-2xl border border-gray-150 bg-gray-50/95 backdrop-blur-sm px-4 py-3 text-sm text-gray-600 shadow-sm lg:shadow-none" aria-live="polite">
          {selectedEntry ? (
            <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:justify-between">
              <p>
                <strong className="text-gray-900">{selectedEntry.position}. {selectedEntry.name}</strong>
                {targets.size > 0 ? (
                  <> kihívhatja: {[...targets].map(position => {
                    const target = byPosition.get(position);
                    return target ? `${position}. ${target.name}` : `${position}.`;
                  }).join(', ')}</>
                ) : ' áll a csúcson – őt lehet kihívni.'}
              </p>
              <span className="flex shrink-0 gap-2">
                <a
                  href={getPlayerPath(selectedEntry.personId)}
                  onClick={event => { event.preventDefault(); navigateToPath(getPlayerPath(selectedEntry.personId)); }}
                  className="rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-bold text-gray-700 hover:border-brand-red hover:text-brand-red"
                >
                  Adatlap
                </a>
                {targets.size > 0 && (
                  <button type="button" onClick={() => openSubmit(selectedEntry.personId)} className="rounded-lg bg-brand-red px-3 py-1.5 text-xs font-bold text-white hover:bg-brand-maroon">
                    Eredmény beküldése
                  </button>
                )}
              </span>
            </div>
          ) : (
            <p>Kattints egy játékosra: megmutatjuk, kit hívhat ki.</p>
          )}
        </div>

        <PyramidGrid
          rows={rows}
          selected={selected}
          targets={targets}
          onSelect={position => setSelected(current => (current === position ? null : position))}
        />
        <p className="text-center text-[11px] text-gray-400 lg:hidden">
          Telefonon a „Teljes képernyő” gombbal, elforgatva látszik a legjobban.
        </p>
      </section>

      <PyramidMatchList matches={pyramid.matches} byPerson={byPerson} persons={publicData.persons} />

      <section id="pyramid-rules" className="scroll-mt-24 rounded-3xl border border-gray-150 bg-white p-6 sm:p-8 shadow-xs space-y-3 text-sm leading-relaxed text-gray-700">
        <h2 className="font-display text-2xl font-extrabold text-gray-900">Szabályok</h2>
        <p>
          A Piramis kihívásos rendszerben működik. A kihívó a számozás szerint előtte álló játékost, vagy a felette lévő
          sorból azt hívhatja ki, akinek a négyzete érinti az övét. Például a 8. helyen álló kihívhatja a 7., a 4. vagy az
          5. helyen állót. Az oldalon egy játékosra kattintva látszik, kit hívhat ki.
        </p>
        <p>
          A kihívást a Viber-csoportban kell jelezni. Ha a kihívott játékos 2 héten belül nem áll ki a mérkőzésre, helyet
          cserélnek – ezt „játék nélkül” eredményként kell beküldeni. A mérkőzés után a győztes kerül a jobb pozícióba.
          A meccsek 3 nyert szettig tartanak.
        </p>
        <p>
          A részvétel ingyenes, bármikor lehet csatlakozni; az új jelentkezők a tabella aljáról indulnak. Jelentkezés:{' '}
          <a href={`mailto:${PYRAMID_CONTACT_EMAIL}`} className="font-semibold text-brand-red hover:underline">{PYRAMID_CONTACT_EMAIL}</a>
        </p>
      </section>

      {fullscreen && (
        <PyramidFullscreen
          rows={rows}
          selected={selected}
          targets={targets}
          byPosition={byPosition}
          subtitle={lastChange ? `Állás: ${formatDate(lastChange)}` : `${entries.length} játékos`}
          onSelect={position => setSelected(current => (current === position ? null : position))}
          onClose={() => setFullscreen(false)}
        />
      )}

      {submitOpen && (
        <PyramidSubmitDialog
          entries={entries}
          initialChallengerId={submitChallenger}
          onClose={() => setSubmitOpen(false)}
          onSubmitted={onSubmitted}
        />
      )}
    </div>
  );
}

/** A piramis alakban: 2R oszlop, minden hely 2 oszlop széles, soronként eltolva. */
function PyramidGrid({
  rows, selected, targets, onSelect, fill = false,
}: {
  rows: PyramidEntry[][];
  selected: number | null;
  targets: Set<number>;
  onSelect: (position: number) => void;
  fill?: boolean;
}) {
  return (
    <div
      className={`grid gap-0.5 sm:gap-1 lg:gap-1.5 ${fill ? 'h-full' : ''}`}
      style={{
        gridTemplateColumns: `repeat(${rows.length * 2}, minmax(0, 1fr))`,
        gridTemplateRows: fill ? `repeat(${rows.length}, minmax(0, 1fr))` : undefined,
      }}
      id={fill ? 'pyramid-fullscreen-grid' : 'pyramid-grid'}
    >
      {rows.map((row, rowIndex) => row.map((entry, index) => (
        <PyramidCell
          key={entry.personId}
          entry={entry}
          row={rowIndex + 1}
          large={fill}
          style={{ gridColumn: `${rows.length - rowIndex + index * 2} / span 2`, gridRow: rowIndex + 1 }}
          selected={selected === entry.position}
          isTarget={targets.has(entry.position)}
          dimmed={selected !== null && selected !== entry.position && !targets.has(entry.position)}
          onSelect={() => onSelect(entry.position)}
        />
      )))}
    </div>
  );
}

function PyramidCell({
  entry, row, style, selected, isTarget, dimmed, onSelect, large = false,
}: {
  entry: PyramidEntry;
  row: number;
  style?: React.CSSProperties;
  selected: boolean;
  isTarget: boolean;
  dimmed: boolean;
  onSelect: () => void;
  large?: boolean;
  key?: string;
}) {
  // A felirat a cella szélességéhez igazodik: vezetéknév → „Tóth Z.” → teljes név.
  return (
    <button
      type="button"
      onClick={onSelect}
      style={style}
      aria-pressed={selected}
      aria-label={`${entry.position}. ${entry.name}`}
      className={`@container flex min-w-0 flex-col items-center justify-center overflow-hidden rounded-md sm:rounded-lg border px-0.5 sm:px-1.5 py-1 sm:py-1.5 text-center transition-all ${
        large ? 'h-full' : 'min-h-[2.75rem] sm:min-h-[3.5rem]'
      } ${pyramidRowStyle(row)} ${
        selected ? 'ring-2 sm:ring-4 ring-brand-red ring-offset-1 z-10' : isTarget ? 'ring-2 ring-brand-red ring-offset-1' : ''
      } ${dimmed ? 'opacity-40' : 'hover:-translate-y-0.5 hover:shadow-md'}`}
    >
      <span
        className="font-display font-black leading-none text-gray-900 text-sm @min-[3.25rem]:text-base @min-[5.5rem]:text-lg"
        style={large ? { fontSize: 'clamp(0.9rem, min(24cqw, 4.6vh), 3rem)' } : undefined}
      >
        {entry.position}
      </span>
      <span
        className="mt-0.5 w-full font-semibold leading-tight text-gray-800 text-[9px] @min-[3.25rem]:text-[10px] @min-[5.5rem]:text-[11px]"
        style={large ? { fontSize: 'clamp(0.5rem, min(11cqw, 2.6vh), 1.4rem)' } : undefined}
      >
        <span className="block truncate @min-[3.25rem]:hidden">{surname(entry.name)}</span>
        <span className="hidden truncate @min-[3.25rem]:block @min-[5.5rem]:hidden">{shortPyramidName(entry.name)}</span>
        <span className="hidden @min-[5.5rem]:block"><span className="line-clamp-2">{entry.name}</span></span>
      </span>
    </button>
  );
}

/** Képernyőnyi piramis (telefonon elforgatva, vagy akár egy klubbeli kijelzőn). */
function PyramidFullscreen({
  rows, selected, targets, byPosition, subtitle, onSelect, onClose,
}: {
  rows: PyramidEntry[][];
  selected: number | null;
  targets: Set<number>;
  byPosition: Map<number, PyramidEntry>;
  subtitle: string;
  onSelect: (position: number) => void;
  onClose: () => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const element = containerRef.current;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    // Ahol lehet (Android, asztali gép), valódi teljes képernyő és fekvő tájolás.
    try {
      void element?.requestFullscreen?.()
        .then(() => {
          const orientation = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
          return orientation?.lock?.('landscape');
        })
        .catch(() => undefined);
    } catch {
      // Nem támogatott (pl. iPhone): marad a teljes oldalas nézet.
    }
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') closeRef.current(); };
    const onFullscreenChange = () => { if (!document.fullscreenElement) closeRef.current(); };
    window.addEventListener('keydown', onKey);
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    };
  }, []);

  const selectedEntry = selected ? byPosition.get(selected) : undefined;

  return (
    <div ref={containerRef} className="fixed inset-0 z-[120] flex flex-col bg-white" role="dialog" aria-modal="true" aria-label="Piramis teljes képernyőn" id="pyramid-fullscreen">
      <div className="flex items-center justify-between gap-3 border-b border-gray-150 px-3 py-2 sm:px-5">
        <div className="min-w-0">
          <p className="font-display text-base sm:text-lg font-extrabold text-gray-900 leading-tight">Öntöde Squash Piramis</p>
          <p className="truncate text-[11px] sm:text-xs text-gray-500">
            {selectedEntry
              ? `${selectedEntry.position}. ${selectedEntry.name}${targets.size > 0 ? ` kihívhatja: ${[...targets].map(p => `${p}. ${byPosition.get(p)?.name ?? ''}`).join(', ')}` : ' áll a csúcson'}`
              : subtitle}
          </p>
        </div>
        <button type="button" onClick={onClose} className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-1.5 text-sm font-bold text-gray-700 hover:bg-gray-50">
          <X className="h-4 w-4" /> Bezárás
        </button>
      </div>
      <p className="flex items-center justify-center gap-1.5 bg-amber-50 px-3 py-1.5 text-[11px] text-amber-800 sm:hidden landscape:hidden">
        <RotateCw className="h-3.5 w-3.5" /> Fordítsd el a telefont a nagyobb nézethez.
      </p>
      <div className="min-h-0 flex-1 p-1.5 sm:p-4">
        <PyramidGrid rows={rows} selected={selected} targets={targets} onSelect={onSelect} fill />
      </div>
    </div>
  );
}

function PyramidMatchList({
  matches, byPerson, persons,
}: {
  matches: PyramidMatch[];
  byPerson: Map<string, PyramidEntry>;
  persons: PublicLeagueData['persons'];
}) {
  const [showAll, setShowAll] = useState(false);
  const nameOf = (personId: string) => byPerson.get(personId)?.name ?? persons.find(p => p.id === personId)?.name ?? personId;
  const visible = showAll ? matches : matches.slice(0, 10);

  return (
    <section className="rounded-3xl border border-gray-150 bg-white p-6 sm:p-8 shadow-xs space-y-4">
      <h2 className="font-display text-2xl font-extrabold text-gray-900">Legutóbbi kihívások</h2>
      {matches.length === 0 && <p className="text-sm text-gray-500">Még nincs beküldött kihívásos meccs.</p>}
      <ul className="divide-y divide-gray-100">
        {visible.map(match => {
          const challengerWon = match.challengerSets > match.defenderSets;
          return (
            <li key={match.id} className="flex flex-col sm:flex-row sm:items-center gap-2 py-3 text-sm">
              <span className="w-28 shrink-0 text-xs font-mono text-gray-400">{formatDate(match.playedOn ?? match.createdAt)}</span>
              <span className="flex-1 text-gray-800">
                <PlayerLink personId={match.challengerPersonId} className={challengerWon ? 'font-bold' : ''}>
                  {nameOf(match.challengerPersonId)}
                </PlayerLink>
                <span className="text-gray-400"> ({match.challengerPosition}.)</span>
                <span className="text-gray-400"> – </span>
                <PlayerLink personId={match.defenderPersonId} className={!challengerWon ? 'font-bold' : ''}>
                  {nameOf(match.defenderPersonId)}
                </PlayerLink>
                <span className="text-gray-400"> ({match.defenderPosition}.)</span>
              </span>
              <span className="flex items-center gap-2">
                <span className="rounded-md bg-gray-100 px-2 py-0.5 font-mono font-bold text-gray-800">
                  {match.isWalkover ? 'játék nélkül' : `${match.challengerSets}:${match.defenderSets}`}
                </span>
                {match.status === 'pending' ? (
                  <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-0.5 text-xs font-bold text-amber-700">
                    <Clock className="h-3 w-3" /> jóváhagyásra vár
                  </span>
                ) : match.swapped ? (
                  <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-bold text-emerald-700">
                    <ArrowLeftRight className="h-3 w-3" /> helycsere
                  </span>
                ) : null}
              </span>
            </li>
          );
        })}
      </ul>
      {matches.length > 10 && (
        <button type="button" onClick={() => setShowAll(value => !value)} className="text-sm font-bold text-brand-red hover:underline">
          {showAll ? 'Kevesebb' : `Mind a ${matches.length} meccs`}
        </button>
      )}
    </section>
  );
}

const SCORE_OPTIONS: Array<[number, number]> = [[3, 0], [3, 1], [3, 2], [2, 3], [1, 3], [0, 3]];

function PyramidSubmitDialog({
  entries, initialChallengerId, onClose, onSubmitted,
}: {
  entries: PyramidEntry[];
  initialChallengerId: string | null;
  onClose: () => void;
  onSubmitted: () => void;
}) {
  const sorted = useMemo(() => [...entries].sort((a, b) => a.position - b.position), [entries]);
  const challengers = sorted.filter(entry => entry.position > 1);
  const [challengerId, setChallengerId] = useState(initialChallengerId && challengers.some(e => e.personId === initialChallengerId) ? initialChallengerId : '');
  const challenger = sorted.find(entry => entry.personId === challengerId);
  const targetPositions = challenger ? pyramidTargets(challenger.position) : [];
  const targets = sorted.filter(entry => targetPositions.includes(entry.position));
  const [defenderId, setDefenderId] = useState('');
  const [score, setScore] = useState<[number, number] | null>(null);
  const [walkover, setWalkover] = useState(false);
  const [playedOn, setPlayedOn] = useState(() => new Date().toISOString().slice(0, 10));
  const [submitter, setSubmitter] = useState('');
  const [comment, setComment] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'done'>('idle');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    if (!targets.some(entry => entry.personId === defenderId)) setDefenderId(targets.length === 1 ? targets[0].personId : '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [challengerId]);

  const defender = sorted.find(entry => entry.personId === defenderId);
  const scoreOk = walkover || (score !== null && isValidPyramidScore(score[0], score[1]));
  const canSend = Boolean(challenger && defender) && scoreOk && submitter.trim().length >= 2 && state === 'idle';

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!challenger || !defender || !canSend) return;
    setError(null);
    setState('sending');
    try {
      await submitPyramidMatch({
        challengerPersonId: challenger.personId,
        defenderPersonId: defender.personId,
        challengerSets: walkover ? 3 : score![0],
        defenderSets: walkover ? 0 : score![1],
        isWalkover: walkover,
        playedOn,
        submitterName: submitter.trim(),
        comment: comment.trim(),
      });
      setState('done');
      onSubmitted();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'A beküldés nem sikerült.');
      setState('idle');
    }
  };

  const challengerWins = walkover || (score !== null && score[0] > score[1]);

  return (
    <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-slate-950/60 p-0 sm:p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="pyramid-dialog-title"
        className="w-full sm:max-w-lg max-h-[92vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-white p-5 shadow-xl"
        onClick={event => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="pyramid-dialog-title" className="font-display font-bold text-lg text-gray-900">Piramis – eredmény beküldése</h2>
            <p className="text-sm text-gray-500">Az admin jóváhagyása után kerül be; ha a kihívó nyer, helyet cserélnek.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Bezárás" className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700">
            <X className="h-5 w-5" />
          </button>
        </div>

        {state === 'done' ? (
          <div className="mt-5 space-y-4">
            <div className="flex gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
              <CheckCircle2 className="h-5 w-5 shrink-0" />
              <p>Köszönjük! Az eredmény jóváhagyásra vár, utána frissül a piramis.</p>
            </div>
            <button type="button" onClick={onClose} className="w-full rounded-xl bg-gray-900 px-4 py-2.5 text-sm font-bold text-white">Bezárás</button>
          </div>
        ) : (
          <form className="mt-5 space-y-4" onSubmit={handleSubmit}>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-bold text-gray-600">Kihívó</span>
                <select value={challengerId} onChange={event => setChallengerId(event.target.value)} className="w-full rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm">
                  <option value="">– Válassz –</option>
                  {challengers.map(entry => <option key={entry.personId} value={entry.personId}>{entry.position}. {entry.name}</option>)}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-bold text-gray-600">Kihívott</span>
                <select value={defenderId} onChange={event => setDefenderId(event.target.value)} disabled={!challenger} className="w-full rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm disabled:opacity-50">
                  <option value="">{challenger ? '– Válassz –' : 'Előbb a kihívót'}</option>
                  {targets.map(entry => <option key={entry.personId} value={entry.personId}>{entry.position}. {entry.name}</option>)}
                </select>
              </label>
            </div>
            {challenger && (
              <p className="text-xs text-gray-500">
                A(z) {challenger.position}. hely ({pyramidCell(challenger.position).row}. sor) a(z) {targetPositions.join('., ')}. helyen állót hívhatja ki.
              </p>
            )}

            <fieldset className="space-y-2" disabled={walkover}>
              <legend className="text-xs font-bold text-gray-600">Eredmény (kihívó – kihívott)</legend>
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                {SCORE_OPTIONS.map(([a, b]) => {
                  const active = !walkover && score?.[0] === a && score?.[1] === b;
                  return (
                    <button
                      key={`${a}-${b}`}
                      type="button"
                      onClick={() => setScore([a, b])}
                      aria-pressed={active}
                      className={`rounded-lg border px-2 py-2 font-mono text-sm font-bold transition-colors disabled:opacity-40 ${
                        active ? 'border-brand-red bg-brand-red text-white' : 'border-gray-200 bg-white text-gray-700 hover:border-brand-red'
                      }`}
                    >
                      {a}:{b}
                    </button>
                  );
                })}
              </div>
            </fieldset>
            <label className="flex items-start gap-2 text-xs text-gray-600">
              <input type="checkbox" checked={walkover} onChange={event => setWalkover(event.target.checked)} className="mt-0.5" />
              <span>Játék nélkül: a kihívott 2 héten belül nem állt ki (a kihívó nyer).</span>
            </label>
            {challenger && defender && scoreOk && (
              <p className="rounded-lg bg-gray-50 px-3 py-2 text-xs text-gray-600">
                {challengerWins
                  ? <>Jóváhagyás után <strong>{challenger.name}</strong> a(z) {defender.position}., <strong>{defender.name}</strong> a(z) {challenger.position}. helyre kerül.</>
                  : <>A kihívott nyert, a helyek nem változnak.</>}
              </p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-bold text-gray-600">Dátum</span>
                <input type="date" value={playedOn} onChange={event => setPlayedOn(event.target.value)} className="w-full rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm" />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-bold text-gray-600">A neved</span>
                <input value={submitter} onChange={event => setSubmitter(event.target.value)} maxLength={80} autoComplete="name" placeholder="Ki küldi?" className="w-full rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm" />
              </label>
            </div>
            <label className="block space-y-1">
              <span className="text-xs font-bold text-gray-600">Megjegyzés (nem kötelező)</span>
              <input value={comment} onChange={event => setComment(event.target.value)} maxLength={500} className="w-full rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm" />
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
