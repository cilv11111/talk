import type { ChatError } from '../types'

export const INTERRUPTED_ERROR: ChatError = {
  kind: 'interrupted',
  message: '连接中断，已保留已生成的内容',
}

export const LENGTH_ERROR: ChatError = {
  kind: 'length',
  message: '回复已达长度上限',
}

function tryParseMessage(text: string): string | null {
  if (!text) return null
  try {
    const parsed = JSON.parse(text) as { error?: { message?: unknown } }
    const message = parsed?.error?.message
    return typeof message === 'string' && message.length > 0 ? message : null
  } catch {
    return null
  }
}

export function errorFromStatus(status: number, bodyText: string): ChatError {
  const serverMessage = tryParseMessage(bodyText)

  switch (status) {
    case 401:
      return { kind: 'auth', message: 'Key 无效或已过期，请到设置中检查' }
    case 402:
      return { kind: 'balance', message: '账户余额不足，请到 DeepSeek 平台充值' }
    case 429:
      return { kind: 'rate-limit', message: '请求太频繁，请稍后再试' }
    case 400:
      if (serverMessage?.includes('Content Exists Risk')) {
        return { kind: 'moderation', message: '内容未通过平台审核' }
      }
      return {
        kind: 'unknown',
        message: serverMessage ? `请求失败（400）：${serverMessage}` : '请求失败（400），请稍后再试',
      }
    default:
      if (status >= 500) {
        return { kind: 'server', message: 'DeepSeek 服务异常，请稍后再试' }
      }
      return {
        kind: 'unknown',
        message: serverMessage ? `请求失败（${status}）：${serverMessage}` : `请求失败（${status}），请稍后再试`,
      }
  }
}

export function errorFromException(err: unknown): ChatError | null {
  if (err instanceof DOMException && err.name === 'AbortError') return null
  if (err instanceof TypeError) {
    return { kind: 'network', message: '网络连接失败，请检查网络或代理' }
  }
  return { kind: 'unknown', message: '请求失败，请稍后再试' }
}
