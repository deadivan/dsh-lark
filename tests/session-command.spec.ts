import { describe, expect, it } from 'vitest'
import { parseSessionCommand, sessionHelpText, sessionNewText } from '../src/session-command.ts'
import { createMemoryChatEpochStore } from '../src/session-epoch.ts'
import { conversationEpochKey, conversationKey } from '../src/conversation.ts'

describe('parseSessionCommand', () => {
  it('parses bare /new', () => {
    expect(parseSessionCommand('/new')).toEqual({ kind: 'new' })
    expect(parseSessionCommand('  /new  ')).toEqual({ kind: 'new' })
    expect(parseSessionCommand('/new help')).toEqual({ kind: 'help' })
  })

  it('is case-insensitive on the prefix', () => {
    expect(parseSessionCommand('/NEW')).toEqual({ kind: 'new' })
  })

  it('rejects lookalikes and non-commands', () => {
    expect(parseSessionCommand('/newx')).toBeUndefined()
    expect(parseSessionCommand('/new/')).toBeUndefined()
    expect(parseSessionCommand('hello world')).toBeUndefined()
    expect(parseSessionCommand('/workspace')).toBeUndefined()
  })

  it('emits sensible help and success texts', () => {
    expect(sessionNewText()).toContain('新')
    expect(sessionHelpText()).toContain('/new')
  })
})

describe('conversationEpochKey', () => {
  it('keeps the original key when epoch is 0 (upgrade-safe)', () => {
    const msg = { chatId: 'oc_1', chatType: 'p2p' as const }
    expect(conversationEpochKey(msg, 0)).toBe(conversationKey(msg))
  })

  it('diverges the key when epoch is non-zero, and per epoch', () => {
    const msg = { chatId: 'oc_1', chatType: 'p2p' as const }
    const e1 = conversationEpochKey(msg, 1)
    const e2 = conversationEpochKey(msg, 2)
    expect(e1).not.toBe(conversationKey(msg))
    expect(e2).not.toBe(e1)
    expect(e1).toContain(':epoch:1')
    expect(e2).toContain(':epoch:2')
  })

  it('composes with a workspace-scoped base', () => {
    const msg = { chatId: 'oc_1', chatType: 'p2p' as const }
    const key = conversationEpochKey(msg, 2, '/srv/aero')
    expect(key).toContain(':workspace:/srv/aero')
    expect(key).toContain(':epoch:2')
  })
})

describe('createMemoryChatEpochStore', () => {
  it('starts at 0 and bumps monotonically', async () => {
    const store = createMemoryChatEpochStore()
    expect(await store.get('chat:oc_1')).toBe(0)
    expect(await store.bump('chat:oc_1')).toBe(1)
    expect(await store.bump('chat:oc_1')).toBe(2)
    expect(await store.get('chat:oc_1')).toBe(2)
    // different chat is independent
    expect(await store.get('chat:oc_2')).toBe(0)
    expect(await store.bump('chat:oc_2')).toBe(1)
  })
})