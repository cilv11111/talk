import { describe, expect, it } from 'vitest'
import {
  DEFAULT_SETTINGS,
  STORAGE_KEYS,
  clearAll,
  discardConversation,
  loadApiKey,
  loadConversation,
  loadSettings,
  normalizeApiKey,
  saveApiKey,
  saveConversation,
  saveSettings,
} from './local'
import type { Message } from '../types'

function fakeStorage(init: Record<string, string> = {}): Storage {
  const m = new Map(Object.entries(init))
  return {
    get length() {
      return m.size
    },
    clear: () => m.clear(),
    getItem: (k) => (m.has(k) ? m.get(k)! : null),
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => void m.set(k, v),
  }
}

const msg = (content: string): Message => ({ id: 'id-' + content, role: 'user', content, createdAt: 1 })

describe('loadConversation', () => {
  it('保存后可原样读回', () => {
    const s = fakeStorage()
    saveConversation(s, [msg('甲'), msg('乙')])
    expect(loadConversation(s)).toEqual({ messages: [msg('甲'), msg('乙')], corrupted: false })
  })

  it('数据损坏时返回空数组并标记 corrupt，而不是抛错', () => {
    const s = fakeStorage({ [STORAGE_KEYS.conversation]: '{not json' })
    const result = loadConversation(s)
    expect(result.messages).toEqual([])
    expect(result.corrupted).toBe(true)
  })

  it('版本不符时丢弃旧数据并标记 corrupt', () => {
    const s = fakeStorage({
      [STORAGE_KEYS.conversation]: JSON.stringify({ version: 0, messages: [msg('旧')] }),
    })
    expect(loadConversation(s)).toEqual({ messages: [], corrupted: true })
  })

  it('没有数据时不算 corrupt', () => {
    expect(loadConversation(fakeStorage())).toEqual({ messages: [], corrupted: false })
  })

  it('读回时把生成中的助手标为中断，而不是当作完整回复', () => {
    const s = fakeStorage({
      [STORAGE_KEYS.conversation]: JSON.stringify({
        version: 1,
        messages: [{ id: 'a', role: 'assistant', content: '半截', createdAt: 1, incomplete: true }],
      }),
    })
    expect(loadConversation(s).messages[0].incomplete).toBe(true)
  })

  it('discardConversation 只删对话键', () => {
    const s = fakeStorage({ [STORAGE_KEYS.conversation]: '{}', [STORAGE_KEYS.settings]: 'x' })
    discardConversation(s)
    expect(s.getItem(STORAGE_KEYS.conversation)).toBeNull()
    expect(s.getItem(STORAGE_KEYS.settings)).toBe('x')
  })
})

describe('loadSettings / saveSettings', () => {
  it('设置缺失或损坏时回落到默认值', () => {
    expect(loadSettings(fakeStorage())).toEqual(DEFAULT_SETTINGS)
    expect(loadSettings(fakeStorage({ [STORAGE_KEYS.settings]: 'x' }))).toEqual(DEFAULT_SETTINGS)
    expect(
      loadSettings(fakeStorage({ [STORAGE_KEYS.settings]: JSON.stringify({ version: 1, model: '怪' }) })),
    ).toEqual(DEFAULT_SETTINGS)
  })

  it('设置往返', () => {
    const s = fakeStorage()
    saveSettings(s, { model: 'deepseek-v4-pro', rememberKey: false })
    expect(loadSettings(s)).toEqual({ model: 'deepseek-v4-pro', rememberKey: false })
  })
})

describe('API Key', () => {
  it('粘贴的 Key 去掉前后空白和换行', () => {
    expect(normalizeApiKey('  sk-abc\n')).toBe('sk-abc')
  })

  it('记住 Key → 存 persistent，session 里清掉', () => {
    const p = fakeStorage()
    const sess = fakeStorage({ [STORAGE_KEYS.apiKey]: '旧' })
    saveApiKey(p, sess, '  sk-new \n', true)
    expect(p.getItem(STORAGE_KEYS.apiKey)).toBe('sk-new')
    expect(sess.getItem(STORAGE_KEYS.apiKey)).toBeNull()
  })

  it('不记住 Key → 只存 session，persistent 里清掉', () => {
    const p = fakeStorage({ [STORAGE_KEYS.apiKey]: '旧' })
    const sess = fakeStorage()
    saveApiKey(p, sess, 'sk-temp', false)
    expect(sess.getItem(STORAGE_KEYS.apiKey)).toBe('sk-temp')
    expect(p.getItem(STORAGE_KEYS.apiKey)).toBeNull()
  })

  it('读取时 persistent 优先，Key 为空视为没有', () => {
    expect(loadApiKey(fakeStorage({ [STORAGE_KEYS.apiKey]: 'p' }), fakeStorage())).toBe('p')
    expect(loadApiKey(fakeStorage(), fakeStorage({ [STORAGE_KEYS.apiKey]: 's' }))).toBe('s')
    expect(loadApiKey(fakeStorage(), fakeStorage())).toBeNull()
    expect(loadApiKey(fakeStorage({ [STORAGE_KEYS.apiKey]: '   ' }), fakeStorage())).toBeNull()
  })
})

describe('clearAll', () => {
  it('只清 ds-chat: 前缀的键，不动同源的其它数据', () => {
    const p = fakeStorage({ a: '1', [STORAGE_KEYS.conversation]: '{}' })
    const sess = fakeStorage({ b: '2', [STORAGE_KEYS.apiKey]: 'k' })
    clearAll(p, sess)
    expect(p.getItem('a')).toBe('1')
    expect(sess.getItem('b')).toBe('2')
    expect(p.getItem(STORAGE_KEYS.conversation)).toBeNull()
    expect(sess.getItem(STORAGE_KEYS.apiKey)).toBeNull()
  })
})

describe('fakeStorage 自身', () => {
  it('key(i) 与 length 一致', () => {
    const s = fakeStorage({ a: '1', b: '2' })
    expect(s.length).toBe(2)
    expect(s.key(0)).toBe('a')
    expect(s.key(1)).toBe('b')
    expect(s.key(2)).toBeNull()
  })
})
