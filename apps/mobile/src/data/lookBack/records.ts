import { addDays } from '../derived';
import { workingSets } from '../strength';
import { sourceMix } from './slides';
import { LOOK_BACK, type LookBackInput, type Slide, type SourceMix, type StoryDay, type StoryRecord } from './types';

const MAX_ROWS = 3;

export interface MeasuredRun {
  days: number;
  first: string;
  last: string;
  source: SourceMix;
}

export function longestMeasuredRun(days: readonly StoryDay[], year: number): MeasuredRun | null {
  const measured = days.filter((d) => d.measured && d.day.startsWith(`${year}-`)).sort((a, b) => a.day.localeCompare(b.day));
  let bestStart = 0;
  let bestLength = 0;
  let start = 0;
  measured.forEach((day, index) => {
    const previous = measured[index - 1];
    if (previous === undefined || addDays(previous.day, 1) !== day.day) start = index;
    if (index - start + 1 > bestLength) {
      bestStart = start;
      bestLength = index - start + 1;
    }
  });
  const run = measured.slice(bestStart, bestStart + bestLength);
  const first = run[0];
  const last = run[run.length - 1];
  if (first === undefined || last === undefined || run.length < LOOK_BACK.minRunDays) return null;
  return { days: run.length, first: first.day, last: last.day, source: sourceMix(run) };
}

export function runSlide(run: MeasuredRun | null): Slide | null {
  return run === null ? null : { kind: 'run', ...run };
}

interface RecordEvent {
  day: string;
  order: number;
  type: string;
  value: number;
  record: StoryRecord;
}

interface Standing {
  best: number;
  beat: { record: StoryRecord; sequence: number } | null;
}

function recordEvents(input: LookBackInput, lastDay: string): RecordEvent[] {
  const events: RecordEvent[] = [];
  for (const day of input.days) {
    if (day.day > lastDay) continue;
    if (day.steps !== null) events.push({ day: day.day, order: 0, type: 'steps', value: day.steps, record: { type: 'steps', value: day.steps, day: day.day } });
    if (day.asleepS !== null) events.push({ day: day.day, order: 0, type: 'sleep', value: day.asleepS, record: { type: 'sleep', value: day.asleepS, day: day.day } });
  }
  const routed = new Set(input.sessions.filter((s) => s.distanceM !== null).map((s) => s.kind));
  for (const session of input.sessions) {
    if (session.day > lastDay) continue;
    if (routed.has(session.kind)) {
      if (session.distanceM === null) continue;
      events.push({ day: session.day, order: session.start, type: `session:${session.kind}`, value: session.distanceM, record: { type: 'session', kind: session.kind, measure: 'distance', value: session.distanceM, day: session.day } });
    } else {
      const length = session.end - session.start;
      events.push({ day: session.day, order: session.start, type: `session:${session.kind}`, value: length, record: { type: 'session', kind: session.kind, measure: 'time', value: length, day: session.day } });
    }
  }
  for (const session of input.strength) {
    if (session.endedAt === null || session.day > lastDay) continue;
    for (const set of workingSets(session.sets)) {
      events.push({ day: session.day, order: set.doneAt, type: 'set', value: set.weightKg, record: { type: 'set', exerciseName: set.exerciseName, weightKg: set.weightKg, reps: set.reps, day: session.day } });
    }
  }
  return events.sort((a, b) => a.day.localeCompare(b.day) || a.order - b.order);
}

export function recordsSlide(input: LookBackInput, year: number): Slide | null {
  const lastDay = `${year}-12-31`;
  const measuredDays = input.days.filter((d) => d.measured && d.day <= lastDay).map((d) => d.day).sort();
  const standings = new Map<string, Standing>();
  let behind = 0;
  let beats = 0;
  let sequence = 0;
  for (const event of recordEvents(input, lastDay)) {
    while (behind < measuredDays.length && (measuredDays[behind] ?? '') < event.day) behind++;
    const standing = standings.get(event.type);
    if (standing === undefined) {
      standings.set(event.type, { best: event.value, beat: null });
      continue;
    }
    if (event.value <= standing.best) continue;
    standing.best = event.value;
    const counts = event.day.startsWith(`${year}-`) && behind >= LOOK_BACK.minRecordHistory;
    sequence++;
    if (counts) beats++;
    standing.beat = counts ? { record: event.record, sequence } : null;
  }
  if (beats === 0) return null;
  const rows = [...standings.values()]
    .flatMap((s) => (s.beat === null ? [] : [s.beat]))
    .sort((a, b) => b.record.day.localeCompare(a.record.day) || b.sequence - a.sequence)
    .slice(0, MAX_ROWS)
    .map((s) => s.record);
  const earlierYear = input.days.some((d) => d.measured && d.day.startsWith(`${year - 1}-`)) ? year - 1 : null;
  return { kind: 'records', beats, rows, earlierYear };
}
