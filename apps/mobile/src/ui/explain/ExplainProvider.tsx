import type { Href } from 'expo-router';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react';

import { useAppData } from '@/data/context';
import type { DetailPart } from '@/data/detailSheet';
import { missingProfileFields } from '@/data/energyDerived';
import { useWeightKg } from '@/data/useWeight';
import { explainMissing, type MissingExplanation } from '@/data/explainMissing';
import type { TermId } from '@/data/terms';
import type { ParityLevel } from '@/data/types';
import { isIos } from '@/lib/platform';

import { AboutSheet } from './AboutSheet';
import type { MethodExport } from './MadeSections';
import { WhySheet } from './WhySheet';

export interface ExplainShown {
  value: string | null;
  unit: string | null;
  reason: string | null;
}

export interface ExplainFact {
  label: string;
  value: string;
  caption: string;
}

export interface ExplainFacts {
  heading: string | null;
  layout: 'stacked' | 'inline';
  rows: readonly ExplainFact[];
}

export interface ExplainTarget {
  term: TermId;
  index: number;
  shown: ExplainShown | null;
  facts?: ExplainFacts;
  part?: DetailPart;
  href?: Href | null;
  level?: ParityLevel;
  label?: string;
  glossary?: boolean;
  current?: number;
  windowDays?: number;
  exportFile?: MethodExport;
  notes?: readonly string[];
  madeLines?: readonly string[];
}

export interface DetailOpenOptions {
  day?: string;
}

export type DetailFocus = 'top' | 'whatItIs';

export interface ExplainApi {
  about(target: ExplainTarget): void;
  detail(target: ExplainTarget, options?: DetailOpenOptions): void;
  why(target: ExplainTarget): void;
  close(): void;
  nowS(): number;
}

interface Open {
  mode: 'detail' | 'why';
  focus: DetailFocus;
  target: ExplainTarget;
}

/** iOS does not show a sheet while another one is still closing. */
const IOS_SHEET_CLOSE_MS = 450;

const ExplainContext = createContext<ExplainApi | null>(null);

const wallClockS = (): number => Math.floor(Date.now() / 1000);

export function useExplain(): ExplainApi {
  const value = useContext(ExplainContext);
  if (value === null) throw new Error('useExplain must be used inside an ExplainProvider');
  return value;
}

function useMissingFor(target: ExplainTarget | null, nowS: number): MissingExplanation | null {
  const { days, device, userData, profile, setAside } = useAppData();
  const weightKg = useWeightKg();
  return useMemo(() => {
    if (target === null || target.shown === null || target.shown.value !== null) return null;
    return explainMissing({
      term: target.term,
      reason: target.shown.reason,
      days,
      index: target.index,
      nowS,
      lastSyncAt: device.lastSyncAt,
      profileGaps: missingProfileFields(userData, weightKg, profile),
      setAside,
    });
  }, [target, days, device.lastSyncAt, userData, weightKg, profile, nowS, setAside]);
}

/** The number sheet for a target even when its value is missing, for the "How it was made" entries. */
export function madeTarget(target: ExplainTarget): ExplainTarget {
  return target.shown !== null && target.shown.value === null ? { ...target, shown: null } : target;
}

export function useMissing(target: ExplainTarget): MissingExplanation | null {
  return useMissingFor(target, useExplain().nowS());
}

interface Props {
  children: ReactNode;
  now?: () => number;
}

export function ExplainProvider({ children, now }: Props): ReactElement {
  const { days } = useAppData();
  const [open, setOpen] = useState<Open | null>(null);
  const nowS = now === undefined ? wallClockS() : now();
  const about = useCallback((target: ExplainTarget) => setOpen({ mode: 'detail', focus: 'whatItIs', target }), []);
  const why = useCallback((target: ExplainTarget) => setOpen({ mode: 'why', focus: 'top', target }), []);
  const detail = useCallback(
    (target: ExplainTarget, options?: DetailOpenOptions) => {
      const at = options?.day === undefined ? -1 : days.findIndex((d) => d.day === options.day);
      const resolved = at < 0 || at === target.index ? target : { ...target, index: at, shown: null, href: undefined, current: undefined, label: undefined };
      const missing = resolved.shown !== null && resolved.shown.value === null;
      setOpen({ mode: missing ? 'why' : 'detail', focus: 'top', target: resolved });
    },
    [days],
  );
  const close = useCallback(() => setOpen(null), []);
  const swap = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (swap.current !== null) clearTimeout(swap.current);
    },
    [],
  );
  const aboutFromWhy = useCallback(
    (target: ExplainTarget) => {
      if (!isIos()) {
        about(target);
        return;
      }
      setOpen(null);
      if (swap.current !== null) clearTimeout(swap.current);
      swap.current = setTimeout(() => about(target), IOS_SHEET_CLOSE_MS);
    },
    [about],
  );
  const api = useMemo<ExplainApi>(() => ({ about, detail, why, close, nowS: () => nowS }), [about, detail, why, close, nowS]);
  const missing = useMissingFor(open?.target ?? null, nowS);
  return (
    <ExplainContext.Provider value={api}>
      {children}
      {open?.mode === 'detail' ? <AboutSheet target={open.target} missing={missing} focus={open.focus} onClose={close} /> : null}
      {open?.mode === 'why' && missing !== null ? <WhySheet target={open.target} missing={missing} onClose={close} onAbout={aboutFromWhy} /> : null}
    </ExplainContext.Provider>
  );
}
