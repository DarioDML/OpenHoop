import { appleSamples, createAppleHealth, type AppleHealthModule, type AppleHealthSample } from '@/data/appleHealthApi';
import { exerciseName, parseBodyFatReading, parseStepsBucket, parseWeightReading, permissionFor } from '@/lib/healthConnectMapping';

const T = 1_900_000_000;
const iso = (t: number): string => new Date(t * 1000).toISOString();
const metadata = { clientRecordId: 'openhoop.x.1', clientRecordVersion: 42, recordingMethod: 2, device: { type: 6 } };

function fakeModule(overrides: Partial<AppleHealthModule> = {}): AppleHealthModule & { saved: AppleHealthSample[][] } {
  const saved: AppleHealthSample[][] = [];
  return {
    saved,
    availability: async () => 'available',
    granted: async () => ['write:HeartRate', 'read:Weight'],
    request: async () => undefined,
    save: async (samples) => {
      saved.push(samples);
      return samples.length;
    },
    deleteOwn: async () => undefined,
    readSamples: async () => [],
    dailySteps: async () => [],
    ...overrides,
  };
}

describe('appleSamples', () => {
  it('splits an hour of heart rate into one sample per minute, each with its own identity', () => {
    const samples = appleSamples({
      recordType: 'HeartRate',
      startTime: iso(T),
      endTime: iso(T + 120),
      samples: [
        { time: iso(T), beatsPerMinute: 60 },
        { time: iso(T + 60), beatsPerMinute: 62 },
      ],
      metadata,
    });
    expect(samples.map(({ start, end, value }) => [start, end, value])).toEqual([
      [T, T, 60],
      [T + 60, T + 60, 62],
    ]);
    expect(new Set(samples.map((sample) => sample.id)).size).toBe(2);
    expect(samples.every((sample) => sample.version === 42)).toBe(true);
  });

  it('writes SpO2 as a fraction, the unit Apple Health uses', () => {
    const [sample] = appleSamples({ recordType: 'OxygenSaturation', time: iso(T), percentage: 97, metadata });
    expect(sample?.value).toBeCloseTo(0.97);
  });

  it('keeps the sport and marks what the user logged by hand', () => {
    const [sample] = appleSamples({ recordType: 'ExerciseSession', startTime: iso(T), endTime: iso(T + 1800), exerciseType: 56, metadata: { ...metadata, recordingMethod: 3 } });
    expect(sample).toMatchObject({ activity: 'running', manual: true, start: T, end: T + 1800 });
  });

  it('writes every sleep stage as a sample of its own and keeps time without a stage as plain sleep', () => {
    const samples = appleSamples({
      recordType: 'SleepSession',
      startTime: iso(T),
      endTime: iso(T + 3000),
      stages: [
        { startTime: iso(T), endTime: iso(T + 300), stage: 1 },
        { startTime: iso(T + 300), endTime: iso(T + 900), stage: 4 },
        { startTime: iso(T + 1200), endTime: iso(T + 1800), stage: 5 },
        { startTime: iso(T + 1800), endTime: iso(T + 9000), stage: 6 },
      ],
      metadata,
    });
    expect(samples.map(({ start, end, stage }) => [start - T, end - T, stage])).toEqual([
      [0, 300, 'awake'],
      [300, 900, 'light'],
      [900, 1200, ''],
      [1200, 1800, 'deep'],
      [1800, 3000, 'rem'],
    ]);
    expect(new Set(samples.map((sample) => sample.id)).size).toBe(samples.length);
    expect(samples.every((sample) => sample.type === 'SleepSession' && sample.version === 42)).toBe(true);
    // Apple Health clears a night by this, so stages before the export window go with the rest of it.
    expect(samples.every((sample) => sample.nightEnd === T + 3000)).toBe(true);
  });

  it('never lets two stages overlap, or Apple Health would count that time twice', () => {
    const samples = appleSamples({
      recordType: 'SleepSession',
      startTime: iso(T),
      endTime: iso(T + 900),
      stages: [
        { startTime: iso(T), endTime: iso(T + 600), stage: 4 },
        { startTime: iso(T + 300), endTime: iso(T + 900), stage: 5 },
      ],
      metadata,
    });
    expect(samples.map(({ start, end, stage }) => [start - T, end - T, stage])).toEqual([
      [0, 600, 'light'],
      [600, 900, 'deep'],
    ]);
  });

  it('writes a sleep without stages as one sample, as before', () => {
    const samples = appleSamples({ recordType: 'SleepSession', startTime: iso(T), endTime: iso(T + 900), metadata });
    expect(samples).toEqual([expect.objectContaining({ id: 'openhoop.x.1', start: T, end: T + 900, stage: '', nightEnd: T + 900 })]);
  });

  it('writes active calories per day and steps per hour over the time they cover', () => {
    const [energy] = appleSamples({ recordType: 'ActiveCaloriesBurned', startTime: iso(T), endTime: iso(T + 86_400), energy: { value: 500, unit: 'kilocalories' }, metadata });
    expect(energy).toMatchObject({ type: 'ActiveCaloriesBurned', start: T, end: T + 86_400, value: 500 });
    const [steps] = appleSamples({ recordType: 'Steps', startTime: iso(T), endTime: iso(T + 3600), count: 1200, metadata });
    expect(steps).toMatchObject({ type: 'Steps', start: T, end: T + 3600, value: 1200, nightEnd: 0 });
  });

  it('writes nothing for types Apple Health cannot hold', () => {
    expect(appleSamples({ recordType: 'HeartRateVariabilityRmssd', time: iso(T), heartRateVariabilityMillis: 50, metadata })).toEqual([]);
  });
});

describe('createAppleHealth', () => {
  it('is unsupported in a build without the module', async () => {
    await expect(createAppleHealth(null).availability()).resolves.toBe('unsupported');
  });

  it('passes on a missing entitlement and treats anything unknown as unsupported', async () => {
    await expect(createAppleHealth(fakeModule({ availability: async () => 'not-entitled' })).availability()).resolves.toBe('not-entitled');
    await expect(createAppleHealth(fakeModule({ availability: async () => 'surprise' })).availability()).resolves.toBe('unsupported');
  });

  it('asks for read and write access separately', async () => {
    const request = jest.fn(async () => undefined);
    const api = createAppleHealth(fakeModule({ request }));
    await api.requestPermissions([permissionFor('sleep'), permissionFor('weight'), permissionFor('steps')]);
    expect(request).toHaveBeenCalledWith(['SleepSession'], ['Weight', 'Steps']);
  });

  it('asks for writing and reading steps as two different things', async () => {
    const request = jest.fn(async () => undefined);
    await createAppleHealth(fakeModule({ request })).requestPermissions([permissionFor('stepsExport'), permissionFor('activeCalories'), permissionFor('steps')]);
    expect(request).toHaveBeenCalledWith(['Steps', 'ActiveCaloriesBurned'], ['Steps']);
  });

  it('saves in chunks and counts records, not samples', async () => {
    const module = fakeModule();
    const samples = Array.from({ length: 700 }, (_, i) => ({ time: iso(T + i * 60), beatsPerMinute: 60 }));
    const written = await createAppleHealth(module).insert([{ recordType: 'HeartRate', startTime: iso(T), endTime: iso(T + 42_000), samples, metadata }]);
    expect(written).toBe(1);
    expect(module.saved.map((chunk) => chunk.length)).toEqual([500, 200]);
  });

  it('reads back in the shape the import rules already check', async () => {
    const api = createAppleHealth(
      fakeModule({
        readSamples: async (type) => [{ id: 'A1', time: T, value: type === 'Weight' ? 80.5 : 0.21, source: 'com.example.scale' }],
        dailySteps: async () => [{ day: '2026-11-29', steps: 6543, sources: ['com.apple.health.ABC', 'app.openhoop.mobile'] }],
      }),
    );
    const [weight] = await api.readAll('Weight', 0, T);
    expect(parseWeightReading(weight)).toMatchObject({ id: 'A1', origin: 'com.example.scale', t: T, kg: 80.5 });
    const [fat] = await api.readAll('BodyFat', 0, T);
    expect(parseBodyFatReading(fat)?.pct).toBeCloseTo(21);
    const [day] = await api.stepsByDay(0, T);
    expect(parseStepsBucket(day, 'app.openhoop.mobile')).toEqual({ day: '2026-11-29', steps: 6543, origins: ['com.apple.health.ABC'] });
  });
});

describe('exerciseName', () => {
  it('names the sports OpenHoop knows and falls back to other', () => {
    expect(exerciseName(56)).toBe('running');
    expect(exerciseName(9999)).toBe('other');
  });
});
