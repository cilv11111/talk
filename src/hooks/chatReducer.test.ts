import { describe, expect, it } from 'vitest'
import { chatReducer, initialChatState } from './chatReducer'

const s0 = initialChatState

it('发送：追加用户消息和未完成的助手占位，进入 streaming', () => {
  const s = chatReducer(s0, { type: 'send', userText: '问', assistantId: 'a1', now: 10 })
  expect(s.streaming).toBe(true)
  expect(s.messages).toHaveLength(2)
  expect(s.messages[0]).toMatchObject({ role: 'user', content: '问', createdAt: 10 })
  expect(s.messages[1]).toMatchObject({
    id: 'a1',
    role: 'assistant',
    content: '',
    createdAt: 10,
    incomplete: true,
  })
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

it('done：把最后一条助手标记为完整', () => {
  let s = chatReducer(s0, { type: 'send', userText: '问', assistantId: 'a1', now: 10 })
  s = chatReducer(s, { type: 'content', assistantId: 'a1', text: '答' })
  s = chatReducer(s, { type: 'done' })
  expect(s.streaming).toBe(false)
  expect(s.messages).toHaveLength(2)
  expect(s.messages[1].incomplete).toBe(false)
})

it('done 且内容为空：丢掉该空占位，不留空气泡', () => {
  const s = chatReducer(s0, { type: 'send', userText: '问', assistantId: 'a1', now: 10 })
  const s2 = chatReducer(s, { type: 'done' })
  expect(s2.streaming).toBe(false)
  expect(s2.messages).toHaveLength(1)
  expect(s2.messages[0]).toMatchObject({ role: 'user', content: '问' })
})

it('错误：保留已生成内容，空占位被丢掉，streaming 关掉', () => {
  const s = chatReducer(s0, { type: 'send', userText: '问', assistantId: 'a1', now: 10 })
  const sErr = chatReducer(s, {
    type: 'error',
    error: { kind: 'auth', message: 'Key 无效或已过期，请到设置中检查' },
  })
  expect(sErr.error?.kind).toBe('auth')
  expect(sErr.streaming).toBe(false)
  expect(sErr.messages).toHaveLength(1)

  let withContent = chatReducer(s, { type: 'content', assistantId: 'a1', text: '半' })
  withContent = chatReducer(withContent, {
    type: 'error',
    error: { kind: 'network', message: '断' },
  })
  expect(withContent.messages).toHaveLength(2)
  expect(withContent.messages[1]).toMatchObject({ content: '半', incomplete: true })
})

it('重新生成：从指定助手处截断并新建占位', () => {
  let s = chatReducer(s0, { type: 'send', userText: '问一', assistantId: 'a1', now: 10 })
  s = chatReducer(s, { type: 'content', assistantId: 'a1', text: '答一' })
  s = chatReducer(s, { type: 'done' })
  s = chatReducer(s, { type: 'send', userText: '问二', assistantId: 'a2', now: 20 })
  s = chatReducer(s, { type: 'content', assistantId: 'a2', text: '答二' })
  s = chatReducer(s, { type: 'done' })
  expect(s.messages).toHaveLength(4)

  const s2 = chatReducer(s, { type: 'regenerate', targetId: 'a1', assistantId: 'a3', now: 30 })
  expect(s2.streaming).toBe(true)
  expect(s2.messages).toHaveLength(2)
  expect(s2.messages[0]).toMatchObject({ content: '问一' })
  expect(s2.messages[1]).toMatchObject({ id: 'a3', content: '', incomplete: true })
})

it('重新生成最新一条：再发后只剩历史 + 新占位', () => {
  let s = chatReducer(s0, { type: 'send', userText: '问一', assistantId: 'a1', now: 10 })
  s = chatReducer(s, { type: 'content', assistantId: 'a1', text: '答一' })
  s = chatReducer(s, { type: 'done' })
  s = chatReducer(s, { type: 'send', userText: '问二', assistantId: 'a2', now: 20 })
  s = chatReducer(s, { type: 'content', assistantId: 'a2', text: '答二' })
  s = chatReducer(s, { type: 'done' })
  const s2 = chatReducer(s, { type: 'regenerate', targetId: 'a2', assistantId: 'a3', now: 30 })
  expect(s2.messages).toHaveLength(4)
  expect(s2.messages[3]).toMatchObject({ id: 'a3', content: '' })
})

it('生成中 regenerate 被忽略（返回同一引用）', () => {
  const s = chatReducer(s0, { type: 'send', userText: '问', assistantId: 'a1', now: 10 })
  expect(chatReducer(s, { type: 'regenerate', targetId: 'a1', assistantId: 'a2', now: 20 })).toBe(s)
})

it('目标不存在时不能重新生成', () => {
  const s = chatReducer(s0, { type: 'loaded', messages: [{ id: 'u1', role: 'user', content: '孤', createdAt: 1 }] })
  expect(chatReducer(s, { type: 'regenerate', targetId: 'nope', assistantId: 'a2', now: 20 })).toBe(s)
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
})
