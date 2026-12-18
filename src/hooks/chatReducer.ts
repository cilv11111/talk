import type { ChatError, Message } from '../types'

export type ChatState = {
  messages: Message[]
  streaming: boolean
  error: ChatError | null
}

export type ChatAction =
  | { type: 'loaded'; messages: Message[] }
  | { type: 'send'; userText: string; assistantId: string; now: number }
  | { type: 'regenerate'; targetId: string; assistantId: string; now: number }
  | { type: 'content'; assistantId: string; text: string }
  | { type: 'error'; error: ChatError }
  | { type: 'done' }
  | { type: 'clear' }

export const initialChatState: ChatState = { messages: [], streaming: false, error: null }

function placeholder(assistantId: string, now: number): Message {
  return { id: assistantId, role: 'assistant', content: '', createdAt: now, incomplete: true }
}

/** 收尾（正常结束或出错）：丢掉落空的助手占位，不给用户留一个空白气泡。 */
function finishMessages(messages: Message[], incomplete: boolean | null): Message[] {
  const last = messages[messages.length - 1]
  if (last && last.role === 'assistant' && last.content === '') {
    return messages.slice(0, -1)
  }
  if (last && last.role === 'assistant' && incomplete !== null) {
    return [...messages.slice(0, -1), { ...last, incomplete }]
  }
  return messages
}

export function chatReducer(state: ChatState, action: ChatAction): ChatState {
  switch (action.type) {
    case 'loaded':
      return { ...state, messages: action.messages }

    case 'send': {
      const text = action.userText.trim()
      if (state.streaming || text.length === 0) return state
      return {
        messages: [
          ...state.messages,
          { id: crypto.randomUUID(), role: 'user', content: text, createdAt: action.now },
          placeholder(action.assistantId, action.now),
        ],
        streaming: true,
        error: null,
      }
    }

    case 'regenerate': {
      if (state.streaming) return state
      const index = state.messages.findIndex((m) => m.id === action.targetId && m.role === 'assistant')
      if (index === -1) return state
      return {
        messages: [...state.messages.slice(0, index), placeholder(action.assistantId, action.now)],
        streaming: true,
        error: null,
      }
    }

    case 'content': {
      const index = state.messages.findIndex((m) => m.id === action.assistantId)
      if (index === -1) return state
      const messages = state.messages.map((m) =>
        m.id === action.assistantId ? { ...m, content: m.content + action.text } : m,
      )
      return { ...state, messages }
    }

    case 'error':
      return { messages: finishMessages(state.messages, true), streaming: false, error: action.error }

    case 'done':
      return { messages: finishMessages(state.messages, false), streaming: false, error: state.error }

    case 'clear':
      return initialChatState
  }
}
