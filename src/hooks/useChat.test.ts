// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { useChat } from './useChat'
import { STORAGE_KEYS, loadConversation } from '../storage/local'

const sse = (chunks: string[]) => {
  const enc = new TextEncoder()
  return new ReadableStream<Uint8Array>({
    start(c) {
      for (const chunk of chunks) c.enqueue(enc.encode(chunk))
      c.close()
    },
  })
}

const delta = (text: string) => `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`
const END = 'data: [DONE]\n\n'

function okResponse(chunks: string[]) {
  return new Response(sse(chunks), { status: 200 })
}

function pendingResponse(): { promise: Promise<Response>; release: (chunks: string[]) => void } {
  let release!: (chunks: string[]) => void
  const promise = new Promise<Response>((resolve) => {
    release = (chunks) => resolve(okResponse(chunks))
  })
  return { promise, release }
}

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  vi.stubGlobal('fetch', vi.fn())
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function fetchMock() {
  return globalThis.fetch as unknown as ReturnType<typeof vi.fn>
}

/** 渲染 hook 并已配置好一个 Key（否则请求根本不会发出） */
function renderChatWithKey() {
  const hook = renderHook(() => useChat())
  act(() => {
    hook.result.current.setApiKey('sk-test', true)
  })
  return hook
}

describe('send 的同步持久化', () => {
  it('发送当下就把用户消息与占位写入存储（不等 300ms）', async () => {
    const pending = pendingResponse()
    fetchMock().mockReturnValue(pending.promise)
    const { result } = renderChatWithKey()

    act(() => {
      result.current.send('问')
    })

    const saved = loadConversation(localStorage)
    expect(saved.messages).toHaveLength(2)
    expect(saved.messages[0]).toMatchObject({ role: 'user', content: '问' })
    expect(saved.messages[1]).toMatchObject({ role: 'assistant', content: '', incomplete: true })

    pending.release([END])
    await new Promise((r) => setTimeout(r, 0))
  })

  it('生成中频繁增量不会把待写定时器一直重置掉（节流后能落盘）', async () => {
    const pending = pendingResponse()
    fetchMock().mockReturnValue(pending.promise)
    const { result } = renderChatWithKey()

    act(() => {
      result.current.send('问')
    })
    pending.release([delta('一'), delta('二'), delta('三'), END])
    await new Promise((r) => setTimeout(r, 0))
    await act(async () => {
      await new Promise((r) => setTimeout(r, 400))
    })

    const saved = loadConversation(localStorage)
    expect(saved.messages[1].content).toBe('一二三')
  })
})

describe('新对话', () => {
  it('立刻清掉存储，而不是等下一次延迟写', async () => {
    const pending = pendingResponse()
    fetchMock().mockReturnValue(pending.promise)
    const { result } = renderChatWithKey()

    act(() => {
      result.current.send('问')
    })
    expect(loadConversation(localStorage).messages).toHaveLength(2)

    act(() => {
      result.current.newConversation()
    })
    expect(localStorage.getItem(STORAGE_KEYS.conversation)).toBeNull()
    expect(result.current.messages).toHaveLength(0)

    pending.release([END])
    await new Promise((r) => setTimeout(r, 0))
  })
})

describe('并发保护', () => {
  it('生成中再次 send 不发起第二个请求', async () => {
    const pending = pendingResponse()
    fetchMock().mockReturnValue(pending.promise)
    const { result } = renderChatWithKey()

    act(() => {
      result.current.send('一')
      result.current.send('二')
    })
    expect(fetchMock()).toHaveBeenCalledTimes(1)
    expect(result.current.messages).toHaveLength(2)

    pending.release([END])
    await new Promise((r) => setTimeout(r, 0))
  })

  it('一次请求结束后可以继续发送', async () => {
    fetchMock().mockResolvedValue(okResponse([delta('答'), END]))
    const { result } = renderChatWithKey()

    await act(async () => {
      result.current.send('一')
      await new Promise((r) => setTimeout(r, 0))
    })
    expect(result.current.streaming).toBe(false)

    await act(async () => {
      result.current.send('二')
      await new Promise((r) => setTimeout(r, 0))
    })
    expect(fetchMock()).toHaveBeenCalledTimes(2)
  })
})

describe('模型', () => {
  it('切换模型后下一次请求使用新模型', async () => {
    fetchMock().mockResolvedValue(okResponse([END]))
    const { result } = renderChatWithKey()

    act(() => {
      result.current.setModel('deepseek-v4-pro')
    })
    await act(async () => {
      result.current.send('问')
      await new Promise((r) => setTimeout(r, 0))
    })

    const init = fetchMock().mock.calls[0][1] as RequestInit
    expect(JSON.parse(String(init.body)).model).toBe('deepseek-v4-pro')
  })
})

describe('重新生成', () => {
  it('指向较早的回复时，只截断到那条，不删掉更晚的对话', async () => {
    fetchMock().mockResolvedValue(okResponse([delta('答一'), END]))
    const { result } = renderChatWithKey()

    await act(async () => {
      result.current.send('问一')
      await new Promise((r) => setTimeout(r, 0))
    })
    const firstAssistant = result.current.messages[1].id

    fetchMock().mockResolvedValue(okResponse([delta('答二'), END]))
    await act(async () => {
      result.current.send('问二')
      await new Promise((r) => setTimeout(r, 0))
    })
    expect(result.current.messages).toHaveLength(4)

    fetchMock().mockResolvedValue(okResponse([delta('新答一'), END]))
    await act(async () => {
      result.current.regenerate(firstAssistant)
      await new Promise((r) => setTimeout(r, 0))
    })

    expect(result.current.messages).toHaveLength(2)
    expect(result.current.messages[0].content).toBe('问一')
    expect(result.current.messages[1].content).toBe('新答一')

    const init = fetchMock().mock.calls[2][1] as RequestInit
    const sent = JSON.parse(String(init.body)).messages as Array<{ role: string; content: string }>
    expect(sent).toEqual([{ role: 'user', content: '问一' }])
  })
})

describe('请求历史', () => {
  it('空内容的助手消息不会作为历史发给模型', async () => {
    fetchMock().mockResolvedValue(new Response('{"error":{"message":"x"}}', { status: 401 }))
    const { result } = renderChatWithKey()

    await act(async () => {
      result.current.send('问')
      await new Promise((r) => setTimeout(r, 0))
    })
    expect(result.current.error?.kind).toBe('auth')
    expect(result.current.messages).toHaveLength(1)

    fetchMock().mockResolvedValue(okResponse([delta('答'), END]))
    await act(async () => {
      result.current.send('又问')
      await new Promise((r) => setTimeout(r, 0))
    })
    const init = fetchMock().mock.calls[1][1] as RequestInit
    const sent = JSON.parse(String(init.body)).messages as Array<{ role: string; content: string }>
    expect(sent).toEqual([
      { role: 'user', content: '问' },
      { role: 'user', content: '又问' },
    ])
  })
})

describe('刷新/关闭页面', () => {
  it('pagehide 时把当前内容同步落盘', async () => {
    const pending = pendingResponse()
    fetchMock().mockReturnValue(pending.promise)
    const { result } = renderChatWithKey()

    act(() => {
      result.current.send('问')
    })
    pending.release([delta('还没保存的半句')])
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0))
    })

    act(() => {
      window.dispatchEvent(new Event('pagehide'))
    })
    expect(loadConversation(localStorage).messages[1].content).toBe('还没保存的半句')

    pending.release([END])
  })
})

describe('Key', () => {
  it('保存 Key 后即视为已配置，不依赖读回成功', async () => {
    const { result } = renderHook(() => useChat())
    expect(result.current.hasKey).toBe(false)
    act(() => {
      result.current.setApiKey('sk-abc', true)
    })
    expect(result.current.hasKey).toBe(true)
    expect(result.current.apiKey).toBe('sk-abc')
  })

  it('存储被禁用时仍然能开始聊天（以输入为准）', () => {
    const broken = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
      removeItem: () => {},
      clear: () => {},
      key: () => null,
      length: 0,
    } as unknown as Storage
    const originals = { local: window.localStorage, session: window.sessionStorage }
    Object.defineProperty(window, 'localStorage', { value: broken, configurable: true })
    Object.defineProperty(window, 'sessionStorage', { value: broken, configurable: true })
    try {
      const { result } = renderHook(() => useChat())
      act(() => {
        result.current.setApiKey('sk-town-clerk', false)
      })
      expect(result.current.hasKey).toBe(true)
    } finally {
      Object.defineProperty(window, 'localStorage', { value: originals.local, configurable: true })
      Object.defineProperty(window, 'sessionStorage', { value: originals.session, configurable: true })
    }
  })

  it('取消“记住”开关会立刻把 Key 从持久存储移到会话存储', () => {
    const { result } = renderChatWithKey()
    act(() => {
      result.current.setApiKey('sk-abc', true)
    })
    expect(localStorage.getItem(STORAGE_KEYS.apiKey)).toBe('sk-abc')

    act(() => {
      result.current.setRememberKey(false)
    })
    expect(localStorage.getItem(STORAGE_KEYS.apiKey)).toBeNull()
    expect(sessionStorage.getItem(STORAGE_KEYS.apiKey)).toBe('sk-abc')
    expect(result.current.apiKey).toBe('sk-abc')
  })
})
