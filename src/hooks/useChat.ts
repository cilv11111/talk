import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import type { Message, ModelId } from '../types'
import { streamChat } from '../api/chat'
import {
  DEFAULT_SETTINGS,
  loadApiKey,
  loadConversation,
  loadSettings,
  saveConversation,
} from '../storage/local'
import type { Settings } from '../storage/local'
import { chatReducer, initialChatState } from './chatReducer'

export type UseChat = {
  messages: Message[]
  streaming: boolean
  error: ReturnType<typeof chatReducer>['error']
  settings: Settings
  send: (text: string) => void
  stop: () => void
  regenerate: () => void
  newConversation: () => void
}

function activeKey(): string | null {
  return loadApiKey(localStorage, sessionStorage)
}

export function useChat(): UseChat {
  const [state, dispatch] = useReducer(chatReducer, initialChatState)
  const [settings] = useState<Settings>(() => loadSettings(localStorage))
  const [ready, setReady] = useState(false)
  const abortRef = useRef<AbortController | null>(null)
  const messagesRef = useRef<Message[]>(state.messages)
  const settingsRef = useRef<Settings>(DEFAULT_SETTINGS)

  messagesRef.current = state.messages
  settingsRef.current = settings

  // 首次挂载：读回上次的对话
  useEffect(() => {
    dispatch({ type: 'loaded', messages: loadConversation(localStorage) })
    setReady(true)
  }, [])

  // 对话变化后保存（等加载完成后再写，避免启动瞬间覆盖成空）
  useEffect(() => {
    if (!ready) return
    const timer = setTimeout(() => saveConversation(localStorage, state.messages), 300)
    return () => clearTimeout(timer)
  }, [state.messages, ready])

  useEffect(() => {
    return () => abortRef.current?.abort()
  }, [])

  const runStream = useCallback((history: Message[], assistantId: string) => {
    const key = activeKey()
    if (!key) {
      dispatch({ type: 'error', error: { kind: 'auth', message: 'Key 无效或已过期，请到设置中检查' } })
      dispatch({ type: 'done' })
      return
    }

    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller

    void streamChat(
      {
        apiKey: key,
        model: settingsRef.current.model,
        messages: history.map((m) => ({ role: m.role, content: m.content })),
      },
      { signal: controller.signal },
      {
        onContent: (text) => dispatch({ type: 'content', assistantId, text }),
        onError: (error) => dispatch({ type: 'error', error }),
        onDone: () => {
          if (abortRef.current === controller) abortRef.current = null
          dispatch({ type: 'done' })
        },
      },
    )
  }, [])

  const send = useCallback(
    (text: string) => {
      if (state.streaming) return
      const trimmed = text.trim()
      if (trimmed.length === 0) return
      const assistantId = crypto.randomUUID()
      dispatch({ type: 'send', userText: trimmed, assistantId, now: Date.now() })
      const history: Message[] = [
        ...messagesRef.current,
        { id: crypto.randomUUID(), role: 'user', content: trimmed, createdAt: Date.now() },
      ]
      runStream(history, assistantId)
    },
    [runStream, state.streaming],
  )

  const stop = useCallback(() => {
    abortRef.current?.abort()
  }, [])

  const regenerate = useCallback(() => {
    if (state.streaming) return
    const last = messagesRef.current[messagesRef.current.length - 1]
    if (!last || last.role !== 'assistant') return
    const assistantId = crypto.randomUUID()
    dispatch({ type: 'regenerate', assistantId, now: Date.now() })
    runStream(messagesRef.current.slice(0, -1), assistantId)
  }, [runStream, state.streaming])

  const newConversation = useCallback(() => {
    abortRef.current?.abort()
    dispatch({ type: 'clear' })
  }, [])

  return {
    messages: state.messages,
    streaming: state.streaming,
    error: state.error,
    settings,
    send,
    stop,
    regenerate,
    newConversation,
  }
}

export type { ModelId }
