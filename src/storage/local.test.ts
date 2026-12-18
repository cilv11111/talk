import { describe, expect, it } from 'vitest'
import {
  DEFAULT_SETTINGS,
  STORAGE_KEYS,
  clearAll,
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

it('对话保存后可原样读回', () => {
  const s = fakeStorage()
  saveConversation(s, [msg('甲'), msg('乙')])
  expect(loadConversation(s)).toEqual([msg('甲'), msg('乙')])
})

it('数据损坏时返回空数组而不是抛错', () => {
  const s = fakeStorage({ [STORAGE_KEYS.conversation]: '{not json' })
  expect(loadConversation(s)).toEqual([])
})

it('版本不符时丢弃旧数据', () => {
  const s = fakeStorage({
    [STORAGE_KEYS.conversation]: JSON.stringify({ version: 0, messages: [msg('旧')] }),
  })
  expect(loadConversation(s)).toEqual([])
})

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

it('清除会同时清两个 Storage', () => {
  const p = fakeStorage({ a: '1' })
  const sess = fakeStorage({ b: '2' })
  clearAll(p, sess)
  expect(p.length).toBe(0)
  expect(sess.length).toBe(0)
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
