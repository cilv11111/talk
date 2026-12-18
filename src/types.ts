export type ModelId = 'deepseek-flash' | 'deepseek-v4-pro'
export type Role = 'user' | 'assistant'
export type Message = {
  id: string
  role: Role
  content: string
  createdAt: number
  /** 助手消息尚未正常收尾（生成中、被停止、出错或刷新时仍是半截） */
  incomplete?: boolean
}
export type Usage = { promptTokens: number; completionTokens: number }
export type ErrorKind =
  | 'auth'
  | 'balance'
  | 'rate-limit'
  | 'moderation'
  | 'server'
  | 'network'
  | 'interrupted'
  | 'length'
  | 'unknown'
export type ChatError = { kind: ErrorKind; message: string }
