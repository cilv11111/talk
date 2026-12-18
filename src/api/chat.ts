import type { ChatError, ModelId, Role } from '../types'
import { createSseParser } from './sse'
import { INTERRUPTED_ERROR, LENGTH_ERROR, errorFromException, errorFromStatus } from './errors'

export const API_URL = 'https://api.deepseek.com/chat/completions'

export type ChatRequest = {
  apiKey: string
  model: ModelId
  messages: Array<{ role: Role; content: string }>
}

export type StreamCallbacks = {
  onContent: (text: string) => void
  onError: (error: ChatError) => void
  onDone: () => void
}

type StreamOptions = {
  signal: AbortSignal
  fetchImpl?: typeof fetch
}

/**
 * 发起一次流式对话。保证 onDone 恰好调用一次；
 * 用户主动停止（AbortError）不触发 onError。
 */
export async function streamChat(
  req: ChatRequest,
  opts: StreamOptions,
  cb: StreamCallbacks,
): Promise<void> {
  const fetchImpl = opts.fetchImpl ?? fetch
  let doneCalled = false
  const finish = () => {
    if (doneCalled) return
    doneCalled = true
    cb.onDone()
  }

  let sawDone = false

  try {
    const res = await fetchImpl(API_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${req.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: req.model,
        messages: req.messages,
        stream: true,
        thinking: { type: 'disabled' },
      }),
      signal: opts.signal,
    })

    if (!res.ok) {
      const text = await res.text()
      cb.onError(errorFromStatus(res.status, text))
      finish()
      return
    }

    if (!res.body) {
      cb.onError(INTERRUPTED_ERROR)
      finish()
      return
    }

    const reader = res.body.getReader()
    const parser = createSseParser()

    const handle = (events: ReturnType<typeof parser.feed>) => {
      for (const event of events) {
        if (event.type === 'content') cb.onContent(event.text)
        else if (event.type === 'done') sawDone = true
        else if (event.reason === 'length') cb.onError(LENGTH_ERROR)
      }
    }

    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      if (value) handle(parser.feed(value))
    }
    handle(parser.flush())

    if (!sawDone) cb.onError(INTERRUPTED_ERROR)
  } catch (err) {
    const mapped = errorFromException(err)
    if (mapped) cb.onError(mapped)
  } finally {
    finish()
  }
}
