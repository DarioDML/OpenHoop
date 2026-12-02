import { readdirSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = join(dirname(fileURLToPath(import.meta.url)), '../../src/app');
const VITALS = ['hrv', 'resting-heart-rate', 'respiratory-rate', 'blood-oxygen', 'skin-temperature'];
const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);

const DYNAMIC = {
  'day/[day]': [`day/${yesterday}`],
  'health/vital/[vital]': VITALS.map((vital) => `health/vital/${vital}`),
  'recovery/metric/[metric]': ['recovery/metric/hrv'],
};
const QUERY = {
  'activity/details': `?day=${yesterday}&index=0`,
  'activity/edit': `?day=${yesterday}&index=0`,
  'activity/share': `?day=${yesterday}&index=0`,
  'sleep/edit': `?day=${yesterday}`,
  'stood-out': `?day=${yesterday}`,
  'help/report': `?metric=HRV&day=${yesterday}`,
};
const SKIP = new Set(['+native-intent', 'strava-callback']);
const SHEETS = ['health/pillar', 'settings/about', 'settings/support', 'action-center', 'home/date-picker', 'settings/safety-lock'];
const LAST = [...SHEETS, 'onboarding'];

function files(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? files(path) : [path];
  });
}

function routeOf(path) {
  return relative(APP, path)
    .split(sep)
    .join('/')
    .replace(/\.tsx$/, '')
    .replace(/\([^)]+\)\//, '')
    .replace(/(^|\/)index$/, '');
}

const routes = files(APP)
  .filter((path) => path.endsWith('.tsx') && !path.endsWith('_layout.tsx'))
  .map(routeOf)
  .filter((route) => !SKIP.has(route))
  .flatMap((route) => DYNAMIC[route] ?? [route])
  .sort((a, b) => {
    const rank = (route) => LAST.findIndex((prefix) => route.startsWith(prefix)) + 1;
    return rank(a) - rank(b) || a.localeCompare(b);
  });

const steps = routes.map((route, index) => {
  const name = `${String(index + 100)}-${route === '' ? 'today' : route.replace(/[^a-z0-9]+/gi, '-')}`;
  return [
    '- retry:',
    '    maxRetries: 2',
    '    commands:',
    `      - openLink: ${JSON.stringify(`openhoop:///${route}${QUERY[route] ?? ''}`)}`,
    '- waitForAnimationToEnd:',
    '    timeout: 4000',
    '- assertNotVisible: "Unmatched.*"',
    `- takeScreenshot: ${name}`,
    ...(SHEETS.includes(route) ? ['- tapOn:', '    id: ".*-close"', '- waitForAnimationToEnd:', '    timeout: 4000'] : []),
  ].join('\n');
});

console.log(`appId: app.openhoop.mobile\n---\n${steps.join('\n')}`);
