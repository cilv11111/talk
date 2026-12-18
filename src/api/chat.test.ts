import { describe, expect, it, vi } from 'vitest'
import { streamChat } from './chat'
import type { ChatRequest } from './chat'

const req: ChatRequest = {
  apiKey: 'sk-test',
  model: 'deepseek-flash',
  messages: [{ role: 'user', content: '你好' }],
}

function sseResponse(chunks: string[]) {
  const enc = new TextEncoder()
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const c of chunks) controller.enqueue(enc.encode(c))
      controller.close()
    },
  })
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } })
}

const delta = (t: string) => `data: ${JSON.stringify({ choices: [{ delta: { content: t } }] })}\n\n`

describe('streamChat 成功路径', () => {
  it('把增量回调给 onContent，结束后 onDone', async () => {
    const got: string[] = []
    const done = vi.fn()
    const err = vi.fn()
    const fetchImpl = vi.fn(
      async (_input: URL | RequestInfo, _init?: RequestInit) =>
        sseResponse([delta('你'), delta('好'), 'data: [DONE]\n\n']),
    )
    await streamChat(
      req,
      { signal: new AbortController().signal, fetchImpl },
      { onContent: (t) => got.push(t), onError: err, onDone: done },
    )
    expect(got).toEqual(['你', '好'])
    expect(done).toHaveBeenCalledOnce()
    expect(err).not.toHaveBeenCalled()
    const init = fetchImpl.mock.calls[0]![1]!
    const headers = init.headers as Record<string, string>
    expect(headers.Authorization).toBe('Bearer sk-test')
    const body = JSON.parse(String(init.body))
    expect(body).toMatchObject({ model: 'deepseek-flash', stream: true, thinking: { type: 'disabled' } })
    expect(body.messages).toEqual([{ role: 'user', content: '你好' }])
  })

  it('finish_reason 为 length 时提示长度上限', async () => {
    const onError = vi.fn()
    await streamChat(
      req,
      {
        signal: new AbortController().signal,
        fetchImpl: async () =>
          sseResponse([
            `data: ${JSON.stringify({ choices: [{ delta: { content: 'x' }, finish_reason: 'length' }] })}\n\n`,
            'data: [DONE]\n\n',
          ]),
      },
      { onContent: () => {}, onError, onDone: () => {} },
    )
    expect(onError).toHaveBeenCalledWith({ kind: 'length', message: '回复已达长度上限' })
  })

  it('中文跨 chunk 字节边界不产生乱码', async () => {
    const enc = new TextEncoder()
    const full = delta('中文测试')
    const bytes = enc.encode(full)
    const cut = bytes.indexOf(0xe4) + 2
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(bytes.slice(0, cut))
        c.enqueue(bytes.slice(cut))
        c.close()
      },
    })
    const got: string[] = []
    await streamChat(
      req,
      { signal: new AbortController().signal, fetchImpl: async () => new Response(body) },
      { onContent: (t) => got.push(t), onError: () => {}, onDone: () => {} },
    )
    expect(got.join('')).toBe('中文测试')
  })
})

describe('streamChat 失败路径', () => {
  it('401 映射为 auth 错误，不进流式', async () => {
    const onContent = vi.fn()
    const onError = vi.fn()
    await streamChat(
      req,
      {
        signal: new AbortController().signal,
        fetchImpl: async () => new Response('{"error":{"message":"x"}}', { status: 401 }),
      },
      { onContent, onError, onDone: () => {} },
    )
    expect(onContent).not.toHaveBeenCalled()
    expect(onError).toHaveBeenCalledWith({ kind: 'auth', message: 'Key 无效或已过期，请到设置中检查' })
  })

  it('流结束却没有 [DONE] → 连接中断提示，已收内容保留', async () => {
    const got: string[] = []
    const onError = vi.fn()
    await streamChat(
      req,
      { signal: new AbortController().signal, fetchImpl: async () => sseResponse([delta('半句')]) },
      { onContent: (t) => got.push(t), onError, onDone: () => {} },
    )
    expect(got).toEqual(['半句'])
    expect(onError).toHaveBeenCalledWith({ kind: 'interrupted', message: '连接中断，已保留已生成的内容' })
  })

  it('用户主动停止不报错误，仍然 onDone', async () => {
    const ctrl = new AbortController()
    const onError = vi.fn()
    const done = vi.fn()
    const fetchImpl = vi.fn(async () => {
      ctrl.abort()
      throw new DOMException('aborted', 'AbortError')
    })
    await streamChat(
      req,
      { signal: ctrl.signal, fetchImpl },
      { onContent: () => {}, onError, onDone: done },
    )
    expect(onError).not.toHaveBeenCalled()
    expect(done).toHaveBeenCalledOnce()
  })
})
