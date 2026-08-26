import { defineDomain, domainTable } from '@deepseek-ai/dsh-storage-domain'
import type { Context } from '@deepseek-ai/cordis'
import { z } from 'zod'

/**
 * Durable per-conversation "session epoch" counter.
 *
 * The `/new` command starts a fresh conversation (a brand-new agent session)
 * without discarding the previous one. It does this by bumping a per-chat
 * epoch: the conversation key gains an `:epoch:<N>` suffix, which makes
 * `toSessionId` derive a *different* sessionId, so the next message opens a
 * new Harness session while the older session (and its context) is left
 * untouched. Persisting the epoch keeps the fresh session alive across
 * restarts instead of reverting mid-conversation.
 */
export interface ChatEpochStore {
  get(chatKey: string): Promise<number>
  /** Bump the epoch for a conversation and return the new value. */
  bump(chatKey: string): Promise<number>
}

/** In-memory store — used by tests and as a no-persistence fallback. */
export function createMemoryChatEpochStore(): ChatEpochStore {
  const state = new Map<string, number>()
  return {
    get: async key => state.get(key) ?? 0,
    bump: async key => {
      const next = (state.get(key) ?? 0) + 1
      state.set(key, next)
      return next
    },
  }
}

const chatEpochSpec = defineDomain({
  name: 'lark_chat_epoch',
  version: 1,
  tables: {
    epochs: domainTable(z.object({ epoch: z.number() })),
  },
})

/**
 * Durable store backed by the Harness storage domain. The domain name is
 * namespaced to this plugin so it never collides with other domains.
 */
export async function createDurableChatEpochStore(ctx: Context): Promise<{ store: ChatEpochStore; dispose(): Promise<void> }> {
  const storageDomain = ctx.get('storageDomain') as { open(spec: unknown): Promise<{ table(name: string): { get(key: string): Promise<{ epoch: number } | undefined>; put(key: string, value: { epoch: number }): Promise<void> }; close(): Promise<void> }> } | undefined
  if (storageDomain === undefined) {
    return { store: createMemoryChatEpochStore(), dispose: async () => undefined }
  }
  const domain = await storageDomain.open(chatEpochSpec)
  const table = domain.table('epochs')
  return {
    store: {
      get: async key => (await table.get(key))?.epoch ?? 0,
      bump: async key => {
        const next = ((await table.get(key))?.epoch ?? 0) + 1
        await table.put(key, { epoch: next })
        return next
      },
    },
    dispose: () => domain.close(),
  }
}