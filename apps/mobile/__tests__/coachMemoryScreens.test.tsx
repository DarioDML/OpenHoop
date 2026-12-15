import type { CoachMemoryKind, CoachMemoryNote } from '@openhoop/core';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Alert } from 'react-native';

import { defaultCoachPrefs, memoryKey, type CoachPrefs } from '@/coach/prefs';
import { createFixtureDays } from '@/data/fixtureSource';
import { TERMS } from '@/data/terms';
import { translate } from '@/i18n';
import type { GatedFetch } from '@/net/gate';

import { FIXTURE_NOW, fixtureAppData } from './support/appData';
import { TEST_KEY, jsonResponse, makeController, memoryRepo, replyBody, withCoach, type MemoryRepo } from './support/coach';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => ({}),
  Stack: { Screen: () => null },
  Link: ({ children }: { children: ReactNode }) => children,
}));

jest.mock('expo-speech-recognition', () => jest.requireActual<{ speechRecognitionMock: object }>('./support/speech').speechRecognitionMock);

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

import CoachScreen from '@/app/coach/index';
import CoachMemoryScreen from '@/app/coach/memory';
import CoachSettingsScreen from '@/app/coach/settings';

const days = createFixtureDays(FIXTURE_NOW);
const NETWORK_ON = { enabled: true, features: { coach: true, maps: false, labs: false, strava: false, updates: false } };
const NOON_6_DEC = Math.floor(new Date(2026, 11, 6, 12).getTime() / 1000);
const NOON_3_DEC = Math.floor(new Date(2026, 11, 3, 12).getTime() / 1000);

function userData(coach: CoachPrefs = defaultCoachPrefs()) {
  return { ...fixtureAppData().userData, network: NETWORK_ON, coach };
}

async function fill(repo: MemoryRepo, kind: CoachMemoryKind, count: number): Promise<void> {
  for (let i = 0; i < count; i++) await repo.addMemory(`${kind} item ${i}`, 'user', i + 1, kind);
}

function noteAt(notes: readonly CoachMemoryNote[], text: string): CoachMemoryNote {
  const found = notes.find((note) => note.text === text);
  if (found === undefined) throw new Error(`no memory item "${text}"`);
  return found;
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
});

function replying(reply: { text: string; remember?: string; correction?: string }): GatedFetch {
  return async () => jsonResponse(200, replyBody({ chips: [], ...reply }));
}

const CORRECTION = 'No running while the left knee heals';

async function ask(question: string): Promise<void> {
  await fireEvent.changeText(screen.getByTestId('coach-input'), question);
  await fireEvent.press(screen.getByTestId('coach-send'));
}

describe('saved line in the chat', () => {
  async function chat(options: { repo?: MemoryRepo; language?: 'en' | 'nl' } = {}) {
    const made = makeController({ repo: options.repo, send: replying({ text: 'Understood.', correction: CORRECTION }) });
    await made.controller.load();
    await render(withCoach(<CoachScreen />, made.controller, { userData: userData(), days }, options.language ?? 'en'));
    await ask('No running while my left knee heals, please.');
    await waitFor(() => expect(screen.getByTestId('coach-saved-correction')).toBeTruthy());
    return made;
  }

  it('shows what was saved and removes it with Undo', async () => {
    const { controller, repo } = await chat();
    const line = within(screen.getByTestId('coach-saved-correction'));
    expect(line.getByText('Saved to memory as a correction')).toBeTruthy();
    expect(line.getByText(CORRECTION)).toBeTruthy();
    expect(await repo.memory()).toHaveLength(1);
    await fireEvent.press(screen.getByTestId('coach-saved-undo-correction'));
    await waitFor(() => expect(screen.getByText('Not saved. The coach will not keep this.')).toBeTruthy());
    expect(await repo.memory()).toEqual([]);
    expect(controller.getState().memory).toEqual([]);
    expect(screen.queryByTestId('coach-saved-undo-correction')).toBeNull();
    expect(screen.queryByText(CORRECTION)).toBeNull();
  });

  it('says it in Dutch', async () => {
    await chat({ language: 'nl' });
    expect(screen.getByText('Als correctie in het geheugen bewaard')).toBeTruthy();
    expect(screen.getByText('Ongedaan maken')).toBeTruthy();
  });

  it('says the list is full and offers no Undo', async () => {
    const repo = memoryRepo();
    await fill(repo, 'correction', 50);
    await chat({ repo });
    expect(screen.getByText('Corrections are full: delete one so the coach can save this.')).toBeTruthy();
    expect(screen.queryByTestId('coach-saved-undo-correction')).toBeNull();
  });

  it('drops the line when the item is deleted elsewhere, so Undo cannot hit a newer one', async () => {
    const { controller } = await chat();
    const saved = noteAt(controller.getState().memory, CORRECTION);
    await controller.deleteMemory(saved.id);
    await waitFor(() => expect(screen.queryByTestId('coach-saved-correction')).toBeNull());
    expect(await controller.undoSaved(saved.id)).toBe(false);
  });

  it('links to history and memory from the top bar', async () => {
    const { controller } = makeController();
    await render(withCoach(<CoachScreen />, controller, { userData: userData(), days }));
    await fireEvent.press(screen.getByTestId('coach-history-link'));
    expect(router.push).toHaveBeenLastCalledWith('/coach/history');
    await fireEvent.press(screen.getByTestId('coach-memory-link'));
    expect(router.push).toHaveBeenLastCalledWith('/coach/memory');
  });
});

describe('memory by kind', () => {
  async function screenWith(repo: MemoryRepo, coach: CoachPrefs = defaultCoachPrefs(), language: 'en' | 'nl' = 'en') {
    const made = makeController({ repo });
    await made.controller.load();
    const updateUserData = jest.fn(async () => true);
    await render(withCoach(<CoachMemoryScreen />, made.controller, { userData: userData(coach), updateUserData }, language));
    return { ...made, updateUserData };
  }

  it('groups profile and avoid items, lists corrections and dates notes newest first', async () => {
    const repo = memoryRepo();
    await repo.addMemory('Left knee is sore', 'user', NOON_3_DEC, 'profile');
    await repo.addMemory('Running while the knee heals', 'user', NOON_3_DEC, 'avoid');
    await repo.addMemory('Run a 10K under 50:00', 'user', NOON_3_DEC, 'profile');
    await repo.addMemory('Usual bedtime is 23:00', 'coach', NOON_6_DEC, 'correction');
    await repo.addMemory('Long flight, slept badly', 'user', NOON_3_DEC);
    await repo.addMemory('Feeling ill', 'coach', NOON_6_DEC);
    const knee = noteAt(await repo.memory(), 'Left knee is sore');
    const race = noteAt(await repo.memory(), 'Run a 10K under 50:00');
    await screenWith(repo, { ...defaultCoachPrefs(), memoryCategories: { [memoryKey(knee)]: 'injuries', [memoryKey(race)]: 'goals' } });

    const profile = within(screen.getByTestId('coach-memory-section-profile'));
    expect(profile.getByText('Always sent. The coach plans around it.')).toBeTruthy();
    expect(within(screen.getByTestId('coach-memory-group-injuries')).getByText('Left knee is sore')).toBeTruthy();
    expect(within(screen.getByTestId('coach-memory-group-avoid')).getByText('Never suggest')).toBeTruthy();
    expect(within(screen.getByTestId('coach-memory-group-avoid')).getByText('Running while the knee heals')).toBeTruthy();
    expect(within(screen.getByTestId('coach-memory-group-goals')).getByText('Run a 10K under 50:00')).toBeTruthy();
    expect(screen.queryByTestId('coach-memory-group-events')).toBeNull();

    const corrections = within(screen.getByTestId('coach-memory-section-correction'));
    expect(corrections.getByText('Usual bedtime is 23:00')).toBeTruthy();
    expect(corrections.getByText(/^Added by the coach · Sun,? 6 Dec$/)).toBeTruthy();

    const notes = within(screen.getByTestId('coach-memory-section-note'));
    expect(notes.getByText('Dated. Older notes matter less.')).toBeTruthy();
    const rows = notes.getAllByText(/ Dec · /).map((node) => String(node.props.children));
    expect(rows).toEqual([expect.stringMatching(/^Sun,? 6 Dec · Feeling ill$/), expect.stringMatching(/^Thu,? 3 Dec · Long flight, slept badly$/)]);
    expect(screen.getByTestId('coach-memory-count')).toHaveTextContent('2 of 50 notes');
  });

  it('adds a profile item in a chosen group and an item to never suggest', async () => {
    const { controller, updateUserData } = await screenWith(memoryRepo());
    await fireEvent.press(screen.getByTestId('coach-memory-add-to-profile'));
    await fireEvent.press(screen.getByTestId('coach-memory-category-goals'));
    await fireEvent.changeText(screen.getByTestId('coach-memory-input'), 'Sleep eight hours');
    await fireEvent.press(screen.getByTestId('coach-memory-add'));
    await waitFor(() => expect(controller.getState().memory).toHaveLength(1));
    const goal = noteAt(controller.getState().memory, 'Sleep eight hours');
    expect(goal).toMatchObject({ kind: 'profile', source: 'user' });
    await waitFor(() => expect(updateUserData).toHaveBeenLastCalledWith({ coach: { ...defaultCoachPrefs(), memoryCategories: { [memoryKey(goal)]: 'goals' } } }));

    await fireEvent.press(screen.getByTestId('coach-memory-add-to-profile'));
    await fireEvent.press(screen.getByTestId('coach-memory-category-avoid'));
    await fireEvent.changeText(screen.getByTestId('coach-memory-input'), 'Cold showers');
    await fireEvent.press(screen.getByTestId('coach-memory-add'));
    await waitFor(() => expect(controller.getState().memory).toHaveLength(2));
    expect(noteAt(controller.getState().memory, 'Cold showers').kind).toBe('avoid');
    expect(updateUserData).toHaveBeenCalledTimes(1);
  });

  it('adds a correction and a note without a group choice', async () => {
    const { controller } = await screenWith(memoryRepo());
    await fireEvent.press(screen.getByTestId('coach-memory-add-to-correction'));
    expect(screen.queryByTestId('coach-memory-category-goals')).toBeNull();
    await fireEvent.changeText(screen.getByTestId('coach-memory-input'), 'Cycling to work is training');
    await fireEvent.press(screen.getByTestId('coach-memory-add'));
    await waitFor(() => expect(controller.getState().memory).toHaveLength(1));
    await fireEvent.press(screen.getByTestId('coach-memory-add-note'));
    await fireEvent.changeText(screen.getByTestId('coach-memory-input'), 'Slept in a tent');
    await fireEvent.press(screen.getByTestId('coach-memory-add'));
    await waitFor(() => expect(controller.getState().memory.map((note) => note.kind)).toEqual(['correction', 'note']));
  });

  it('edits, moves and deletes an item', async () => {
    const repo = memoryRepo();
    await repo.addMemory('Running', 'coach', 5);
    const { controller } = await screenWith(repo);
    const { id } = noteAt(controller.getState().memory, 'Running');
    await fireEvent.press(screen.getByTestId(`coach-memory-edit-button-${id}`));
    await fireEvent.changeText(screen.getByTestId('coach-memory-edit-input'), 'Running uphill');
    await fireEvent.press(screen.getByTestId('coach-memory-category-avoid'));
    await fireEvent.press(screen.getByTestId('coach-memory-edit-save'));
    await waitFor(() => expect(controller.getState().memory[0]).toMatchObject({ kind: 'avoid', text: 'Running uphill', createdAt: 5 }));
    await waitFor(() => expect(screen.getByTestId('coach-memory-group-avoid')).toBeTruthy());
    await fireEvent.press(screen.getByTestId(`coach-memory-edit-button-${id}`));
    await fireEvent.press(screen.getByTestId(`coach-memory-delete-${id}`));
    await waitFor(() => expect(controller.getState().memory).toEqual([]));
  });

  it.each([
    ['profile', 20, 'profile', null, 'Your profile is full: delete an item first.'],
    ['avoid', 20, 'profile', 'avoid', 'The list of things to avoid is full: delete an item first.'],
    ['correction', 50, 'correction', null, 'You have 50 corrections, the maximum. Delete one first.'],
    ['note', 50, 'note', null, 'You have 50 notes, the maximum. Delete one first.'],
  ] as const)('stops at the %s limit of %i', async (kind, limit, section, group, message) => {
    const repo = memoryRepo();
    await fill(repo, kind, limit);
    const { controller } = await screenWith(repo);
    await fireEvent.press(screen.getByTestId(`coach-memory-add-to-${section}`));
    if (group !== null) await fireEvent.press(screen.getByTestId(`coach-memory-category-${group}`));
    expect(screen.getByText(message)).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('coach-memory-input'), 'One too many');
    await fireEvent.press(screen.getByTestId('coach-memory-add'));
    expect(controller.getState().memory).toHaveLength(limit);
  });

  it('keeps the other kinds open when one is full', async () => {
    const repo = memoryRepo();
    await fill(repo, 'profile', 20);
    const { controller } = await screenWith(repo);
    await fireEvent.press(screen.getByTestId('coach-memory-add-to-profile'));
    await fireEvent.press(screen.getByTestId('coach-memory-category-avoid'));
    await fireEvent.changeText(screen.getByTestId('coach-memory-input'), 'Ice baths');
    await fireEvent.press(screen.getByTestId('coach-memory-add'));
    await waitFor(() => expect(controller.getState().memory).toHaveLength(21));
  });

  it('does not move an item into a full list', async () => {
    const repo = memoryRepo();
    await fill(repo, 'avoid', 20);
    await repo.addMemory('Late coffee', 'user', 99);
    const { controller } = await screenWith(repo);
    const { id } = noteAt(controller.getState().memory, 'Late coffee');
    await fireEvent.press(screen.getByTestId(`coach-memory-edit-button-${id}`));
    await fireEvent.press(screen.getByTestId('coach-memory-category-avoid'));
    expect(screen.getByText('The list of things to avoid is full: delete an item first.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('coach-memory-edit-save'));
    expect(noteAt(controller.getState().memory, 'Late coffee').kind).toBe('note');
  });

  it('names the sections in Dutch', async () => {
    await screenWith(memoryRepo(), defaultCoachPrefs(), 'nl');
    for (const text of ['Profiel', 'Correcties', 'Notities', '0 van 50 notities']) expect(screen.getByText(text)).toBeTruthy();
  });
});

describe('coach settings', () => {
  async function settings(options: { key?: string | null; coach?: CoachPrefs; language?: 'en' | 'nl' } = {}) {
    const made = makeController({ key: options.key });
    await made.controller.load();
    const updateUserData = jest.fn(async () => true);
    await render(withCoach(<CoachSettingsScreen />, made.controller, { userData: userData(options.coach), updateUserData, days }, options.language ?? 'en'));
    return { ...made, updateUserData };
  }

  it('offers just the numbers with a sample answer', async () => {
    const { updateUserData } = await settings();
    await fireEvent.press(screen.getByTestId('coach-settings-tone'));
    expect(screen.getByText('Values and targets only. No advice in words, no encouragement.')).toBeTruthy();
    expect(screen.getByTestId('coach-tone-numbers-example')).toHaveTextContent('Readiness 70%. HRV 60 ms, usual 50–65. Easy day 1 of 3: Load 10–20. Bed 22:30.');
    expect(screen.getByTestId('coach-tone-numbers').props.accessibilityLabel).toContain('Example: Readiness 70%');
    await fireEvent.press(screen.getByTestId('coach-tone-numbers'));
    expect(updateUserData).toHaveBeenLastCalledWith({ coach: { ...defaultCoachPrefs(), tone: 'numbers' } });
  });

  it('keeps naming the service and the models, and greys out the on-device model', async () => {
    await settings();
    await fireEvent.press(screen.getByTestId('coach-settings-key'));
    expect(screen.getByText('Anthropic, billed to you. Only the data you allow below is sent.')).toBeTruthy();
    expect(screen.getByTestId('coach-source-device').props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(screen.getByTestId('coach-settings-model'));
    for (const name of ['Sonnet 5.5', 'Opus 5.5', 'Haiku 5.5']) expect(screen.getAllByText(name).length).toBeGreaterThan(0);
    expect(screen.getByTestId('coach-model-claude-haiku-5-5')).toBeTruthy();
  });

  it('hides the key field behind Replace once a key is saved', async () => {
    const { keys } = await settings();
    await fireEvent.press(screen.getByTestId('coach-settings-key'));
    expect(screen.queryByTestId('coach-key-input')).toBeNull();
    await fireEvent.press(screen.getByTestId('coach-key-replace'));
    await fireEvent.press(screen.getByTestId('coach-key-cancel'));
    expect(screen.queryByTestId('coach-key-input')).toBeNull();
    await fireEvent.press(screen.getByTestId('coach-key-replace'));
    const next = `${TEST_KEY}new`;
    await fireEvent.changeText(screen.getByTestId('coach-key-input'), next);
    await fireEvent.press(screen.getByTestId('coach-key-save'));
    await waitFor(() => expect(screen.queryByTestId('coach-key-input')).toBeNull());
    expect(keys.current()).toBe(next);
  });
});

describe('glossary', () => {
  it.each(['coachProfile', 'coachCorrection'] as const)('explains %s in both languages', (id) => {
    const spec = TERMS[id];
    expect(spec.category).toBe('coach');
    const keys = [spec.name, spec.body, spec.method, ...(spec.points ?? []).flatMap((point) => [point.title, point.body])];
    for (const language of ['en', 'nl'] as const) for (const key of keys) expect(translate(language, key)).not.toBe(key);
  });
});
