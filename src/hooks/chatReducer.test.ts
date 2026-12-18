import { describe, expect, it } from 'vitest'
import { chatReducer, initialChatState } from './chatReducer'

const s0 = initialChatState

it('发送：追加用户消息和空的助手占位，进入 streaming', () => {
  const s = chatReducer(s0, { type: 'send', userText: '问', assistantId: 'a1', now: 10 })
  expect(s.streaming).toBe(true)
  expect(s.messages).toHaveLength(2)
  expect(s.messages[0]).toMatchObject({ role: 'user', content: '问', createdAt: 10 })
  expect(s.messages[1]).toMatchObject({ id: 'a1', role: 'assistant', content: '', createdAt: 10 })
})

it('生成中再发送被忽略（返回同一引用）', () => {
  const s = chatReducer(s0, { type: 'send', userText: '问', assistantId: 'a1', now: 10 })
  expect(chatReducer(s, { type: 'send', userText: '又问', assistantId: 'a2', now: 11 })).toBe(s)
})

it('空白输入被忽略（返回同一引用）', () => {
  const s = chatReducer(s0, { type: 'send', userText: '   ', assistantId: 'a1', now: 10 })
  expect(s).toBe(s0)
})

it('content 只追加到指定助手消息', () => {
  const s = chatReducer(s0, { type: 'send', userText: '问', assistantId: 'a1', now: 10 })
  const s2 = chatReducer(chatReducer(s, { type: 'content', assistantId: 'a1', text: '你' }), {
    type: 'content',
    assistantId: 'a1',
    text: '好',
  })
  expect(s2.messages[1].content).toBe('你好')
  expect(chatReducer(s2, { type: 'content', assistantId: 'nope', text: '!' })).toBe(s2)
})

it('错误与结束：错误保留、streaming 关掉', () => {
  const s = chatReducer(s0, { type: 'send', userText: '问', assistantId: 'a1', now: 10 })
  const s2 = chatReducer(s, {
    type: 'error',
    error: { kind: 'auth', message: 'Key 无效或已过期，请到设置中检查' },
  })
  expect(s2.error?.kind).toBe('auth')
  expect(s2.messages).toHaveLength(2)
  expect(chatReducer(s2, { type: 'done' }).streaming).toBe(false)
})

it('重新生成：去掉最后一条助手消息并新建占位', () => {
  let s = chatReducer(s0, { type: 'send', userText: '问', assistantId: 'a1', now: 10 })
  s = chatReducer(s, { type: 'content', assistantId: 'a1', text: '答' })
  s = chatReducer(s, { type: 'done' })
  s = chatReducer(s, { type: 'regenerate', assistantId: 'a2', now: 20 })
  expect(s.streaming).toBe(true)
  expect(s.messages).toHaveLength(2)
  expect(s.messages[1]).toMatchObject({ id: 'a2', role: 'assistant', content: '' })
  expect(s.messages[0]).toMatchObject({ role: 'user', content: '问' })
})

it('生成中 regenerate 被忽略（返回同一引用）', () => {
  const s = chatReducer(s0, { type: 'send', userText: '问', assistantId: 'a1', now: 10 })
  expect(chatReducer(s, { type: 'regenerate', assistantId: 'a2', now: 20 })).toBe(s)
})

it('最后一条不是助手消息时不能重新生成', () => {
  const s = chatReducer(s0, { type: 'loaded', messages: [{ id: 'u1', role: 'user', content: '孤', createdAt: 1 }] })
  expect(chatReducer(s, { type: 'regenerate', assistantId: 'a2', now: 20 })).toBe(s)
})

it('loaded 替换消息', () => {
  const msgs = [{ id: 'u1', role: 'user' as const, content: '旧', createdAt: 1 }]
  const s = chatReducer(s0, { type: 'loaded', messages: msgs })
  expect(s.messages).toEqual(msgs)
})

it('清空', () => {
  const s = chatReducer(s0, { type: 'send', userText: '问', assistantId: 'a1', now: 10 })
  expect(chatReducer(s, { type: 'clear' })).toEqual(initialChatState)
})

describe('chatReducer 的额外约束', () => {
  it('send 时用户文本被 trim', () => {
    const s = chatReducer(s0, { type: 'send', userText: '  问  ', assistantId: 'a1', now: 10 })
    expect(s.messages[0].content).toBe('问')
  })
  it('error 不会清掉已有内容', () => {
    let s = chatReducer(s0, { type: 'send', userText: '问', assistantId: 'a1', now: 10 })
    s = chatReducer(s, { type: 'content', assistantId: 'a1', text: '半' })
    const s2 = chatReducer(s, { type: 'error', error: { kind: 'network', message: '断' } })
    expect(s2.messages[1].content).toBe('半')
  })
})
