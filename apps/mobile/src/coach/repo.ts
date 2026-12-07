import {
  addCoachMemory,
  appendCoachExchange,
  deleteAllCoachData,
  deleteCoachConversation,
  deleteCoachMemory,
  listCoachConversations,
  listCoachMemory,
  listCoachMessages,
  updateCoachMemory,
  type CoachConversation,
  type CoachMemoryKind,
  type CoachMemoryNote,
  type CoachMemorySource,
  type CoachMessage,
  type CoachMessageInput,
  type SqlDriver,
} from '@openhoop/core';

export interface CoachRepo {
  conversations(): Promise<CoachConversation[]>;
  messages(conversationId: number): Promise<CoachMessage[]>;
  appendExchange(conversationId: number | null, title: string, messages: readonly CoachMessageInput[], now: number): Promise<number>;
  deleteConversation(conversationId: number): Promise<boolean>;
  memory(): Promise<CoachMemoryNote[]>;
  addMemory(text: string, source: CoachMemorySource, now: number, kind?: CoachMemoryKind): Promise<number | null>;
  updateMemory(id: number, text: string, now: number, kind?: CoachMemoryKind): Promise<boolean>;
  deleteMemory(id: number): Promise<boolean>;
  deleteAll(): Promise<void>;
}

export function sqlCoachRepo(driver: () => Promise<SqlDriver>): CoachRepo {
  return {
    conversations: async () => listCoachConversations(await driver()),
    messages: async (conversationId) => listCoachMessages(await driver(), conversationId),
    appendExchange: async (conversationId, title, messages, now) => appendCoachExchange(await driver(), conversationId, title, messages, now),
    deleteConversation: async (conversationId) => deleteCoachConversation(await driver(), conversationId),
    memory: async () => listCoachMemory(await driver()),
    addMemory: async (text, source, now, kind) => addCoachMemory(await driver(), text, source, now, kind),
    updateMemory: async (id, text, now, kind) => updateCoachMemory(await driver(), id, text, now, kind),
    deleteMemory: async (id) => deleteCoachMemory(await driver(), id),
    deleteAll: async () => deleteAllCoachData(await driver()),
  };
}
