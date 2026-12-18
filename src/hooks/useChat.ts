import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import type { ChatError, Message, ModelId } from '../types'
import { streamChat } from '../api/chat'
import {
  discardConversation,
  loadApiKey,
  loadConversation,
  loadSettings,
  normalizeApiKey,
  saveApiKey,
  saveConversation,
  saveSettings,
} from '../storage/local'
import type { Settings } from '../storage/local'
import { chatReducer, initialChatState } from './chatReducer'
import type { ChatAction, ChatState } from './chatReducer'

export type UseChat = {
  messages: Message[]
  streaming: boolean
  error: ChatError | null
  settings: Settings
  hasKey: boolean
  apiKey: string | null
  restoredFromCorrupt: boolean
  dismissRestoreNotice: () => void
  send: (text: string) => void
  stop: () => void
  regenerate: (targetId: string) => void
  newConversation: () => void
  setModel: (model: ModelId) => void
  setApiKey: (key: string, remember: boolean) => void
  setRememberKey: (remember: boolean) => void
}

/** 发给模型的历史：去掉未收尾和内容为空的助手消息 */
export function toRequestHistory(messages: Message[]): Array<{ role: Message['role']; content: string }> {
  return messages
    .filter((m) => m.role === 'user' || (m.content.length > 0 && m.incomplete !== true))
    .map((m) => ({ role: m.role, content: m.content }))
}

const SAVE_INTERVAL_MS = 500

export function useChat(): UseChat {
  const [state, dispatch] = useReducer(chatReducer, initialChatState)
  const [settings, setSettings] = useState<Settings>(() => loadSettings(localStorage))
  const [key, setKey] = useState<string | null>(() => loadApiKey(localStorage, sessionStorage))
  const [restoredFromCorrupt, setRestoredFromCorrupt] = useState(false)

  // 状态的真源：dispatch 的同时同步算出下一状态，读写都不会落后于 React 的渲染时机
  const stateRef = useRef<ChatState>(initialChatState)
  const abortRef = useRef<AbortController | null>(null)
  const inFlightRef = useRef(false)
  const settingsRef = useRef<Settings>(settings)
  const keyRef = useRef<string | null>(key)
  const lastSaveAtRef = useRef(0)
  const pendingSaveRef = useRef<number | null>(null)
  const hydratedRef = useRef(false)

  settingsRef.current = settings
  keyRef.current = key

  const commit = useCallback((action: ChatAction) => {
    stateRef.current = chatReducer(stateRef.current, action)
    dispatch(action)
  }, [])

  const flushSave = useCallback(() => {
    if (!hydratedRef.current) return
    if (pendingSaveRef.current !== null) {
      clearTimeout(pendingSaveRef.current)
      pendingSaveRef.current = null
    }
    lastSaveAtRef.current = Date.now()
    saveConversation(localStorage, stateRef.current.messages)
  }, [])

  // 首次挂载：读回上次的对话
  useEffect(() => {
    const loaded = loadConversation(localStorage)
    commit({ type: 'loaded', messages: loaded.messages })
    setRestoredFromCorrupt(loaded.corrupted)
    hydratedRef.current = true
    // 半截回复在重新加载后应标成“已中断”，所以先写回一次规范化后的数据
    if (loaded.messages.length > 0) saveConversation(localStorage, stateRef.current.messages)
  }, [commit])

  // 生成中按固定间隔落盘（节流，不重置计时），而不是每个增量都往后推
  useEffect(() => {
    if (!hydratedRef.current) return
    const elapsed = Date.now() - lastSaveAtRef.current
    if (elapsed >= SAVE_INTERVAL_MS) {
      lastSaveAtRef.current = Date.now()
      saveConversation(localStorage, stateRef.current.messages)
      return
    }
    if (pendingSaveRef.current !== null) return
    pendingSaveRef.current = window.setTimeout(() => {
      pendingSaveRef.current = null
      lastSaveAtRef.current = Date.now()
      saveConversation(localStorage, stateRef.current.messages)
    }, SAVE_INTERVAL_MS - elapsed)
  }, [state.messages])

  // 刷新或关闭页面时同步落盘，别把最后一段丢掉
  useEffect(() => {
    const onHide = () => flushSave()
    window.addEventListener('pagehide', onHide)
    window.addEventListener('visibilitychange', onHide)
    return () => {
      window.removeEventListener('pagehide', onHide)
      window.removeEventListener('visibilitychange', onHide)
      flushSave()
      abortRef.current?.abort()
    }
  }, [flushSave])

  const runStream = useCallback(
    (history: Message[], assistantId: string) => {
      const apiKey = keyRef.current
      if (!apiKey) {
        inFlightRef.current = false
        commit({ type: 'error', error: { kind: 'auth', message: 'Key 无效或已过期，请到设置中检查' } })
        flushSave()
        return
      }

      abortRef.current?.abort()
      const controller = new AbortController()
      abortRef.current = controller
      inFlightRef.current = true

      void streamChat(
        { apiKey, model: settingsRef.current.model, messages: toRequestHistory(history) },
        { signal: controller.signal },
        {
          onContent: (text) => commit({ type: 'content', assistantId, text }),
          onError: (error) => {
            if (abortRef.current !== controller) return
            commit({ type: 'error', error })
            flushSave()
          },
          onDone: () => {
            // 已被新请求取代的旧流不许改动状态
            if (abortRef.current !== controller) return
            abortRef.current = null
            inFlightRef.current = false
            commit({ type: 'done' })
            flushSave()
          },
        },
      )
    },
    [commit, flushSave],
  )

  const send = useCallback(
    (text: string) => {
      if (inFlightRef.current) return
      const trimmed = text.trim()
      if (trimmed.length === 0) return
      const assistantId = crypto.randomUUID()

      commit({ type: 'send', userText: trimmed, assistantId, now: Date.now() })
      // 发送那一刻就把这一轮写进存储：刷新也不会丢掉刚问的问题
      flushSave()
      runStream(stateRef.current.messages.slice(0, -1), assistantId)
    },
    [commit, flushSave, runStream],
  )

  const stop = useCallback(() => {
    if (inFlightRef.current) abortRef.current?.abort()
  }, [])

  const regenerate = useCallback(
    (targetId: string) => {
      if (inFlightRef.current) return
      const index = stateRef.current.messages.findIndex((m) => m.id === targetId && m.role === 'assistant')
      if (index === -1) return
      const assistantId = crypto.randomUUID()

      const history = stateRef.current.messages.slice(0, index)
      commit({ type: 'regenerate', targetId, assistantId, now: Date.now() })
      flushSave()
      runStream(history, assistantId)
    },
    [commit, flushSave, runStream],
  )

  const newConversation = useCallback(() => {
    abortRef.current?.abort()
    abortRef.current = null
    inFlightRef.current = false
    commit({ type: 'clear' })
    discardConversation(localStorage)
  }, [commit])

  const setModel = useCallback((model: ModelId) => {
    setSettings((prev) => {
      const next: Settings = { ...prev, model }
      saveSettings(localStorage, next)
      return next
    })
  }, [])

  const setApiKey = useCallback((rawKey: string, remember: boolean) => {
    const normalized = normalizeApiKey(rawKey)
    if (!normalized) return
    saveApiKey(localStorage, sessionStorage, normalized, remember)
    // 以输入为准，不依赖读回（浏览器可能禁用存储）
    setKey(normalized)
    setSettings((prev) => {
      const next: Settings = { ...prev, rememberKey: remember }
      saveSettings(localStorage, next)
      return next
    })
  }, [])

  // 只切换“记住”开关：把现有 Key 重新落位
  const setRememberKey = useCallback((remember: boolean) => {
    const current = keyRef.current
    setSettings((prev) => {
      const next: Settings = { ...prev, rememberKey: remember }
      saveSettings(localStorage, next)
      return next
    })
    if (current) saveApiKey(localStorage, sessionStorage, current, remember)
  }, [])

  return {
    messages: state.messages,
    streaming: state.streaming,
    error: state.error,
    settings,
    hasKey: key !== null,
    apiKey: key,
    restoredFromCorrupt,
    dismissRestoreNotice: () => setRestoredFromCorrupt(false),
    send,
    stop,
    regenerate,
    newConversation,
    setModel,
    setApiKey,
    setRememberKey,
  }
}
