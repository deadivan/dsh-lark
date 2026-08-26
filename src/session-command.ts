import type { ConversationMessage } from './conversation.ts'

export type SessionCommand =
  | { kind: 'new' }
  | { kind: 'help' }

const PREFIX = '/new'

/**
 * Parse an inbound message as a `/new` session command. Returns `undefined`
 * when the text is not a session command so the regular agent turn proceeds.
 */
export function parseSessionCommand(content: string): SessionCommand | undefined {
  const trimmed = content.trim()
  if (!trimmed.toLowerCase().startsWith(PREFIX)) return undefined
  const rest = trimmed.slice(PREFIX.length)
  // `/newx` is not the command — require a boundary after the prefix.
  if (rest !== '' && !rest.startsWith(' ')) return undefined
  const argument = rest.trim()
  if (argument.toLowerCase() === 'help') return { kind: 'help' }
  // `/new <anything-else>` is invalid — use plain `/new` (treat extra args as help).
  if (argument !== '') return { kind: 'help' }
  return { kind: 'new' }
}

export function sessionNewText(): string {
  return '已开启一个新的会话（原会话保留）。之后的消息会进入新的上下文。'
}

export function sessionHelpText(): string {
  return [
    '**/new 命令用法**',
    '- `/new` — 开启一个新的会话（清理上下文，原会话保留）',
    '',
    '适合在长会话快撑满时使用：切走后旧会话的历史不会丢失。',
  ].join('\n')
}