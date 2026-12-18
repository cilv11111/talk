import type { Usage } from '../types'

export type StreamEvent =
  | { type: 'content'; text: string }
  | { type: 'finish'; reason: string; usage?: Usage }
  | { type: 'done' }

export interface SseParser {
  feed(chunk: Uint8Array): StreamEvent[]
  flush(): StreamEvent[]
}

type DeltaChoice = {
  delta?: { content?: unknown; role?: unknown }
  finish_reason?: unknown
}

type DeltaPayload = {
  choices?: DeltaChoice[]
  usage?: { prompt_tokens?: unknown; completion_tokens?: unknown }
}

function readUsage(raw: DeltaPayload['usage']): Usage | undefined {
  if (!raw) return undefined
  const p = raw.prompt_tokens
  const c = raw.completion_tokens
  if (typeof p !== 'number' || typeof c !== 'number') return undefined
  return { promptTokens: p, completionTokens: c }
}

/** 解析一帧（已去掉换行的多行 data 拼好的 payload 字符串） */
function parsePayload(payload: string): StreamEvent[] {
  if (payload === '[DONE]') return [{ type: 'done' }]

  let data: DeltaPayload
  try {
    data = JSON.parse(payload) as DeltaPayload
  } catch {
    return [] // 坏帧跳过，不影响后续
  }

  const choice = data.choices?.[0]
  if (!choice) return []

  const events: StreamEvent[] = []
  const text = choice.delta?.content
  if (typeof text === 'string' && text.length > 0) {
    events.push({ type: 'content', text })
  }

  const reason = choice.finish_reason
  if (typeof reason === 'string' && reason.length > 0) {
    const usage = readUsage(data.usage)
    events.push(usage ? { type: 'finish', reason, usage } : { type: 'finish', reason })
  }

  return events
}

/** 把一个 SSE 帧（两条空行之间的文本）解析成事件 */
function parseFrame(raw: string): StreamEvent[] {
  const dataLines: string[] = []
  for (const line of raw.split('\n')) {
    if (line.startsWith(':')) continue // 注释 / 心跳
    if (!line.startsWith('data:')) continue
    dataLines.push(line.slice(5).replace(/^ /, ''))
  }
  if (dataLines.length === 0) return []
  return parsePayload(dataLines.join('\n'))
}

export function createSseParser(): SseParser {
  // stream: true 让解码器跨 chunk 保留未完成的 UTF-8 字节，中文才不会被切坏
  const decoder = new TextDecoder('utf-8', { stream: true })
  let buffer = ''
  let finished = false

  function takeReady(flushAll: boolean): StreamEvent[] {
    const events: StreamEvent[] = []
    const normalized = buffer.replace(/\r\n/g, '\n')
    const parts = normalized.split('\n\n')
    if (flushAll) {
      buffer = ''
      for (const part of parts) if (part.trim()) events.push(...parseFrame(part))
      return events
    }
    buffer = parts.pop() ?? ''
    for (const part of parts) if (part.trim()) events.push(...parseFrame(part))
    return events
  }

  return {
    feed(chunk: Uint8Array): StreamEvent[] {
      if (finished) return []
      buffer += decoder.decode(chunk, { stream: true })
      const events = takeReady(false)
      for (const e of events) if (e.type === 'done') finished = true
      return events
    },
    flush(): StreamEvent[] {
      if (finished) return []
      buffer += decoder.decode()
      const events = takeReady(true)
      for (const e of events) if (e.type === 'done') finished = true
      return events
    },
  }
}
