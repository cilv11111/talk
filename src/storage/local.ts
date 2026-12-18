import type { Message, ModelId } from '../types'

export type Settings = { model: ModelId; rememberKey: boolean }

export const STORAGE_KEYS = {
  conversation: 'ds-chat:conversation',
  settings: 'ds-chat:settings',
  apiKey: 'ds-chat:apiKey',
} as const

export const DEFAULT_SETTINGS: Settings = { model: 'deepseek-flash', rememberKey: true }

const VERSION = 1

function read(storage: Storage, key: string): string | null {
  try {
    return storage.getItem(key)
  } catch {
    return null
  }
}

function write(storage: Storage, key: string, value: string): void {
  try {
    storage.setItem(key, value)
  } catch {
    // 配额满或隐私模式：静默失败，不影响聊天
  }
}

function remove(storage: Storage, key: string): void {
  try {
    storage.removeItem(key)
  } catch {
    // 同上
  }
}

function isMessage(value: unknown): value is Message {
  if (typeof value !== 'object' || value === null) return false
  const m = value as Record<string, unknown>
  return (
    typeof m.id === 'string' &&
    (m.role === 'user' || m.role === 'assistant') &&
    typeof m.content === 'string' &&
    typeof m.createdAt === 'number'
  )
}

export function loadConversation(storage: Storage): Message[] {
  const raw = read(storage, STORAGE_KEYS.conversation)
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw) as { version?: unknown; messages?: unknown }
    if (parsed?.version !== VERSION) return []
    if (!Array.isArray(parsed.messages)) return []
    if (!parsed.messages.every(isMessage)) return []
    return parsed.messages
  } catch {
    return []
  }
}

export function saveConversation(storage: Storage, messages: Message[]): void {
  write(storage, STORAGE_KEYS.conversation, JSON.stringify({ version: VERSION, messages }))
}

export function loadSettings(storage: Storage): Settings {
  const raw = read(storage, STORAGE_KEYS.settings)
  if (!raw) return DEFAULT_SETTINGS
  try {
    const parsed = JSON.parse(raw) as { version?: unknown; model?: unknown; rememberKey?: unknown }
    if (parsed?.version !== VERSION) return DEFAULT_SETTINGS
    const model: ModelId | null =
      parsed.model === 'deepseek-flash' || parsed.model === 'deepseek-v4-pro' ? parsed.model : null
    if (model === null || typeof parsed.rememberKey !== 'boolean') return DEFAULT_SETTINGS
    return { model, rememberKey: parsed.rememberKey }
  } catch {
    return DEFAULT_SETTINGS
  }
}

export function saveSettings(storage: Storage, settings: Settings): void {
  write(storage, STORAGE_KEYS.settings, JSON.stringify({ version: VERSION, ...settings }))
}

export function normalizeApiKey(raw: string): string {
  return raw.trim()
}

export function loadApiKey(persistent: Storage, session: Storage): string | null {
  const fromPersistent = read(persistent, STORAGE_KEYS.apiKey)
  const fromSession = read(session, STORAGE_KEYS.apiKey)
  const key = normalizeApiKey(fromPersistent ?? fromSession ?? '')
  return key.length > 0 ? key : null
}

export function saveApiKey(
  persistent: Storage,
  session: Storage,
  key: string,
  remember: boolean,
): void {
  const normalized = normalizeApiKey(key)
  if (normalized.length === 0) {
    remove(persistent, STORAGE_KEYS.apiKey)
    remove(session, STORAGE_KEYS.apiKey)
    return
  }
  if (remember) {
    write(persistent, STORAGE_KEYS.apiKey, normalized)
    remove(session, STORAGE_KEYS.apiKey)
  } else {
    write(session, STORAGE_KEYS.apiKey, normalized)
    remove(persistent, STORAGE_KEYS.apiKey)
  }
}

export function clearAll(persistent: Storage, session: Storage): void {
  try {
    persistent.clear()
  } catch {
    // 忽略
  }
  try {
    session.clear()
  } catch {
    // 忽略
  }
}
