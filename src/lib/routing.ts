import { getLeagueBySlug, getLeagueSlug } from './league-routes';

export type AppView = 'home' | 'leagues' | 'rules' | 'history' | 'admin' | 'players' | 'player' | 'pyramid';

export type LeagueTab = 'tabella' | 'eredmenyek' | 'sorsolas' | 'eredmeny_bekuldese' | 'jatekosok' | 'szabalyok';

export const LEAGUE_TAB_IDS: LeagueTab[] = [
  'tabella',
  'eredmenyek',
  'sorsolas',
  'eredmeny_bekuldese',
  'jatekosok',
  'szabalyok',
];

export function tabParamToState(tab: string | null): LeagueTab {
  if (tab === 'eredmeny-bekuldese') return 'eredmeny_bekuldese';
  if (tab === 'eredmenyek') return 'eredmenyek';
  if (tab === 'sorsolas') return 'sorsolas';
  if (tab === 'jatekosok') return 'jatekosok';
  if (tab === 'szabalyok') return 'szabalyok';
  return 'tabella';
}

export function tabStateToParam(tab: LeagueTab): string {
  if (tab === 'eredmeny_bekuldese') return 'eredmeny-bekuldese';
  return tab;
}

export function getLeaguePath(leagueId: string, tab: LeagueTab = 'tabella'): string {
  return `/bajnoksag/${getLeagueSlug(leagueId)}?tab=${tabStateToParam(tab)}`;
}

export const PYRAMID_PATH = '/piramis';

export function getPlayerPath(personId: string): string {
  return `/jatekos/${encodeURIComponent(personId)}`;
}

/** Belső navigáció teljes oldalbetöltés nélkül (az App a popstate-re frissül). */
export function navigateToPath(path: string) {
  if (typeof window === 'undefined') return;
  try {
    window.history.pushState({}, '', path);
  } catch {
    window.location.assign(path);
    return;
  }
  window.dispatchEvent(new PopStateEvent('popstate'));
  window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
}

export function resolveViewFromPath(path: string, search: string): {
  view: AppView;
  selectedLeagueId: string | null;
  selectedSubTab: LeagueTab;
  selectedPersonId?: string | null;
} {
  const tab = tabParamToState(new URLSearchParams(search).get('tab'));

  if (path === PYRAMID_PATH || path === '/piramis/') {
    return { view: 'pyramid', selectedLeagueId: null, selectedSubTab: 'tabella' };
  }

  if (path === '/jatekosok' || path === '/jatekos') {
    return { view: 'players', selectedLeagueId: null, selectedSubTab: 'tabella' };
  }

  if (path.startsWith('/jatekos/')) {
    const slug = path.split('/').filter(Boolean)[1] ?? '';
    let personId = slug;
    try { personId = decodeURIComponent(slug); } catch { /* Invalid URL encoding. */ }
    return { view: 'player', selectedLeagueId: null, selectedSubTab: 'tabella', selectedPersonId: personId };
  }

  if (path === '/admin' || path === '/admin/login') {
    return { view: 'admin', selectedLeagueId: null, selectedSubTab: 'tabella' };
  }

  if (path === '/rules' || path === '/szabalyzat') {
    return { view: 'rules', selectedLeagueId: null, selectedSubTab: 'tabella' };
  }

  if (path === '/ligatortenet' || path === '/liga-tortenet' || path === '/dijazottak') {
    return { view: 'history', selectedLeagueId: null, selectedSubTab: 'tabella' };
  }

  if (path === '/bajnoksag' || path === '/leagues' || path === '/bajnoksagok') {
    return { view: 'leagues', selectedLeagueId: null, selectedSubTab: tab };
  }

  if (path.startsWith('/bajnoksag/')) {
    const slug = path.split('/').filter(Boolean)[1];
    const leagueMeta = slug ? getLeagueBySlug(slug) : undefined;
    let decodedId = slug ?? null;
    try { decodedId = slug ? decodeURIComponent(slug) : null; } catch { /* Invalid URL encoding. */ }
    return {
      view: 'leagues',
      selectedLeagueId: leagueMeta?.id ?? decodedId,
      selectedSubTab: tab,
    };
  }

  return { view: 'home', selectedLeagueId: null, selectedSubTab: 'tabella' };
}
