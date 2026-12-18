import { describe, expect, it } from 'vitest'
import { createSseParser } from './sse'

const enc = new TextEncoder()
const frame = (json: object) => enc.encode(`data: ${JSON.stringify(json)}\n\n`)

describe('createSseParser', () => {
  it('解析单帧内容', () => {
    const p = createSseParser()
    const events = p.feed(frame({ choices: [{ delta: { content: '你好' }, finish_reason: null }] }))
    expect(events).toEqual([{ type: 'content', text: '你好' }])
  })

  it('一次 chunk 内多帧全部产出', () => {
    const p = createSseParser()
    const json = (t: string) => `data: ${JSON.stringify({ choices: [{ delta: { content: t } }] })}\n\n`
    const events = p.feed(enc.encode(json('A') + json('B')))
    expect(events).toEqual([
      { type: 'content', text: 'A' },
      { type: 'content', text: 'B' },
    ])
  })

  it('帧被切在 JSON 中间时不丢数据', () => {
    const p = createSseParser()
    const full = `data: ${JSON.stringify({ choices: [{ delta: { content: '完整' } }] })}\n\n`
    const cut = full.indexOf('完整') + 1
    const a = p.feed(enc.encode(full.slice(0, cut)))
    const b = p.feed(enc.encode(full.slice(cut)))
    expect(a).toEqual([])
    expect(b).toEqual([{ type: 'content', text: '完整' }])
  })

  it('中文多字节被切在字节边界时不产生乱码', () => {
    const p = createSseParser()
    const bytes = enc.encode(
      `data: ${JSON.stringify({ choices: [{ delta: { content: '你好世界' } }] })}\n\n`,
    )
    const cut = bytes.indexOf(0xe4) + 2 // 落在"好"字中间
    const a = p.feed(bytes.slice(0, cut))
    const b = p.feed(bytes.slice(cut))
    expect([...a, ...b]).toEqual([{ type: 'content', text: '你好世界' }])
  })

  it('只带 role 或空字符串的增量不产出事件', () => {
    const p = createSseParser()
    const events = p.feed(
      enc.encode(
        `data: ${JSON.stringify({ choices: [{ delta: { role: 'assistant' } }] })}\n\n` +
          `data: ${JSON.stringify({ choices: [{ delta: { content: '' } }] })}\n\n`,
      ),
    )
    expect(events).toEqual([])
  })

  it('识别 [DONE] 与 finish_reason、usage', () => {
    const p = createSseParser()
    const events = p.feed(
      enc.encode(
        `data: ${JSON.stringify({ choices: [{ delta: { content: 'OK' }, finish_reason: 'length' }], usage: { prompt_tokens: 7, completion_tokens: 2 } })}\n\n` +
          `data: [DONE]\n\n`,
      ),
    )
    expect(events).toEqual([
      { type: 'content', text: 'OK' },
      { type: 'finish', reason: 'length', usage: { promptTokens: 7, completionTokens: 2 } },
      { type: 'done' },
    ])
  })

  it('忽略注释行，且坏帧不中断后续帧', () => {
    const p = createSseParser()
    const events = p.feed(
      enc.encode(
        `: keep-alive\n\ndata: {坏JSON}\n\ndata: ${JSON.stringify({ choices: [{ delta: { content: '好' } }] })}\n\n`,
      ),
    )
    expect(events).toEqual([{ type: 'content', text: '好' }])
  })

  it('兼容 CRLF 换行', () => {
    const p = createSseParser()
    const events = p.feed(
      enc.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: 'X' } }] })}\r\n\r\n`),
    )
    expect(events).toEqual([{ type: 'content', text: 'X' }])
  })

  it('flush 能处理末尾没有空行的完整帧', () => {
    const p = createSseParser()
    p.feed(enc.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: '末' } }] })}`))
    expect(p.flush()).toEqual([{ type: 'content', text: '末' }])
  })
})
