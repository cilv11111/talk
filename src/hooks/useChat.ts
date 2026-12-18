import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import type { ChatError, Message, ModelId } from '../types'
import { streamChat } from '../api/chat'
import { loadApiKey, loadConversation, loadSettings, saveApiKey, saveConversation, saveSettings } from '../storage/local'
import type { Settings } from '../storage/local'
import { chatReducer, initialChatState } from './chatReducer'

export type UseChat = {
  messages: Message[]
  streaming: boolean
  error: ChatError | null
  settings: Settings
  hasKey: boolean
  apiKey: string | null
  send: (text: string) => void
  stop: () => void
  regenerate: () => void
  newConversation: () => void
  setModel: (model: ModelId) => void
  setApiKey: (key: string, remember: boolean) => void
}

export function useChat(): UseChat {
  const [state, dispatch] = useReducer(chatReducer, initialChatState)
  const [settings, setSettings] = useState<Settings>(() => loadSettings(localStorage))
  const [key, setKey] = useState<string | null>(() => loadApiKey(localStorage, sessionStorage))
  const [ready, setReady] = useState(false)
  const abortRef = useRef<AbortController | null>(null)
  const messagesRef = useRef<Message[]>(state.messages)
  const settingsRef = useRef<Settings>(settings)
  const keyRef = useRef<string | null>(key)

  messagesRef.current = state.messages
  settingsRef.current = settings
  keyRef.current = key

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
    const apiKey = keyRef.current
    if (!apiKey) {
      dispatch({ type: 'error', error: { kind: 'auth', message: 'Key 无效或已过期，请到设置中检查' } })
      dispatch({ type: 'done' })
      return
    }

    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller

    void streamChat(
      {
        apiKey,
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

  const setModel = useCallback((model: ModelId) => {
    setSettings((prev) => {
      const next: Settings = { ...prev, model }
      saveSettings(localStorage, next)
      return next
    })
  }, [])

  const setApiKey = useCallback((nextKey: string, remember: boolean) => {
    saveApiKey(localStorage, sessionStorage, nextKey, remember)
    setKey(loadApiKey(localStorage, sessionStorage))
    setSettings((prev) => {
      const next: Settings = { ...prev, rememberKey: remember }
      saveSettings(localStorage, next)
      return next
    })
  }, [])

  return {
    messages: state.messages,
    streaming: state.streaming,
    error: state.error,
    settings,
    hasKey: key !== null,
    apiKey: key,
    send,
    stop,
    regenerate,
    newConversation,
    setModel,
    setApiKey,
  }
}
