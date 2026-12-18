import type { ChatError, Message } from '../types'

export type ChatState = {
  messages: Message[]
  streaming: boolean
  error: ChatError | null
}

export type ChatAction =
  | { type: 'loaded'; messages: Message[] }
  | { type: 'send'; userText: string; assistantId: string; now: number }
  | { type: 'regenerate'; assistantId: string; now: number }
  | { type: 'content'; assistantId: string; text: string }
  | { type: 'error'; error: ChatError }
  | { type: 'done' }
  | { type: 'clear' }

export const initialChatState: ChatState = { messages: [], streaming: false, error: null }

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
          { id: action.assistantId, role: 'assistant', content: '', createdAt: action.now },
        ],
        streaming: true,
        error: null,
      }
    }

    case 'regenerate': {
      if (state.streaming) return state
      const last = state.messages[state.messages.length - 1]
      if (!last || last.role !== 'assistant') return state
      return {
        messages: [
          ...state.messages.slice(0, -1),
          { id: action.assistantId, role: 'assistant', content: '', createdAt: action.now },
        ],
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
      return { ...state, error: action.error }

    case 'done':
      return { ...state, streaming: false }

    case 'clear':
      return initialChatState
  }
}
