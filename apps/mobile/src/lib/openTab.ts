import { router, useSegments, type Href } from 'expo-router';
import { useEffect } from 'react';

import { isIos } from './platform';

const TAB_PATHS: ReadonlySet<string> = new Set(['/', '/sleep', '/training', '/health']);

export interface TabLink {
  day: string | null;
  range: string | null;
}

type TabLinkListener = (link: TabLink) => void;

/** Routes that open as a sheet over the page below. */
export const SHEET_ROUTES = ['action-center', 'home/date-picker', 'settings/safety-lock'] as const;
const SHEETS: ReadonlySet<string> = new Set(SHEET_ROUTES);

let pageOnTop = false;
let sheetOnTop = false;
const listeners = new Set<TabLinkListener>();

export function isTabHref(href: Href): boolean {
  const path = typeof href === 'string' ? href : href.pathname;
  return TAB_PATHS.has(path.split('?')[0] ?? path);
}

function paramOf(href: Href, name: string): string | null {
  if (typeof href === 'string') return new URLSearchParams(href.split('?')[1] ?? '').get(name);
  const value: unknown = href.params === undefined ? undefined : Object.entries(href.params).find(([key]) => key === name)?.[1];
  return typeof value === 'string' ? value : null;
}

/** Told the day and range of every tab link opened. A tab keeps its params, so a second identical link changes nothing in the router. */
export function onTabLink(listener: TabLinkListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Tracks whether a page covers the tabs. Dismissing to a tab does nothing while a tab is showing, so from there a link has to switch tabs. */
export function PageTracker(): null {
  const segments: readonly string[] = useSegments();
  const root = segments[0];
  const path = segments.join('/');
  useEffect(() => {
    pageOnTop = root !== undefined && root !== '(tabs)';
    sheetOnTop = SHEETS.has(path);
  }, [root, path]);
  return null;
}

/** iOS shows a page that is pushed from a sheet underneath that sheet, so there the page takes the sheet's place. */
function openPage(href: Href): void {
  if (isIos() && sheetOnTop) router.replace(href);
  else router.push(href);
}

/** Opens any link; one to a tab page goes back to the tabs already open instead of stacking a second set on top. */
export function openTab(href: Href): void {
  if (!isTabHref(href)) {
    openPage(href);
    return;
  }
  const link: TabLink = { day: paramOf(href, 'day'), range: paramOf(href, 'range') };
  listeners.forEach((listener) => listener(link));
  if (pageOnTop) router.dismissTo(href);
  else router.push(href);
}
