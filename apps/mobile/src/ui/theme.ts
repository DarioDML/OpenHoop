import { useSyncExternalStore } from 'react';
import { useColorScheme, type TextStyle } from 'react-native';

import { getThemePreference, isDarkScheme, subscribeThemePreference } from '@/lib/themePreference';

export interface ColorTokens {
  background: string;
  backgroundTop: string;
  sheet: string;
  surface: string;
  surfaceAlt: string;
  surface3: string;
  ringTrack: string;
  border: string;
  borderStrong: string;
  text: string;
  textSoft: string;
  textMuted: string;
  textFaint: string;
  primary: string;
  primaryOn: string;
  accent: string;
  accentOn: string;
  accentSoft: string;
  link: string;
  positive: string;
  positiveSoft: string;
  negative: string;
  negativeSoft: string;
  warning: string;
  warningSoft: string;
  info: string;
  infoSoft: string;
  purple: string;
  purpleSoft: string;
  pink: string;
  pinkSoft: string;
  gold: string;
  goldSoft: string;
  levelC: string;
  grid: string;
  ecg: string;
  ecgPaper: string;
  paper: { surface: string; ink: string; inkMuted: string; rule: string; line: string };
  cyclePhase: { menstrual: string; follicular: string; ovulation: string; luteal: string };
  metric: {
    sleep: string;
    load: string;
    loadBright: string;
    readinessHigh: string;
    readinessMid: string;
    readinessLow: string;
    optimal: string;
    streak: string;
  };
  coach: { from: string; to: string; surface: string; on: string };
  tint: Record<Tint, string>;
  stage: { awake: string; light: string; deep: string; rem: string };
  zones: [string, string, string, string, string];
}

export type Tint = 'home' | 'sleep' | 'load' | 'health' | 'community' | 'coach' | 'neutral' | 'recovery' | 'recoveryHigh' | 'recoveryLow' | 'heart' | 'cycle';

export const darkColors: ColorTokens = {
  background: '#0E1016',
  backgroundTop: '#282B3D',
  sheet: '#12141C',
  surface: '#1D202C',
  surfaceAlt: '#282C3A',
  surface3: '#353A4B',
  ringTrack: '#313648',
  border: '#FFFFFF14',
  borderStrong: '#FFFFFF1F',
  text: '#FFFFFF',
  textSoft: '#DADCE6',
  textMuted: '#AEB3C5',
  textFaint: '#878DA3',
  primary: '#FFFFFF',
  primaryOn: '#0E1016',
  accent: '#A9C4FF',
  accentOn: '#0E1016',
  accentSoft: '#232F52',
  link: '#A9C4FF',
  positive: '#BDF3E3',
  positiveSoft: '#1D403B',
  negative: '#FF8FA0',
  negativeSoft: '#45222E',
  warning: '#FFB35C',
  warningSoft: '#42301C',
  info: '#6396FF',
  infoSoft: '#1C2A4C',
  purple: '#BFB0FF',
  purpleSoft: '#302A55',
  pink: '#F9C0DC',
  pinkSoft: '#46293D',
  gold: '#F3CF7A',
  goldSoft: '#403620',
  levelC: '#BFB0FF',
  grid: '#FFFFFF14',
  ecg: '#FF8296',
  ecgPaper: '#1C151B',
  paper: { surface: '#F5F3EE', ink: '#14181B', inkMuted: '#5A636A', rule: '#14181B1A', line: '#3557B7' },
  cyclePhase: { menstrual: '#FF8296', follicular: '#FFC9D3', ovulation: '#A97BF0', luteal: '#8064D8' },
  metric: {
    sleep: '#CFC4FF',
    load: '#5F97FF',
    loadBright: '#5F97FF',
    readinessHigh: '#2FC6B0',
    readinessMid: '#8390A6',
    readinessLow: '#FAD27C',
    optimal: '#BDF3E3',
    streak: '#FFB35C',
  },
  coach: { from: '#7B5CFF', to: '#3FA9FF', surface: '#22233A', on: '#FFFFFF' },
  tint: {
    home: '#1F2438',
    sleep: '#302A55',
    load: '#18284F',
    health: '#14393B',
    community: '#2C2A26',
    coach: '#232238',
    neutral: '#282B3D',
    recovery: '#3A3A40',
    recoveryHigh: '#1F3F3E',
    recoveryLow: '#41362F',
    heart: '#46293D',
    cycle: '#40263A',
  },
  stage: { awake: '#F4E7CF', light: '#9D8CF0', deep: '#6F6BE4', rem: '#6FD3DB' },
  zones: ['#5364D4', '#A57BE0', '#E88AC0', '#FBAF93', '#FFE493'],
};

export const lightColors: ColorTokens = {
  background: '#F3F2F8',
  backgroundTop: '#DEDDEA',
  sheet: '#F8F7FB',
  surface: '#FFFFFF',
  surfaceAlt: '#ECEBF3',
  surface3: '#D9D8E4',
  ringTrack: '#D9D8E4',
  border: '#11121A1A',
  borderStrong: '#11121A26',
  text: '#11121A',
  textSoft: '#2E3040',
  textMuted: '#555869',
  textFaint: '#73768A',
  primary: '#11121A',
  primaryOn: '#FFFFFF',
  accent: '#3A4FB5',
  accentOn: '#FFFFFF',
  accentSoft: '#E0E3F8',
  link: '#3A4FB5',
  positive: '#147558',
  positiveSoft: '#D9F1E8',
  negative: '#B42D4C',
  negativeSoft: '#F8DDE2',
  warning: '#8F5200',
  warningSoft: '#F8E7CF',
  info: '#1C58B4',
  infoSoft: '#DDE6F8',
  purple: '#5A43C0',
  purpleSoft: '#E7E2F9',
  pink: '#7E1C5C',
  pinkSoft: '#F5DEEC',
  gold: '#7A5C00',
  goldSoft: '#F4EBCD',
  levelC: '#38208A',
  grid: '#11121A1A',
  ecg: '#B42D4C',
  ecgPaper: '#FBF0F3',
  paper: { surface: '#FFFFFF', ink: '#11121A', inkMuted: '#555869', rule: '#11121A1F', line: '#3557B7' },
  cyclePhase: { menstrual: '#C23A5C', follicular: '#C5758E', ovulation: '#7D3FC0', luteal: '#4B2F99' },
  metric: {
    sleep: '#8573E0',
    load: '#163F9F',
    loadBright: '#163F9F',
    readinessHigh: '#0B7D6D',
    readinessMid: '#4D505A',
    readinessLow: '#8A5A12',
    optimal: '#147558',
    streak: '#8F5200',
  },
  coach: { from: '#7B5CFF', to: '#3FA9FF', surface: '#E4E4F2', on: '#FFFFFF' },
  tint: {
    home: '#D9DDF0',
    sleep: '#E7E2F9',
    load: '#DAE3F8',
    health: '#D6ECE9',
    community: '#ECEAE2',
    coach: '#E6E4F5',
    neutral: '#DEDDEA',
    recovery: '#E7E6E6',
    recoveryHigh: '#D8ECE8',
    recoveryLow: '#F2E6D8',
    heart: '#F5DEEC',
    cycle: '#F5E0EA',
  },
  stage: { awake: '#B3864A', light: '#6A50CC', deep: '#33268C', rem: '#13838F' },
  zones: ['#7988DB', '#8450B5', '#A13A82', '#8C2733', '#4A1C00'],
};

export interface BarColors {
  surface: string;
  active: string;
  inactive: string;
  plus: string;
  plusIcon: string;
  coachFrom: string;
  coachTo: string;
  coachSurface: string;
  coachIcon: string;
  shadow: string;
}

/** The bottom bar keeps its own colours, so a change of palette never changes how it looks. */
export const barColors: Readonly<Record<'dark' | 'light', BarColors>> = {
  dark: {
    surface: '#283036',
    active: '#FFFFFF',
    inactive: '#A9B3BA',
    plus: '#FFFFFF',
    plusIcon: '#0D1114',
    coachFrom: '#7B5CFF',
    coachTo: '#3FA9FF',
    coachSurface: '#22233A',
    coachIcon: '#FFFFFF',
    shadow: '#000000',
  },
  light: {
    surface: '#EBEEF1',
    active: '#0D1114',
    inactive: '#525D66',
    plus: '#0D1114',
    plusIcon: '#FFFFFF',
    coachFrom: '#7B5CFF',
    coachTo: '#3FA9FF',
    coachSurface: '#E4E4F2',
    coachIcon: '#0D1114',
    shadow: '#000000',
  },
};

/** Colours shared by both themes: the dim layer behind a dialog and the shadow under a lifted row. */
export const overlay = { scrim: 'rgba(0,0,0,0.6)', shadow: '#000000' } as const;

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const radius = { sm: 10, md: 16, lg: 24, pill: 999 } as const;

export const fonts = {
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold',
  bold: 'Inter_700Bold',
  numeric: 'BarlowCondensed_700Bold',
  numericMedium: 'BarlowCondensed_600SemiBold',
  mono: 'JetBrainsMono_400Regular',
} as const;

type Weight = '400' | '500' | '600' | '700';

export function fontForWeight(weight: Weight): string {
  if (weight === '700') return fonts.bold;
  if (weight === '600') return fonts.semibold;
  if (weight === '500') return fonts.medium;
  return fonts.regular;
}

interface TypeStyle {
  fontSize: number;
  lineHeight: number;
  fontWeight: Weight;
  letterSpacing?: number;
  textTransform?: TextStyle['textTransform'];
}

export const typeScale = {
  caption: { fontSize: 12, lineHeight: 16, fontWeight: '500' },
  label: { fontSize: 13, lineHeight: 18, fontWeight: '500' },
  body: { fontSize: 15, lineHeight: 22, fontWeight: '400' },
  bodyStrong: { fontSize: 15, lineHeight: 22, fontWeight: '600' },
  lead: { fontSize: 16, lineHeight: 23, fontWeight: '400' },
  cardTitle: { fontSize: 17, lineHeight: 22, fontWeight: '600' },
  title: { fontSize: 22, lineHeight: 28, fontWeight: '600' },
  h2: { fontSize: 28, lineHeight: 34, fontWeight: '600' },
  h1: { fontSize: 30, lineHeight: 35, fontWeight: '600' },
  value: { fontSize: 26, lineHeight: 32, fontWeight: '700' },
  display: { fontSize: 44, lineHeight: 50, fontWeight: '700' },
  section: { fontSize: 22, lineHeight: 28, fontWeight: '600' },
  sheetHeading: { fontSize: 20, lineHeight: 26, fontWeight: '600' },
  name: { fontSize: 15, lineHeight: 20, fontWeight: '600' },
  link: { fontSize: 15, lineHeight: 20, fontWeight: '600' },
  action: { fontSize: 16, lineHeight: 21, fontWeight: '600' },
  micro: { fontSize: 11, lineHeight: 14, fontWeight: '600' },
  mono: { fontSize: 12, lineHeight: 18, fontWeight: '400' },
  screenTitle: { fontSize: 22, lineHeight: 28, fontWeight: '600' },
  ringLabel: { fontSize: 12, lineHeight: 16, fontWeight: '600', letterSpacing: 1.7, textTransform: 'uppercase' },
  ringCaption: { fontSize: 11, lineHeight: 14, fontWeight: '600', letterSpacing: 1.5, textTransform: 'uppercase' },
} as const satisfies Record<string, TypeStyle>;

export type TypeVariant = keyof typeof typeScale;

export const maxFontScale: Readonly<Record<TypeVariant, number>> = {
  caption: 2,
  label: 2,
  body: 2,
  bodyStrong: 2,
  lead: 2,
  cardTitle: 1.8,
  title: 1.6,
  h2: 1.5,
  h1: 1.5,
  value: 1.4,
  display: 1.3,
  section: 1.5,
  sheetHeading: 1.5,
  name: 1.8,
  link: 1.6,
  action: 1.5,
  micro: 1.3,
  mono: 2,
  screenTitle: 1.4,
  ringLabel: 1.4,
  ringCaption: 1.4,
};

export interface Theme {
  dark: boolean;
  colors: ColorTokens;
}

export function useBarColors(): BarColors {
  return barColors[useTheme().dark ? 'dark' : 'light'];
}

export function useTheme(): Theme {
  const scheme = useColorScheme();
  const preference = useSyncExternalStore(subscribeThemePreference, getThemePreference, getThemePreference);
  const dark = isDarkScheme(preference, scheme);
  return { dark, colors: dark ? darkColors : lightColors };
}

export function readinessColor(colors: ColorTokens, value: number | null): string {
  if (value === null) return colors.textMuted;
  if (value >= 67) return colors.metric.readinessHigh;
  if (value >= 34) return colors.metric.readinessMid;
  return colors.metric.readinessLow;
}

export function readinessBand(value: number | null): 'high' | 'medium' | 'low' | null {
  if (value === null) return null;
  if (value >= 67) return 'high';
  if (value >= 34) return 'medium';
  return 'low';
}
