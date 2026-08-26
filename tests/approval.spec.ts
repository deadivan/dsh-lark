import { describe, expect, it, vi } from 'vitest'
import { buildApprovalSender } from '../src/approval.ts'

function fakeChannel() {
  return {
    send: vi.fn(async () => ({ messageId: 'out' })),
  }
}

const events = (askedId: string) => [
  { type: 'turn/start', data: {}, seq: 1 },
  { type: 'approval/asked', data: { id: askedId, toolName: 'bash', reason: 'sudo' }, seq: 2 },
]

describe('buildApprovalSender', () => {
  it('asks an approval for a chat it owns and sends a card with both buttons', async () => {
    const channel = fakeChannel() as any
    const chat = { chatId: 'oc_1', chatType: 'p2p' as const }
    const sender = buildApprovalSender(channel, () => chat, () => {}, () => undefined)
    const req = { agent: { session: { id: 's1', events: events('a1') } } }
    const promise = sender.ask(req)
    expect(channel.send).toHaveBeenCalledWith('oc_1', expect.objectContaining({ card: expect.objectContaining({ elements: expect.any(Array) }) }), expect.any(Object))
    const card = channel.send.mock.calls[0][1].card
    const actions = card.elements.find((el: any) => el.tag === 'action').actions
    expect(actions).toHaveLength(2)
    expect(actions[0].value).toEqual({ action: 'approval', approvalId: 'a1', outcome: 'allowed-once' })
    expect(actions[1].value).toEqual({ action: 'approval', approvalId: 'a1', outcome: 'rejected' })
    await sender.onCardAction('a1', 'allowed-once')
    await expect(promise).resolves.toBe('allowed-once')
  })

  it('returns unavailable when the session is unknown to any chat', async () => {
    const channel = fakeChannel() as any
    const sender = buildApprovalSender(channel, () => undefined, () => {}, () => undefined)
    const req = { agent: { session: { id: 's-unknown', events: events('a1') } } }
    await expect(sender.ask(req)).resolves.toBe('unavailable')
    expect(channel.send).not.toHaveBeenCalled()
  })

  it('returns unavailable when there is no open approval in the events', async () => {
    const channel = fakeChannel() as any
    const chat = { chatId: 'oc_1', chatType: 'p2p' as const }
    const sender = buildApprovalSender(channel, () => chat, () => {}, () => undefined)
    // all approvals are decided
    const req = { agent: { session: { id: 's1', events: [
      { type: 'approval/asked', data: { id: 'a1' }, seq: 1 },
      { type: 'approval/decided', data: { id: 'a1', outcome: 'allowed-once' }, seq: 2 },
    ] } } }
    await expect(sender.ask(req)).resolves.toBe('unavailable')
  })

  it('resolves rejected on the reject button', async () => {
    const channel = fakeChannel() as any
    const chat = { chatId: 'oc_1', chatType: 'p2p' as const }
    const sender = buildApprovalSender(channel, () => chat, () => {}, () => undefined)
    const req = { agent: { session: { id: 's1', events: events('a2') } } }
    const promise = sender.ask(req)
    await sender.onCardAction('a2', 'rejected')
    await expect(promise).resolves.toBe('rejected')
  })
})