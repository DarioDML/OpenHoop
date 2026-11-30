import { router, useSegments, type Href } from 'expo-router';
import { useEffect } from 'react';

const TAB_PATHS: ReadonlySet<string> = new Set(['/', '/sleep', '/training', '/health']);

export interface TabLink {
  day: string | null;
  range: string | null;
}

type TabLinkListener = (link: TabLink) => void;

let pageOnTop = false;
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
  const root: string | undefined = useSegments()[0];
  useEffect(() => {
    pageOnTop = root !== undefined && root !== '(tabs)';
  }, [root]);
  return null;
}

/** Opens any link; one to a tab page goes back to the tabs already open instead of stacking a second set on top. */
export function openTab(href: Href): void {
  if (!isTabHref(href)) {
    router.push(href);
    return;
  }
  const link: TabLink = { day: paramOf(href, 'day'), range: paramOf(href, 'range') };
  listeners.forEach((listener) => listener(link));
  if (pageOnTop) router.dismissTo(href);
  else router.push(href);
}
