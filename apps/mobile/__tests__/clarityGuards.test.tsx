import { fireEvent, render, screen } from '@testing-library/react-native';
import { readFileSync, readdirSync, statSync } from 'fs';
import { join, relative } from 'path';
import type { ComponentType, ReactNode } from 'react';
import { StyleSheet, type TextStyle, type ViewStyle } from 'react-native';
import ts from 'typescript';

import { allTranslations } from '@/i18n';
import { TAB_BAR_SPACE } from '@/ui/Screen';
import { tabBarFootprint } from '@/ui/TabBar';
import { barColors, darkColors, lightColors, type ColorTokens } from '@/ui/theme';

import { FIXTURE_NOW, withAppData } from './support/appData';

const NOW_S = Math.floor(FIXTURE_NOW.getTime() / 1000);

let mockParams: Record<string, string> = {};

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), setParams: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useRouter: () => ({ push: jest.fn() }),
  useLocalSearchParams: () => mockParams,
  useFocusEffect: (effect: () => void) => effect(),
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
}));
jest.mock('@noble/hashes/sha2.js', () => jest.requireActual('./support/nodeSha256'));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

import HomeScreen from '@/app/(tabs)/index';
import HealthScreen from '@/app/(tabs)/health';
import SleepScreen from '@/app/(tabs)/sleep';
import TrainingScreen from '@/app/(tabs)/training';
import VitalScreen from '@/app/health/vital/[vital]';
import ReadinessScreen from '@/app/readiness';
import YouBackupScreen from '@/app/you/backup';
import YouConnectionsScreen from '@/app/you/connections';
import YouDisplayScreen from '@/app/you/display';
import YouEditScreen from '@/app/you/edit';
import YouScreen from '@/app/you/index';
import YouNotificationsScreen from '@/app/you/notifications';
import YouPrivacyScreen from '@/app/you/privacy';
import YouProgressScreen from '@/app/you/progress';
import HelpScreen from '@/app/help/index';
import ReportScreen from '@/app/help/report';
import StoodOutScreen from '@/app/stood-out';

const SRC = join(__dirname, '..', 'src');

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return sources(full);
    return /\.tsx?$/.test(name) ? [full] : [];
  });
}

const FILES = sources(SRC).map((file) => ({ file: relative(SRC, file).split('\\').join('/'), text: readFileSync(file, 'utf8') }));

type Rgb = readonly [number, number, number];

function rgb(hex: string, under: Rgb = [0, 0, 0]): Rgb {
  const h = hex.replace('#', '');
  const base: Rgb = [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  if (h.length !== 8) return base;
  const alpha = parseInt(h.slice(6, 8), 16) / 255;
  return [0, 1, 2].map((i) => Math.round((base[i] ?? 0) * alpha + (under[i] ?? 0) * (1 - alpha))) as unknown as Rgb;
}

function luminance([r, g, b]: Rgb): number {
  const channel = (v: number): number => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrast(fg: string, bg: string): number {
  const back = rgb(bg);
  const a = luminance(rgb(fg, back));
  const b = luminance(back);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

function mix(a: string, b: string): string {
  const x = rgb(a);
  const y = rgb(b);
  return `#${[0, 1, 2].map((i) => Math.round(((x[i] ?? 0) + (y[i] ?? 0)) / 2).toString(16).padStart(2, '0')).join('')}`;
}

type Flat = Record<string, string>;

function flatten(tokens: ColorTokens): Flat {
  const out: Flat = {};
  const walk = (value: unknown, path: string): void => {
    if (typeof value === 'string') out[path] = value;
    else if (Array.isArray(value)) value.forEach((item: unknown, i) => walk(item, `${path}.${i}`));
    else if (typeof value === 'object' && value !== null) for (const [key, child] of Object.entries(value)) walk(child, path === '' ? key : `${path}.${key}`);
  };
  walk(tokens, '');
  return out;
}

const GROUNDS = ['background', 'sheet', 'surface', 'surfaceAlt'] as const;
const TEXT = ['text', 'textSoft', 'textMuted', 'link', 'accent', 'primary', 'positive', 'negative', 'warning', 'info', 'purple', 'pink', 'gold', 'levelC'] as const;
const ON_PAIRS = [
  ['primaryOn', 'primary'],
  ['accentOn', 'accent'],
  ['positive', 'positiveSoft'],
  ['negative', 'negativeSoft'],
  ['warning', 'warningSoft'],
  ['info', 'infoSoft'],
  ['purple', 'purpleSoft'],
  ['pink', 'pinkSoft'],
  ['gold', 'goldSoft'],
  ['accent', 'accentSoft'],
  ['text', 'surface3'],
  ['textSoft', 'surface3'],
  ['paper.ink', 'paper.surface'],
  ['paper.inkMuted', 'paper.surface'],
] as const;
const MARKS_ON_CARDS = ['stage.', 'zones.', 'cyclePhase.'] as const;

describe.each([
  ['dark', darkColors, barColors.dark],
  ['light', lightColors, barColors.light],
] as const)('contrast in the %s theme', (_name, tokens, bar) => {
  const c = flatten(tokens);
  const at = (key: string): string => {
    const value = c[key];
    if (value === undefined) throw new Error(`no colour ${key}`);
    return value;
  };

  it('gives every text colour 4.5:1 on every ground it sits on', () => {
    const low = TEXT.flatMap((fg) => GROUNDS.map((bg) => ({ pair: `${fg} on ${bg}`, ratio: contrast(at(fg), at(bg)) }))).filter((row) => row.ratio < 4.5);
    expect(low).toEqual([]);
  });

  it('gives text on a tinted chip or button 4.5:1', () => {
    const low = ON_PAIRS.map(([fg, bg]) => ({ pair: `${fg} on ${bg}`, ratio: contrast(at(fg), at(bg)) })).filter((row) => row.ratio < 4.5);
    expect(low).toEqual([]);
  });

  it('keeps the faint colour for placeholders, disabled states and marks at 3:1', () => {
    for (const bg of GROUNDS) expect(contrast(at('textFaint'), at(bg))).toBeGreaterThanOrEqual(3);
  });

  it('gives the metric colours 3:1 for rings and large numbers on the page, on cards and in sheets', () => {
    const marks = Object.keys(c).filter((key) => key.startsWith('metric.'));
    expect(marks.length).toBeGreaterThan(5);
    const low = marks.flatMap((mark) => (['background', 'surface', 'sheet'] as const).map((bg) => ({ pair: `${mark} on ${bg}`, ratio: contrast(at(mark), at(bg)) }))).filter((row) => row.ratio < 3);
    expect(low).toEqual([]);
  });

  it('gives the stage, zone and cycle marks 3:1 on the cards and sheets they are drawn in', () => {
    const marks = Object.keys(c).filter((key) => MARKS_ON_CARDS.some((prefix) => key.startsWith(prefix)));
    expect(marks.length).toBeGreaterThan(10);
    const low = marks.flatMap((mark) => (['surface', 'sheet'] as const).map((bg) => ({ pair: `${mark} on ${bg}`, ratio: contrast(at(mark), at(bg)) }))).filter((row) => row.ratio < 3);
    expect(low).toEqual([]);
  });

  it('gives the ECG trace, the report line and the coach icon 3:1 on what is behind them', () => {
    expect(contrast(at('ecg'), at('ecgPaper'))).toBeGreaterThanOrEqual(3);
    expect(contrast(at('paper.line'), at('paper.surface'))).toBeGreaterThanOrEqual(3);
    expect(contrast(at('coach.on'), mix(at('coach.from'), at('coach.to')))).toBeGreaterThanOrEqual(3);
  });

  it('keeps the bottom bar readable with its own colours', () => {
    expect(contrast(bar.active, bar.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(bar.inactive, bar.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(bar.plusIcon, bar.plus)).toBeGreaterThanOrEqual(3);
    expect(contrast(bar.coachIcon, bar.coachSurface)).toBeGreaterThanOrEqual(3);
  });
});

/** Files that draw outside the app's own type and colour styles: widgets and share images keep fixed pixel sizes, reports carry their own print styles, and the bar and Today rings stay as they were. */
const OWN_STYLES = new Set([
  'widgets/OpenHoopWidget.tsx',
  'ui/daily/WidgetPreview.tsx',
  'ui/activity/ShareCard.tsx',
  'ui/lookBack/YearImage.tsx',
  'data/ecgReport.ts',
  'data/healthReportHtml.ts',
  'ui/TabBar.tsx',
  'ui/daily/Hero.tsx',
  'app/you/accuracy.tsx',
]);

describe('type and colour come from the theme', () => {
  it('sets no font size outside the theme', () => {
    const found = FILES.filter(({ file }) => file !== 'ui/theme.ts' && !OWN_STYLES.has(file)).flatMap(({ file, text }) =>
      text.split('\n').flatMap((line, i) => (/fontSize: ?\d/.test(line) ? [`${file}:${i + 1}`] : [])),
    );
    expect(found).toEqual([]);
  });

  it('sets no colour outside the theme', () => {
    const colour = /['"`]#[0-9A-Fa-f]{3,8}['"`]|rgba?\(|['"](white|black)['"]/;
    const found = FILES.filter(({ file }) => file !== 'ui/theme.ts' && !OWN_STYLES.has(file)).flatMap(({ file, text }) =>
      text.split('\n').flatMap((line, i) => (colour.test(line) ? [`${file}:${i + 1}`] : [])),
    );
    expect(found).toEqual([]);
  });

  it('writes in sentence case: only the ring labels are set in capitals', () => {
    const found = FILES.filter(({ file }) => file !== 'ui/theme.ts' && !OWN_STYLES.has(file)).flatMap(({ file, text }) =>
      text.split('\n').flatMap((line, i) => (/uppercase/.test(line) ? [`${file}:${i + 1}`] : [])),
    );
    expect(found).toEqual([]);
    const theme = FILES.find(({ file }) => file === 'ui/theme.ts')?.text ?? '';
    const capitals = theme.split('\n').filter((line) => line.includes("textTransform: 'uppercase'")).map((line) => line.trim().split(':')[0]);
    expect(capitals).toEqual(['ringLabel', 'ringCaption']);
  });

  it('uses the faint colour for text only on disabled or future entries', () => {
    const disabled = new Set(['app/home/date-picker.tsx']);
    const found = FILES.filter(({ file }) => !OWN_STYLES.has(file) && !disabled.has(file)).flatMap(({ file, text }) =>
      text.split('\n').flatMap((line, i) => (/<AppText[^>]*color=\{colors\.textFaint\}/.test(line) ? [`${file}:${i + 1}`] : [])),
    );
    expect(found).toEqual([]);
  });
});

function jsxAttributes(node: ts.JsxOpeningLikeElement): Map<string, ts.JsxAttribute> {
  const out = new Map<string, ts.JsxAttribute>();
  for (const attribute of node.attributes.properties) if (ts.isJsxAttribute(attribute)) out.set(attribute.name.getText(), attribute);
  return out;
}

describe('text that keeps to one line', () => {
  it('may shrink to fit instead of being cut off', () => {
    const found: string[] = [];
    for (const { file, text } of FILES) {
      if (OWN_STYLES.has(file) || !file.endsWith('.tsx')) continue;
      const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
      const visit = (node: ts.Node): void => {
        if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
          const attributes = jsxAttributes(node);
          const lines = attributes.get('numberOfLines')?.initializer?.getText();
          const tag = node.tagName.getText();
          if (lines === '{1}' && tag !== 'TextInput' && !attributes.has('adjustsFontSizeToFit')) found.push(`${file}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1} <${tag}>`);
        }
        ts.forEachChild(node, visit);
      };
      visit(source);
    }
    expect(found).toEqual([]);
  });
});

const JARGON: readonly RegExp[] = [
  /\blevel [A-D]\b/i,
  /\bniveau [A-D]\b/i,
  /\bparity\b/i,
  /\bRMSSD\b/,
  /\balgorithm/i,
  /\balgoritme/i,
  /\bclassifier\b/i,
  /\bclassificatie/i,
  /\bcalibrated\b/i,
  /\bgekalibreerd/i,
  /\bfitted model\b/i,
  /\bgefit model\b/i,
  /\bbaseline\b/i,
  /\bepochs?\b/i,
  /\bkappa\b/i,
  /\bz-score/i,
  /\bartefacts?\b/i,
  /\blatency\b/i,
  /\blatentie\b/i,
  /\bcoverage\b/i,
];

/** Keys where method words belong: how a number is made, the number sheet, accuracy, developer tools, exports, reports and search words that keep old names findable. */
const METHOD_KEYS = /^(metricDetail\.method|calc\.|made\.|detail\.|term\.|accuracy|dev\.|bandPage\.(raw|diag)|device\.flags|export|vital\.export|report|healthReport|health\.report|settings\.calculation|calculation|level\.|find\.kw|set\.kw|youHelp\.kw|stage\.note|hc\.type|explain\.method|health\.bodyAge\.pheno|stress\.method|coach\.prompt)/;

describe('everyday words', () => {
  it.each(['en', 'nl'] as const)('keeps method words out of everyday %s texts', (language) => {
    const found = Object.entries(allTranslations[language])
      .filter(([key]) => !METHOD_KEYS.test(key))
      .flatMap(([key, text]) => JARGON.filter((pattern) => pattern.test(text)).map((pattern) => `${key}: ${pattern.source}`));
    expect(found).toEqual([]);
  });
});

type Json = ReturnType<typeof screen.toJSON>;
interface HostNode {
  type: string;
  props: Record<string, unknown>;
  children: readonly (HostNode | string)[] | null;
}

function hosts(node: Json): HostNode[] {
  if (node === null) return [];
  if (Array.isArray(node)) return (node as readonly Json[]).flatMap((child) => hosts(child));
  const single = node as unknown as HostNode;
  return [single, ...(single.children ?? []).flatMap((child) => (typeof child === 'string' ? [] : hosts(child as unknown as Json)))];
}

type Style = ViewStyle & TextStyle;

function styleOf(node: HostNode): Style {
  return StyleSheet.flatten(node.props.style as Style) ?? {};
}

function number(value: unknown): number {
  return typeof value === 'number' ? value : 0;
}

function padding(style: Style): number {
  const all = number(style.padding);
  const vertical = number(style.paddingVertical) || all;
  return (number(style.paddingTop) || vertical) + (number(style.paddingBottom) || vertical);
}

/** The height a target asks for: its own size, or what its text lines, content and padding add up to, plus any slop around it. */
function reach(node: HostNode): number {
  const style = styleOf(node);
  const own = Math.max(number(style.minHeight), number(style.height));
  if (node.type === 'Text') return Math.max(own, number(style.lineHeight) || number(style.fontSize) * 1.2);
  const kids = (node.children ?? []).filter((child): child is HostNode => typeof child !== 'string');
  const sizes = kids.map((child) => reach(child));
  const row = style.flexDirection === 'row' || style.flexDirection === 'row-reverse';
  const gap = number(style.rowGap) || number(style.gap);
  const content = row ? Math.max(0, ...sizes) : sizes.reduce((sum, size) => sum + size, 0) + gap * Math.max(0, kids.length - 1);
  const slop = node.props.hitSlop;
  const extra = typeof slop === 'number' ? slop * 2 : typeof slop === 'object' && slop !== null ? number((slop as { top?: number }).top) + number((slop as { bottom?: number }).bottom) : 0;
  return Math.max(own, padding(style) + content) + extra;
}

const ROLES = new Set(['button', 'link', 'tab', 'switch', 'checkbox', 'radio', 'togglebutton', 'menuitem']);

function targets(json: Json): HostNode[] {
  return hosts(json).filter((node) => typeof node.props.onClick === 'function' || (node.props.accessible === true && ROLES.has(String(node.props.accessibilityRole))));
}

function label(node: HostNode): string {
  return String(node.props.testID ?? node.props.accessibilityLabel ?? node.type);
}

const SCREENS: readonly (readonly [string, ComponentType, Record<string, string>])[] = [
  ['Today', HomeScreen, {}],
  ['Sleep', SleepScreen, {}],
  ['Training', TrainingScreen, {}],
  ['Health', HealthScreen, {}],
  ['Readiness', ReadinessScreen, {}],
  ['HRV', VitalScreen, { vital: 'hrv' }],
  ['You', YouScreen, {}],
  ['Your progress', YouProgressScreen, {}],
  ['Edit profile', YouEditScreen, {}],
  ['Display', YouDisplayScreen, {}],
  ['Notifications', YouNotificationsScreen, {}],
  ['Connections', YouConnectionsScreen, {}],
  ['Privacy', YouPrivacyScreen, {}],
  ['Backup', YouBackupScreen, {}],
  ['What stood out', StoodOutScreen, {}],
  ['Help', HelpScreen, {}],
  ['Report a problem', ReportScreen, {}],
];

describe('touch targets', () => {
  it.each(SCREENS)('are at least 44 dp tall on %s', async (_name, Screen, params) => {
    mockParams = params;
    await render(withAppData(<Screen />, 'en', {}, NOW_S));
    const small = targets(screen.toJSON())
      .filter((node) => reach(node) < 44)
      .map((node) => `${label(node)} ${reach(node)}`);
    expect(small).toEqual([]);
  }, 30_000);

  it('are at least 44 dp tall in the number sheet', async () => {
    mockParams = { vital: 'hrv' };
    await render(withAppData(<VitalScreen />));
    await fireEvent.press(screen.getByTestId('metric-made'));
    const sheet = screen.getByTestId('about-sheet');
    const inside = new Set(hosts(sheet as unknown as Json));
    const small = targets(screen.toJSON())
      .filter((node) => inside.has(node) && reach(node) < 44)
      .map((node) => `${label(node)} ${reach(node)}`);
    expect(small).toEqual([]);
  }, 30_000);
});

describe('the bottom bar', () => {
  it('never covers the end of a page', () => {
    expect(TAB_BAR_SPACE).toBeGreaterThanOrEqual(tabBarFootprint(false) + 16);
    expect(TAB_BAR_SPACE).toBeGreaterThanOrEqual(tabBarFootprint(true) + 16);
  });

  it('leaves room under the last card of every tab page', async () => {
    for (const Screen of [HomeScreen, SleepScreen, TrainingScreen, HealthScreen]) {
      const view = await render(withAppData(<Screen />, 'en', {}, NOW_S));
      const body = StyleSheet.flatten(screen.getByTestId('screen-body').props.style as ViewStyle) ?? {};
      expect(number(body.paddingBottom)).toBeGreaterThanOrEqual(tabBarFootprint(false));
      await view.unmount();
    }
  }, 30_000);
});
