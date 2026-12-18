export type ModelId = 'deepseek-flash' | 'deepseek-v4-pro'
export type Role = 'user' | 'assistant'
export type Message = { id: string; role: Role; content: string; createdAt: number }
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
