import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  COACH_LIMITS,
  COACH_MEMORY_LIMITS,
  CoachInputError,
  addCoachMemory,
  appendCoachExchange,
  deleteAllCoachData,
  deleteCoachConversation,
  deleteCoachMemory,
  exportCsv,
  isCoachMemoryKind,
  listCoachConversations,
  listCoachMemory,
  listCoachMessages,
  openStore,
  updateCoachMemory,
} from '../src/index';
import type { CoachMemoryKind, Store } from '../src/index';
import { MIGRATIONS, SCHEMA_VERSION } from '../src/store/migrations';
import { openStrictDriver } from './strictDriver';

describe('coach storage', () => {
  let store: Store;
  beforeEach(async () => {
    store = await openStore(openStrictDriver());
  });
  afterEach(async () => {
    await store.driver.close();
  });

  it('creates a conversation with its first exchange and appends later ones', async () => {
    const id = await appendCoachExchange(
      store.driver,
      null,
      '  Why is my   HRV low?  ',
      [
        { role: 'user', text: 'Why is my HRV low?', chips: '[]' },
        { role: 'coach', text: 'Your HRV is 41 ms.', chips: '[{"metric":"hrv","day":"2026-11-24"}]' },
      ],
      1_000,
    );
    await appendCoachExchange(store.driver, id, 'ignored', [{ role: 'user', text: 'And sleep?', chips: '[]' }], 2_000);

    const conversations = await listCoachConversations(store.driver);
    expect(conversations).toEqual([{ id, title: 'Why is my HRV low?', createdAt: 1_000, updatedAt: 2_000, messageCount: 3 }]);
    const messages = await listCoachMessages(store.driver, id);
    expect(messages.map((m) => [m.role, m.text])).toEqual([
      ['user', 'Why is my HRV low?'],
      ['coach', 'Your HRV is 41 ms.'],
      ['user', 'And sleep?'],
    ]);
    expect(messages[1]?.chips).toBe('[{"metric":"hrv","day":"2026-11-24"}]');
  });

  it('rejects empty or oversized messages and unknown conversations without writing anything', async () => {
    await expect(appendCoachExchange(store.driver, null, 't', [{ role: 'user', text: '   ', chips: '[]' }], 1)).rejects.toThrow(CoachInputError);
    const long = 'x'.repeat(COACH_LIMITS.messageLength + 1);
    await expect(appendCoachExchange(store.driver, null, 't', [{ role: 'user', text: long, chips: '[]' }], 1)).rejects.toThrow(CoachInputError);
    await expect(appendCoachExchange(store.driver, 99, 't', [{ role: 'user', text: 'hi', chips: '[]' }], 1)).rejects.toThrow(CoachInputError);
    expect(await listCoachConversations(store.driver)).toEqual([]);
  });

  it('deletes one conversation with its messages', async () => {
    const keep = await appendCoachExchange(store.driver, null, 'keep', [{ role: 'user', text: 'a', chips: '[]' }], 1);
    const drop = await appendCoachExchange(store.driver, null, 'drop', [{ role: 'user', text: 'b', chips: '[]' }], 2);
    expect(await deleteCoachConversation(store.driver, drop)).toBe(true);
    expect(await deleteCoachConversation(store.driver, drop)).toBe(false);
    expect((await listCoachConversations(store.driver)).map((c) => c.id)).toEqual([keep]);
    expect(await listCoachMessages(store.driver, drop)).toEqual([]);
  });

  it('adds, edits and deletes memory notes within the limits', async () => {
    const id = await addCoachMemory(store.driver, ' I train on Tuesdays ', 'coach', 5);
    expect(id).not.toBeNull();
    if (id === null) return;
    expect(await updateCoachMemory(store.driver, id, 'I train on Tuesdays and Fridays', 6)).toBe(true);
    expect(await listCoachMemory(store.driver)).toEqual([{ id, text: 'I train on Tuesdays and Fridays', source: 'user', kind: 'note', createdAt: 5, updatedAt: 6 }]);
    await expect(addCoachMemory(store.driver, 'y'.repeat(COACH_LIMITS.memoryLength + 1), 'user', 7)).rejects.toThrow(CoachInputError);
    expect(await deleteCoachMemory(store.driver, id)).toBe(true);
    expect(await listCoachMemory(store.driver)).toEqual([]);
  });

  it('stops adding notes at the cap', async () => {
    for (let i = 0; i < COACH_LIMITS.memoryNotes; i++) await addCoachMemory(store.driver, `note ${i}`, 'user', i);
    expect(await addCoachMemory(store.driver, 'one too many', 'user', 999)).toBeNull();
    expect(await listCoachMemory(store.driver)).toHaveLength(COACH_LIMITS.memoryNotes);
  });

  it('stores the kind of each item and keeps it on edit', async () => {
    const note = await addCoachMemory(store.driver, 'Trains on Tuesdays', 'coach', 10);
    const profile = await addCoachMemory(store.driver, 'Training for a 10 km run', 'user', 11, 'profile');
    const avoid = await addCoachMemory(store.driver, 'No weight talk', 'user', 12, 'avoid');
    const correction = await addCoachMemory(store.driver, 'Rest day is Sunday, not Monday', 'coach', 13, 'correction');
    if (correction === null) throw new Error('correction not saved');
    expect(await updateCoachMemory(store.driver, correction, 'Rest day is Sunday', 14)).toBe(true);
    expect((await listCoachMemory(store.driver)).map((m) => [m.id, m.kind, m.text])).toEqual([
      [note, 'note', 'Trains on Tuesdays'],
      [profile, 'profile', 'Training for a 10 km run'],
      [avoid, 'avoid', 'No weight talk'],
      [correction, 'correction', 'Rest day is Sunday'],
    ]);
  });

  it('moves an item to another kind, keeping its date, unless that list is full', async () => {
    const id = await addCoachMemory(store.driver, 'Running', 'coach', 5);
    if (id === null) throw new Error('note not saved');
    expect(await updateCoachMemory(store.driver, id, 'Running uphill', 6, 'avoid')).toBe(true);
    expect(await listCoachMemory(store.driver)).toEqual([{ id, text: 'Running uphill', source: 'user', kind: 'avoid', createdAt: 5, updatedAt: 6 }]);
    for (let i = 0; i < COACH_MEMORY_LIMITS.profile; i++) await addCoachMemory(store.driver, `profile ${i}`, 'user', i, 'profile');
    expect(await updateCoachMemory(store.driver, id, 'Running uphill', 7, 'profile')).toBe(false);
    expect((await listCoachMemory(store.driver))[0]).toMatchObject({ id, kind: 'avoid', updatedAt: 6 });
    expect(await updateCoachMemory(store.driver, 9_999, 'nothing', 8, 'note')).toBe(false);
    const kind: string = 'secret';
    await expect(updateCoachMemory(store.driver, id, 'x', 9, kind as CoachMemoryKind)).rejects.toThrow(CoachInputError);
  });

  it('rejects an unknown kind at the boundary', async () => {
    const kind: string = 'secret';
    await expect(addCoachMemory(store.driver, 'x', 'user', 1, kind as CoachMemoryKind)).rejects.toThrow(CoachInputError);
    expect(isCoachMemoryKind('note')).toBe(true);
    expect(isCoachMemoryKind('profile')).toBe(true);
    expect(isCoachMemoryKind('secret')).toBe(false);
    expect(isCoachMemoryKind(3)).toBe(false);
    expect(await listCoachMemory(store.driver)).toEqual([]);
    await expect(store.driver.run("INSERT INTO coach_memory (text, source, created_at, updated_at, kind) VALUES ('x', 'user', 1, 1, 'secret')")).rejects.toThrow();
  });

  it('counts the limit per kind', async () => {
    expect(COACH_MEMORY_LIMITS).toEqual({ note: 50, correction: 50, profile: 20, avoid: 20 });
    for (let i = 0; i < COACH_MEMORY_LIMITS.profile; i++) await addCoachMemory(store.driver, `profile ${i}`, 'user', i, 'profile');
    expect(await addCoachMemory(store.driver, 'profile extra', 'user', 99, 'profile')).toBeNull();
    expect(await addCoachMemory(store.driver, 'avoid one', 'user', 99, 'avoid')).not.toBeNull();
    expect(await addCoachMemory(store.driver, 'a note', 'user', 99)).not.toBeNull();
    for (let i = 0; i < COACH_MEMORY_LIMITS.correction; i++) await addCoachMemory(store.driver, `correction ${i}`, 'coach', i, 'correction');
    expect(await addCoachMemory(store.driver, 'correction extra', 'coach', 99, 'correction')).toBeNull();
    expect(await addCoachMemory(store.driver, 'another note', 'user', 99, 'note')).not.toBeNull();
  });

  it('migration 20 keeps existing memory as notes with their dates', async () => {
    const raw = openStrictDriver();
    for (const script of MIGRATIONS.slice(0, 19)) await raw.exec(script);
    await raw.exec('PRAGMA user_version = 19');
    await raw.exec("INSERT INTO coach_memory (text, source, created_at, updated_at) VALUES ('Trains on Tuesdays', 'coach', 100, 200)");
    const migrated = await openStore(raw);
    expect(await listCoachMemory(migrated.driver)).toEqual([{ id: 1, text: 'Trains on Tuesdays', source: 'coach', kind: 'note', createdAt: 100, updatedAt: 200 }]);
    expect(await raw.all('PRAGMA user_version')).toEqual([{ user_version: SCHEMA_VERSION }]);
    await raw.close();
  });

  it('exports the coach tables and deletes all coach data', async () => {
    const id = await appendCoachExchange(store.driver, null, 'title, with comma', [{ role: 'user', text: 'hello "coach"', chips: '[]' }], 1);
    await addCoachMemory(store.driver, 'note', 'user', 1);
    expect(await exportCsv(store, 'coach_conversations')).toContain(`${id},"title, with comma",1,1`);
    expect(await exportCsv(store, 'coach_messages')).toContain('"hello ""coach"""');
    expect(await exportCsv(store, 'coach_memory')).toContain(',note,user,1,1,note');

    await deleteAllCoachData(store.driver);
    expect(await listCoachConversations(store.driver)).toEqual([]);
    expect(await listCoachMemory(store.driver)).toEqual([]);
    expect(await exportCsv(store, 'coach_messages')).toBe('id,conversation_id,role,text,chips,created_at\r\n');
  });
});
