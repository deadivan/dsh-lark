import type { LarkChannel } from '@larksuiteoapi/node-sdk'
import type { ConversationMessage } from './conversation.ts'

export interface ApprovalRequest {
  agent: { session: { id: unknown; events: readonly unknown[] } }
  signal?: { aborted?: boolean } & { addEventListener?(type: 'abort', cb: () => void, opts?: { once?: boolean }): void; removeEventListener?(type: 'abort', cb: () => void): void }
}

/** Latest still-open approval id walking the events backwards. */
function latestOpenApprovalId(events: readonly any[]): string | undefined {
  const decided = new Set<string>()
  for (const event of events) {
    if (event?.type === 'approval/decided' && typeof event.data?.id === 'string') decided.add(event.data.id)
  }
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const event = events[i]
    if (event?.type === 'approval/asked' && typeof event.data?.id === 'string' && !decided.has(event.data.id)) {
      return event.data.id
    }
  }
  return undefined
}

export interface ApprovalSender {
  ask(req: ApprovalRequest): Promise<unknown>
  onCardAction(approvalId: string, outcome: 'allowed-once' | 'rejected'): Promise<void>
}

interface PendingApproval {
  chat: ConversationMessage
  approveId: string
  resolve: (outcome: string) => void
  detachAbort: () => void
}

export function buildApprovalSender(
  channel: LarkChannel,
  chatForSession: (sessionId: string) => ConversationMessage | undefined,
  log: (message: string) => void,
  replyToFor: (chatId: string) => string | undefined,
): ApprovalSender {
  const pending = new Map<string, PendingApproval>()

  const sendCard = async (chat: ConversationMessage, body: string, approveId: string): Promise<string | undefined> => {
    const card = {
      config: { wide_screen_mode: true },
      header: { template: 'orange', title: { tag: 'plain_text', content: '⚠️ 需要你的批准' } },
      elements: [
        { tag: 'div', text: { tag: 'lark_md', content: body } },
        {
          tag: 'action',
          actions: [
            { tag: 'button', text: { tag: 'plain_text', content: '✅ 批准' }, type: 'primary', value: { action: 'approval', approvalId: approveId, outcome: 'allowed-once' } },
            { tag: 'button', text: { tag: 'plain_text', content: '❌ 拒绝' }, type: 'danger', value: { action: 'approval', approvalId: approveId, outcome: 'rejected' } },
          ],
        },
      ],
    }
    const messageId = await channel.send(chat.chatId, { card }, {
      ...(replyToFor(chat.chatId) === undefined ? {} : { replyTo: replyToFor(chat.chatId) as string }),
      replyInThread: chat.threadId !== undefined,
    })
    return messageId?.messageId as string | undefined
  }

  return {
    async ask(req) {
      if (req.signal?.aborted === true) return 'cancelled'
      const sessionId = req.agent?.session?.id
      if (typeof sessionId !== 'string') return 'unavailable'
      const chat = chatForSession(sessionId)
      if (chat === undefined) return 'unavailable'
      const approveId = latestOpenApprovalId(req.agent.session.events)
      if (approveId === undefined) return 'unavailable'
      let resolve!: (outcome: string) => void
      let detachAbort: () => void = () => undefined
      const outcome = new Promise<string>((res, rej) => {
        resolve = res
        const abort = () => { rej(new Error('approval aborted')) }
        req.signal?.addEventListener?.('abort', abort, { once: true })
        detachAbort = () => req.signal?.removeEventListener?.('abort', abort)
      })
      pending.set(approveId, { chat, approveId, resolve, detachAbort })
      const toolName = (req.agent.session.events.filter((e: any) => e?.type === 'approval/asked' && e.data?.id === approveId)[0] as any)?.data?.toolName ?? '工具'
      const reason = (req.agent.session.events.filter((e: any) => e?.type === 'approval/asked' && e.data?.id === approveId)[0] as any)?.data?.reason
      const body = [reason !== undefined ? `**${reason}**` : '', '', `工具：\`${toolName}\``].filter(Boolean).join('\n')
      try {
        await sendCard(chat, body, approveId)
      } catch (error) {
        detachAbort()
        pending.delete(approveId)
        log(`approval: card send failed: ${error instanceof Error ? error.message : String(error)}`)
        return 'unavailable'
      }
      return outcome
    },

    async onCardAction(approvalId, outcome) {
      const entry = pending.get(approvalId)
      if (entry === undefined) return
      pending.delete(approvalId)
      entry.detachAbort()
      entry.resolve(outcome)
      await channel.send(
        entry.chat.chatId,
        { markdown: outcome === 'allowed-once' ? '✅ 已批准' : '❌ 已拒绝' },
        { replyInThread: entry.chat.threadId !== undefined },
      ).catch(() => undefined)
    },
  }
}