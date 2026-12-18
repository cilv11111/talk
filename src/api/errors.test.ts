import { describe, expect, it } from 'vitest'
import { INTERRUPTED_ERROR, LENGTH_ERROR, errorFromException, errorFromStatus } from './errors'

describe('errorFromStatus', () => {
  it('401 → Key 无效', () => {
    expect(errorFromStatus(401, '')).toEqual({ kind: 'auth', message: 'Key 无效或已过期，请到设置中检查' })
  })
  it('402 → 余额不足', () => {
    expect(errorFromStatus(402, '')).toEqual({ kind: 'balance', message: '账户余额不足，请到 DeepSeek 平台充值' })
  })
  it('429 → 太频繁', () => {
    expect(errorFromStatus(429, '')).toEqual({ kind: 'rate-limit', message: '请求太频繁，请稍后再试' })
  })
  it('400 + Content Exists Risk → 审核', () => {
    expect(errorFromStatus(400, '{"error":{"message":"Content Exists Risk"}}')).toEqual({
      kind: 'moderation',
      message: '内容未通过平台审核',
    })
  })
  it('500 → 服务异常', () => {
    expect(errorFromStatus(503, '')).toEqual({ kind: 'server', message: 'DeepSeek 服务异常，请稍后再试' })
  })
  it('其他状态码带上服务端原文', () => {
    const e = errorFromStatus(400, '{"error":{"message":"Bad Request"}}')
    expect(e.kind).toBe('unknown')
    expect(e.message).toContain('Bad Request')
  })
  it('响应体不是 JSON 时也能用', () => {
    expect(errorFromStatus(418, '<html>')).toEqual({ kind: 'unknown', message: '请求失败（418），请稍后再试' })
  })
})

describe('errorFromException', () => {
  it('AbortError 返回 null（用户主动停止不算错误）', () => {
    expect(errorFromException(new DOMException('aborted', 'AbortError'))).toBeNull()
  })
  it('TypeError → 网络错误', () => {
    expect(errorFromException(new TypeError('Failed to fetch'))).toEqual({
      kind: 'network',
      message: '网络连接失败，请检查网络或代理',
    })
  })
  it('其他异常 → 通用提示', () => {
    expect(errorFromException(new Error('x'))).toEqual({ kind: 'unknown', message: '请求失败，请稍后再试' })
  })
})

it('固定文案', () => {
  expect(INTERRUPTED_ERROR).toEqual({ kind: 'interrupted', message: '连接中断，已保留已生成的内容' })
  expect(LENGTH_ERROR).toEqual({ kind: 'length', message: '回复已达长度上限' })
})
