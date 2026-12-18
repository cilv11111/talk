# DeepSeek 流式聊天 v1 实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 做一个单页 React 应用：用户填入自己的 DeepSeek Key，对话以流式的方式逐字显示，支持多轮、停止、Markdown 渲染、本地保存。

**Architecture:** 纯前端直连 `https://api.deepseek.com/chat/completions`（浏览器直连的 CORS 已实测放行）。`fetch` 的响应体用 `getReader()` 逐块读取，交给自写的 SSE 解析器（`TextDecoder` 开 `stream: true` 防中文截断）产出文本增量；`useChat` 用 `useReducer` 管状态，`localStorage`/`sessionStorage` 存对话与 Key。

**Tech Stack:** Vite + React 19 + TypeScript；`react-markdown` + `remark-gfm` + `rehype-highlight`；`vitest` 只测纯函数。

**Spec:** `docs/superpowers/specs/2026-12-18-deepseek-chat-design.md`

## Global Constraints

- 接口：`POST https://api.deepseek.com/chat/completions`，`Authorization: Bearer <key>`，`stream: true`。
- 模型 ID 只能是 `deepseek-flash`（默认）或 `deepseek-v4-pro`。
- 请求体固定带 `thinking: { type: 'disabled' }`。
- 不引入任何后端、UI 组件库、Tailwind、状态管理库、i18n 库。
- 运行期依赖仅：`react`、`react-dom`、`react-markdown`、`remark-gfm`、`rehype-highlight`、`highlight.js`（只为引 CSS）。
- 本地存储键名固定：`ds-chat:conversation`、`ds-chat:settings`、`ds-chat:apiKey`，数据带 `version: 1`。
- 所有界面文案、错误提示用中文。
- 任何日志、代码、测试中都不得打印 API Key。
- TypeScript `strict: true`，不得出现 `any`（`unknown` + 收窄可以）。
- 时间戳统一毫秒整数；消息 ID 用 `crypto.randomUUID()`。
- 每个任务结束时 `npm test` 与 `npm run build` 均通过，并单独提交。

## Review Focus

以下是这份设计隐含、但最容易在最普通用户的输入下出问题的几类情况，各自必须在对应任务里有测试固定住：

1. **中文/emoji 恰好被切在两个 chunk 字节边界之间** → 每个字显示成乱码（`�`）。测试在 Task 2。
2. **SSE 一条 `data:` 帧正好被切在 JSON 中间** → 解析失败、回复缺字。测试在 Task 2。
3. **流的第一个增量只有 `role` 没有 `content`** → 界面出现 `undefined` 或空气泡。测试在 Task 2。
4. **从网页复制的 Key 末尾带换行/空格** → 请求 401，用户以为 Key 错了。测试在 Task 4。
5. **网络/代理在生成中途断开，流读完却没有 `data: [DONE]`** → 界面当作正常完成，用户不知道回复被截断。测试在 Task 5。

---

## 文件结构

```
src/
  types.ts               // Message、ModelId、ChatError、Usage
  api/
    sse.ts               // 纯：字节 → SSE 帧 → 文本增量
    errors.ts            // 纯：状态码/异常 → 中文提示
    chat.ts              // fetch + 读流 + 组合上面两者 + AbortSignal
  storage/
    local.ts             // 纯：localStorage/sessionStorage 读写（注入 Storage 便于测试）
  hooks/
    chatReducer.ts       // 纯：聊天状态机
    useChat.ts           // 接线：reducer + chat.ts + 持久化 + 自动保存
  components/
    ChatView.tsx         // 布局 + 自动滚动 + 生成中禁用输入
    MessageList.tsx
    MessageBubble.tsx    // Markdown 渲染、代码块复制、重新生成
    Composer.tsx         // 输入框、发送/停止
    KeySetup.tsx         // 首屏 Key 引导
    SettingsPanel.tsx    // Key、模型、记住与否、清除数据
  App.tsx
  main.tsx
  styles.css
```

README.md 在 Task 9 写。

---

### Task 1: 项目骨架与工具链

**Files:**
- Create: `package.json`, `vite.config.ts`, `tsconfig.json`, `index.html`, `src/main.tsx`, `src/App.tsx`, `src/styles.css`, `.gitignore`

**Interfaces:**
- Produces: 能跑的 `npm run dev` / `npm run build` / `npm test`；`src/styles.css` 定义全站 CSS 变量。

- [ ] **Step 1: 初始化仓库并写 `.gitignore`**

```bash
cd "D:/study/six/learnClaudeCode/DeepSeekProject" && git init && git add docs
git commit -m "docs: add design spec for DeepSeek streaming chat"
```

`.gitignore` 内容：`node_modules/`、`dist/`、`*.local`、`.env`、`.env.*`、`coverage/`。

- [ ] **Step 2: 写 `package.json`（不跑脚手架，避免在含 docs 的目录里触发覆盖提示）**

```json
{
  "name": "deepseek-chat",
  "private": true,
  "version": "0.1.0",
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "tsc --noEmit && vite build",
    "preview": "vite preview",
    "test": "vitest run"
  }
}
```

- [ ] **Step 3: 安装依赖**

```bash
npm install react react-dom react-markdown remark-gfm rehype-highlight highlight.js
npm install -D vite @vitejs/plugin-react typescript @types/react @types/react-dom vitest
```

Expected: 安装成功，`node_modules` 出现。

- [ ] **Step 4: 写配置与入口文件**

`vite.config.ts`（含 vitest 配置）：

```ts
/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
})
```

`tsconfig.json`：`target: "ES2022"`、`lib: ["ES2022", "DOM", "DOM.Iterable"]`、`module: "ESNext"`、`moduleResolution: "bundler"`、`jsx: "react-jsx"`、`strict: true`、`noEmit: true`、`skipLibCheck: true`、`include: ["src"]`。

`index.html`：根节点 `<div id="root">`，`<script type="module" src="/src/main.tsx">`，`lang="zh-CN"`。

`src/main.tsx`：引入 `styles.css`，`createRoot(...).render(<App />)`。
`src/App.tsx`：先输出一个占位 `<div>DeepSeek 聊天</div>`。

`src/styles.css`：定义变量 `--bg`、`--panel`、`--text`、`--muted`、`--accent`、`--border`、`--radius`，并 `body{margin:0;font-family:system-ui,-apple-system,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif}`。深色一套色值：`--bg:#0f1115`、`--panel:#171a21`、`--text:#e8eaed`、`--muted:#9aa0ab`、`--accent:#4d7cff`、`--border:#262b36`、`--radius:12px`。

- [ ] **Step 5: 验证工具链**

Run: `npm run build`
Expected: 构建通过，`dist/` 生成。（此时还没有测试文件，`npm test` 会以 "No test files found" 失败，不用管。）

- [ ] **Step 6: 提交**

```bash
git add .gitignore package.json package-lock.json vite.config.ts tsconfig*.json index.html src
git commit -m "chore: scaffold Vite + React + TS with vitest"
```

---

### Task 2: SSE 流解析器（本项目最核心的纯函数）

**Files:**
- Create: `src/types.ts`, `src/api/sse.ts`
- Test: `src/api/sse.test.ts`

**Interfaces:**
- Produces:
  ```ts
  // src/types.ts
  export type ModelId = 'deepseek-flash' | 'deepseek-v4-pro'
  export type Role = 'user' | 'assistant'
  export type Message = { id: string; role: Role; content: string; createdAt: number }
  export type Usage = { promptTokens: number; completionTokens: number }

  // src/api/sse.ts
  export type StreamEvent =
    | { type: 'content'; text: string }
    | { type: 'finish'; reason: string; usage?: Usage }
    | { type: 'done' }
  export interface SseParser {
    feed(chunk: Uint8Array): StreamEvent[]
    flush(): StreamEvent[]
  }
  export function createSseParser(): SseParser
  ```

- [ ] **Step 1: 写失败的测试 `src/api/sse.test.ts`**

```ts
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
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run src/api/sse.test.ts`
Expected: FAIL，提示无法从 `./sse` 导入 `createSseParser`。

- [ ] **Step 3: 先写 `src/types.ts`，再实现 `src/api/sse.ts`**

要点（实现时照此写，细节可微调）：
- 解析器闭包内持有 `new TextDecoder('utf-8', { stream: true })`（**必须 `stream: true`**）和 `buffer: string`。
- `feed(chunk)`：`buffer += decoder.decode(chunk, { stream: true })`；把 `\r\n` 换成 `\n`；用 `buffer.split('\n\n')` 取出所有 `end = parts.pop()` 作为新 `buffer`；对每个帧按行处理。
- 每帧：收集所有以 `data:` 开头的行，去掉前缀和一个可选空格后用 `\n` 连接；以 `:` 开头的行忽略；没有 data 行则跳过。
- payload 为 `[DONE]` → `{ type: 'done' }`。
- `JSON.parse` 失败 → 跳过该帧（不中断）。
- 取 `choices[0]`：若有 `finish_reason` 非 null → 先产出 `{ type: 'finish', reason, usage? }`（`usage` 存在时把 `prompt_tokens`/`completion_tokens` 映射成 `promptTokens`/`completionTokens`）；`delta.content` 为非空字符串 → 产出 `{ type: 'content', text }`。
- `flush()`：`buffer += decoder.decode()`；对残留 `buffer` 若含 `data:` 则按单帧处理一次（不要求结尾空行），然后清空。

- [ ] **Step 4: 运行测试确认通过**

Run: `npx vitest run src/api/sse.test.ts`
Expected: 10 passed。

- [ ] **Step 5: 提交**

```bash
git add src/types.ts src/api/sse.ts src/api/sse.test.ts
git commit -m "feat: add SSE stream parser with utf-8 chunk safety"
```

---

### Task 3: 错误归类

**Files:**
- Create: `src/api/errors.ts`
- Modify: `src/types.ts`（追加 `ChatError`）
- Test: `src/api/errors.test.ts`

**Interfaces:**
- Produces:
  ```ts
  // src/types.ts 追加
  export type ErrorKind =
    | 'auth' | 'balance' | 'rate-limit' | 'moderation'
    | 'server' | 'network' | 'interrupted' | 'length' | 'unknown'
  export type ChatError = { kind: ErrorKind; message: string }

  // src/api/errors.ts
  export function errorFromStatus(status: number, bodyText: string): ChatError
  export function errorFromException(err: unknown): ChatError | null
  export const INTERRUPTED_ERROR: ChatError
  export const LENGTH_ERROR: ChatError
  ```

- [ ] **Step 1: 写失败的测试 `src/api/errors.test.ts`**

```ts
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
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run src/api/errors.test.ts`
Expected: FAIL，模块不存在。

- [ ] **Step 3: 实现 `src/api/errors.ts`**

- `tryParseMessage(text)`：尝试 `JSON.parse`，取 `parsed?.error?.message` 为字符串则返回。
- `errorFromStatus`：按上表映射；`unknown` 带服务端原文时格式为 `请求失败（${status}）：${msg}`，无原文时 `请求失败（${status}），请稍后再试`。
- `errorFromException`：`err instanceof DOMException && err.name === 'AbortError'` → `null`；`err instanceof TypeError` → network；其余 → unknown 通用文案。

- [ ] **Step 4: 运行测试确认通过**

Run: `npx vitest run src/api/errors.test.ts`
Expected: 11 passed。

- [ ] **Step 5: 提交**

```bash
git add src/api/errors.ts src/api/errors.test.ts src/types.ts
git commit -m "feat: map API failures to Chinese hints"
```

---

### Task 4: 本地存储

**Files:**
- Create: `src/storage/local.ts`
- Test: `src/storage/local.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type Settings = { model: ModelId; rememberKey: boolean }
  export const STORAGE_KEYS = {
    conversation: 'ds-chat:conversation',
    settings: 'ds-chat:settings',
    apiKey: 'ds-chat:apiKey',
  } as const
  export const DEFAULT_SETTINGS: Settings
  export function normalizeApiKey(raw: string): string
  export function loadConversation(storage: Storage): Message[]
  export function saveConversation(storage: Storage, messages: Message[]): void
  export function loadSettings(storage: Storage): Settings
  export function saveSettings(storage: Storage, settings: Settings): void
  export function loadApiKey(persistent: Storage, session: Storage): string | null
  export function saveApiKey(persistent: Storage, session: Storage, key: string, remember: boolean): void
  export function clearAll(persistent: Storage, session: Storage): void
  ```
  `DEFAULT_SETTINGS = { model: 'deepseek-flash', rememberKey: true }`。

- [ ] **Step 1: 写失败的测试 `src/storage/local.test.ts`**

用内存假 Storage 实现接口（注意 `Storage` 接口要求 `length`、`key(i)`）：

```ts
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_SETTINGS, STORAGE_KEYS, clearAll, loadApiKey, loadConversation, loadSettings,
  normalizeApiKey, saveApiKey, saveConversation, saveSettings,
} from './local'
import type { Message } from '../types'

function fakeStorage(init: Record<string, string> = {}): Storage {
  const m = new Map(Object.entries(init))
  return {
    get length() { return m.size },
    clear: () => m.clear(),
    getItem: (k) => (m.has(k) ? m.get(k)! : null),
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => void m.set(k, v),
  }
}

const msg = (content: string): Message => ({ id: 'id-' + content, role: 'user', content, createdAt: 1 })

it('对话保存后可原样读回', () => {
  const s = fakeStorage()
  saveConversation(s, [msg('甲'), msg('乙')])
  expect(loadConversation(s)).toEqual([msg('甲'), msg('乙')])
})

it('数据损坏时返回空数组而不是抛错', () => {
  const s = fakeStorage({ [STORAGE_KEYS.conversation]: '{not json' })
  expect(loadConversation(s)).toEqual([])
})

it('版本不符时丢弃旧数据', () => {
  const s = fakeStorage({
    [STORAGE_KEYS.conversation]: JSON.stringify({ version: 0, messages: [msg('旧')] }),
  })
  expect(loadConversation(s)).toEqual([])
})

it('设置缺失或损坏时回落到默认值', () => {
  expect(loadSettings(fakeStorage())).toEqual(DEFAULT_SETTINGS)
  expect(loadSettings(fakeStorage({ [STORAGE_KEYS.settings]: 'x' }))).toEqual(DEFAULT_SETTINGS)
  expect(loadSettings(fakeStorage({ [STORAGE_KEYS.settings]: JSON.stringify({ version: 1, model: '怪' }) }))).toEqual(DEFAULT_SETTINGS)
})

it('设置往返', () => {
  const s = fakeStorage()
  saveSettings(s, { model: 'deepseek-v4-pro', rememberKey: false })
  expect(loadSettings(s)).toEqual({ model: 'deepseek-v4-pro', rememberKey: false })
})

it('粘贴的 Key 去掉前后空白和换行', () => {
  expect(normalizeApiKey('  sk-abc\n')).toBe('sk-abc')
})

it('记住 Key → 存 persistent，session 里清掉', () => {
  const p = fakeStorage()
  const sess = fakeStorage({ [STORAGE_KEYS.apiKey]: '旧' })
  saveApiKey(p, sess, '  sk-new \n', true)
  expect(p.getItem(STORAGE_KEYS.apiKey)).toBe('sk-new')
  expect(sess.getItem(STORAGE_KEYS.apiKey)).toBeNull()
})

it('不记住 Key → 只存 session，persistent 里清掉', () => {
  const p = fakeStorage({ [STORAGE_KEYS.apiKey]: '旧' })
  const sess = fakeStorage()
  saveApiKey(p, sess, 'sk-temp', false)
  expect(sess.getItem(STORAGE_KEYS.apiKey)).toBe('sk-temp')
  expect(p.getItem(STORAGE_KEYS.apiKey)).toBeNull()
})

it('读取时 persistent 优先，Key 为空视为没有', () => {
  expect(loadApiKey(fakeStorage({ [STORAGE_KEYS.apiKey]: 'p' }), fakeStorage())).toBe('p')
  expect(loadApiKey(fakeStorage(), fakeStorage({ [STORAGE_KEYS.apiKey]: 's' }))).toBe('s')
  expect(loadApiKey(fakeStorage(), fakeStorage())).toBeNull()
  expect(loadApiKey(fakeStorage({ [STORAGE_KEYS.apiKey]: '   ' }), fakeStorage())).toBeNull()
})

it('清除会同时清两个 Storage', () => {
  const p = fakeStorage({ a: '1' })
  const sess = fakeStorage({ b: '2' })
  clearAll(p, sess)
  expect(p.length).toBe(0)
  expect(sess.length).toBe(0)
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run src/storage/local.test.ts`
Expected: FAIL，模块不存在。

- [ ] **Step 3: 实现 `src/storage/local.ts`**

要点：
- 所有读写 `try/catch`，读失败一律返回默认值；`setItem` 抛错（配额满/隐私模式）静默吞掉。
- 写入结构：`{ version: 1, messages }` / `{ version: 1, ...settings }`。
- 校验读回的消息：必须是对象数组，`role` 为 `user`/`assistant`、`content` 为字符串、`id` 为字符串、`createdAt` 为数字，否则整体丢弃。
- `normalizeApiKey` = `raw.trim()`。
- `saveApiKey`：先 normalize，空串时视为删除（两边都 `removeItem`）；`remember` 为真写 persistent 并清 session，否则反之。
- `clearAll`：两个 Storage 都 `clear()`。

- [ ] **Step 4: 运行测试确认通过**

Run: `npx vitest run src/storage/local.test.ts`
Expected: 10 passed。

- [ ] **Step 5: 提交**

```bash
git add src/storage/local.ts src/storage/local.test.ts
git commit -m "feat: add resilient local/session storage layer"
```

---

### Task 5: 流式请求客户端

**Files:**
- Create: `src/api/chat.ts`
- Test: `src/api/chat.test.ts`

**Interfaces:**
- Consumes: `createSseParser`（Task 2）、`errorFromStatus` / `errorFromException` / `INTERRUPTED_ERROR` / `LENGTH_ERROR`（Task 3）。
- Produces:
  ```ts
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
  export function streamChat(
    req: ChatRequest,
    opts: { signal: AbortSignal; fetchImpl?: typeof fetch },
    cb: StreamCallbacks,
  ): Promise<void>
  ```

- [ ] **Step 1: 写失败的测试 `src/api/chat.test.ts`**

```ts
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
    const fetchImpl = vi.fn(async () => sseResponse([delta('你'), delta('好'), 'data: [DONE]\n\n']))
    await streamChat(req, { signal: new AbortController().signal, fetchImpl }, {
      onContent: (t) => got.push(t), onError: err, onDone: done,
    })
    expect(got).toEqual(['你', '好'])
    expect(done).toHaveBeenCalledOnce()
    expect(err).not.toHaveBeenCalled()
    const init = (fetchImpl.mock.calls[0] as any)[1]
    expect(init.headers.Authorization).toBe('Bearer sk-test')
    const body = JSON.parse(init.body)
    expect(body).toMatchObject({ model: 'deepseek-flash', stream: true, thinking: { type: 'disabled' } })
    expect(body.messages).toEqual([{ role: 'user', content: '你好' }])
  })

  it('finish_reason 为 length 时提示长度上限', async () => {
    const onError = vi.fn()
    await streamChat(req, {
      signal: new AbortController().signal,
      fetchImpl: async () =>
        sseResponse([
          `data: ${JSON.stringify({ choices: [{ delta: { content: 'x' }, finish_reason: 'length' }] })}\n\n`,
          'data: [DONE]\n\n',
        ]),
    }, { onContent: () => {}, onError, onDone: () => {} })
    expect(onError).toHaveBeenCalledWith({ kind: 'length', message: '回复已达长度上限' })
  })

  it('中文跨 chunk 字节边界不产生乱码', async () => {
    const enc = new TextEncoder()
    const full = delta('中文测试')
    const bytes = enc.encode(full)
    const cut = bytes.indexOf(0xe4) + 2
    const body = new ReadableStream<Uint8Array>({
      start(c) { c.enqueue(bytes.slice(0, cut)); c.enqueue(bytes.slice(cut)); c.close() },
    })
    const got: string[] = []
    await streamChat(req, {
      signal: new AbortController().signal,
      fetchImpl: async () => new Response(body),
    }, { onContent: (t) => got.push(t), onError: () => {}, onDone: () => {} })
    expect(got.join('')).toBe('中文测试')
  })
})

describe('streamChat 失败路径', () => {
  it('401 映射为 auth 错误，不进流式', async () => {
    const onContent = vi.fn()
    const onError = vi.fn()
    await streamChat(req, {
      signal: new AbortController().signal,
      fetchImpl: async () => new Response('{"error":{"message":"x"}}', { status: 401 }),
    }, { onContent, onError, onDone: () => {} })
    expect(onContent).not.toHaveBeenCalled()
    expect(onError).toHaveBeenCalledWith({ kind: 'auth', message: 'Key 无效或已过期，请到设置中检查' })
  })

  it('流结束却没有 [DONE] → 连接中断提示，已收内容保留', async () => {
    const got: string[] = []
    const onError = vi.fn()
    await streamChat(req, {
      signal: new AbortController().signal,
      fetchImpl: async () => sseResponse([delta('半句')]),
    }, { onContent: (t) => got.push(t), onError, onDone: () => {} })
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
    await streamChat(req, { signal: ctrl.signal, fetchImpl }, {
      onContent: () => {}, onError, onDone: done,
    })
    expect(onError).not.toHaveBeenCalled()
    expect(done).toHaveBeenCalledOnce()
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run src/api/chat.test.ts`
Expected: FAIL，模块不存在。

- [ ] **Step 3: 实现 `src/api/chat.ts`**

要点：
- 常量 `API_URL = 'https://api.deepseek.com/chat/completions'`。
- 请求体：`{ model, messages, stream: true, thinking: { type: 'disabled' } }`；头：`Authorization: Bearer ${apiKey}`、`Content-Type: application/json`。
- `res.ok` 为假：`const text = await res.text()`，`cb.onError(errorFromStatus(res.status, text))`，然后 `cb.onDone()`，`return`。
- `res.body` 为空 → 视作 `INTERRUPTED_ERROR`，`onDone()`，`return`。
- 读流：`const reader = res.body.getReader()`，循环 `reader.read()`；每次把 `value` 交给 `parser.feed()`；尾块后 `parser.flush()`；`done` 时若未收到 `done` 事件 → `onError(INTERRUPTED_ERROR)`。
- `finish` 事件：`reason === 'length'` → `onError(LENGTH_ERROR)`；其他 reason 忽略。
- 整个读流放在 `try/catch`，`catch` 里用 `errorFromException(err)`，返回 `null` 就不报；`finally` 里 `cb.onDone()` 恰好一次。
- 用 `let doneCalled = false` + 内部 `finish()` 保证 `onDone` 只调一次。

- [ ] **Step 4: 运行测试确认通过**

Run: `npx vitest run src/api/chat.test.ts`
Expected: 6 passed。

- [ ] **Step 5: 提交**

```bash
git add src/api/chat.ts src/api/chat.test.ts
git commit -m "feat: stream DeepSeek chat via fetch and SSE parser"
```

---

### Task 6: 聊天状态机与接线

**Files:**
- Create: `src/hooks/chatReducer.ts`, `src/hooks/useChat.ts`
- Test: `src/hooks/chatReducer.test.ts`

**Interfaces:**
- Consumes: `Message`、`ChatError`（Task 2/3）。
- Produces:
  ```ts
  // src/hooks/chatReducer.ts
  export type ChatState = { messages: Message[]; streaming: boolean; error: ChatError | null }
  export type ChatAction =
    | { type: 'loaded'; messages: Message[] }
    | { type: 'send'; userText: string; assistantId: string; now: number }
    | { type: 'regenerate'; assistantId: string; now: number }
    | { type: 'content'; assistantId: string; text: string }
    | { type: 'error'; error: ChatError }
    | { type: 'done' }
    | { type: 'clear' }
  export const initialChatState: ChatState
  export function chatReducer(state: ChatState, action: ChatAction): ChatState

  // src/hooks/useChat.ts
  export function useChat(): {
    messages: Message[]
    streaming: boolean
    error: ChatError | null
    send: (text: string) => void
    stop: () => void
    regenerate: () => void
    newConversation: () => void
  }
  ```

- [ ] **Step 1: 写失败的测试 `src/hooks/chatReducer.test.ts`**

```ts
import { describe, expect, it } from 'vitest'
import { chatReducer, initialChatState } from './chatReducer'

const s0 = initialChatState

it('发送：追加用户消息和空的助手占位，进入 streaming', () => {
  const s = chatReducer(s0, { type: 'send', userText: '问', assistantId: 'a1', now: 10 })
  expect(s.streaming).toBe(true)
  expect(s.messages).toHaveLength(2)
  expect(s.messages[0]).toMatchObject({ role: 'user', content: '问', createdAt: 10 })
  expect(s.messages[1]).toMatchObject({ id: 'a1', role: 'assistant', content: '', createdAt: 10 })
})

it('生成中再发送被忽略（返回同一引用）', () => {
  const s = chatReducer(s0, { type: 'send', userText: '问', assistantId: 'a1', now: 10 })
  expect(chatReducer(s, { type: 'send', userText: '又问', assistantId: 'a2', now: 11 })).toBe(s)
})

it('content 只追加到指定助手消息', () => {
  const s = chatReducer(s0, { type: 'send', userText: '问', assistantId: 'a1', now: 10 })
  const s2 = chatReducer(chatReducer(s, { type: 'content', assistantId: 'a1', text: '你' }), {
    type: 'content', assistantId: 'a1', text: '好',
  })
  expect(s2.messages[1].content).toBe('你好')
  expect(chatReducer(s2, { type: 'content', assistantId: 'nope', text: '!' })).toBe(s2)
})

it('错误与结束：错误保留、streaming 关掉', () => {
  const s = chatReducer(s0, { type: 'send', userText: '问', assistantId: 'a1', now: 10 })
  const s2 = chatReducer(s, { type: 'error', error: { kind: 'auth', message: 'Key 无效或已过期，请到设置中检查' } })
  expect(s2.error?.kind).toBe('auth')
  expect(s2.messages).toHaveLength(2)
  expect(chatReducer(s2, { type: 'done' }).streaming).toBe(false)
})

it('重新生成：去掉最后一条助手消息并新建占位', () => {
  let s = chatReducer(s0, { type: 'send', userText: '问', assistantId: 'a1', now: 10 })
  s = chatReducer(s, { type: 'content', assistantId: 'a1', text: '答' })
  s = chatReducer(s, { type: 'done' })
  s = chatReducer(s, { type: 'regenerate', assistantId: 'a2', now: 20 })
  expect(s.streaming).toBe(true)
  expect(s.messages).toHaveLength(2)
  expect(s.messages[1]).toMatchObject({ id: 'a2', role: 'assistant', content: '' })
  expect(s.messages[0]).toMatchObject({ role: 'user', content: '问' })
})

it('生成中 regenerate 被忽略（返回同一引用）', () => {
  const s = chatReducer(s0, { type: 'send', userText: '问', assistantId: 'a1', now: 10 })
  expect(chatReducer(s, { type: 'regenerate', assistantId: 'a2', now: 20 })).toBe(s)
})

it('清空', () => {
  const s = chatReducer(s0, { type: 'send', userText: '问', assistantId: 'a1', now: 10 })
  expect(chatReducer(s, { type: 'clear' })).toEqual(initialChatState)
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run src/hooks/chatReducer.test.ts`
Expected: FAIL，模块不存在。

- [ ] **Step 3: 实现 `src/hooks/chatReducer.ts`**

`initialChatState = { messages: [], streaming: false, error: null }`。
- `send`：`state.streaming` 为真 → 原样返回；否则用户消息 `{ id: crypto.randomUUID(), role: 'user', content: userText.trim(), createdAt: now }`，助手占位 `{ id: assistantId, role: 'assistant', content: '', createdAt: now }`；`streaming: true, error: null`。空白输入直接返回原 state。
- `regenerate`：`streaming` 为真或最后一条不是助手 → 原样返回；否则去掉最后一条，追加新占位。
- `content`：找到 `assistantId` 对应消息并 `content += text`；找不到返回原 state（比较引用，测试用 `toBe`）。
- `error`：设置 `error`，保留消息。
- `done`：`streaming: false`。
- `loaded`：整包替换 `messages`。
- `clear`：返回 `initialChatState`。

- [ ] **Step 4: 运行测试确认通过**

Run: `npx vitest run src/hooks/chatReducer.test.ts`
Expected: 7 passed。

- [ ] **Step 5: 实现 `src/hooks/useChat.ts`**

要点：
- 用 `useReducer(chatReducer, initialChatState)`，首次挂载 `useEffect` 里 `loadConversation(localStorage)` → `dispatch({type:'loaded'})`；之后消息变化时（`useEffect` 依赖 `state.messages`）`saveConversation`，跳过首次空加载（用一个 `loadedRef` 标志，避免启动瞬间把存储覆盖成空）。
- `send(text)`：若 `state.streaming` 或 `text.trim()` 为空则直接返回；`const assistantId = crypto.randomUUID()`；先 dispatch send，再组装历史 `[...state.messages, {role:'user',content:text.trim()}]`（即 reducer 之后的消息里去掉占位）——实现上取 reducer 用到的同一份历史，避免闭包读到旧 state 的办法：在 dispatch 前用当前 `state.messages` 拼。
- 用 `abortRef` 存当前 `AbortController`；`streamChat({ apiKey, model, messages }, { signal }, cb)`，`cb.onContent → dispatch content`，`onError → dispatch error`，`onDone → dispatch done`。
- Key 与模型从 storage 读取（`loadApiKey(localStorage, sessionStorage)`、`loadSettings(localStorage)`）；没有 Key 时 `dispatch error auth`。
- `stop()`：`abortRef.current?.abort()`。
- `regenerate()`：基于当前最后一条是助手、非 streaming；dispatch `regenerate`，然后用去掉最后一条助手消息后的历史重发。
- `newConversation()`：先 abort，再 dispatch clear。

- [ ] **Step 6: 类型检查与测试**

Run: `npm test && npx tsc --noEmit`
Expected: 全部通过。

- [ ] **Step 7: 提交**

```bash
git add src/hooks
git commit -m "feat: chat state machine and streaming hook"
```

---

### Task 7: 聊天界面

**Files:**
- Create: `src/components/ChatView.tsx`, `src/components/MessageList.tsx`, `src/components/MessageBubble.tsx`, `src/components/Composer.tsx`, `src/components/Markdown.tsx`
- Modify: `src/App.tsx`, `src/styles.css`
- Test: 无（UI 不写单测，按 Step 4 手动验收）

**Interfaces:**
- Consumes: `useChat`（Task 6）。
- Produces: `<ChatView />` 一个组件；`App` 里在无 Key 时用 `KeySetup`，有 Key 时用 `ChatView`。

- [ ] **Step 1: 实现 `src/components/Markdown.tsx`**

- `import Markdown from 'react-markdown'`、`remarkGfm`、`rehypeHighlight`；`import 'highlight.js/styles/github-dark.css'`。
- `components.code`：解构 `{ children, className, node, ...rest }`；判断是否代码块：`className` 含 `language-` 或 `hljs`；代码块渲染为 `<CodeBlock code={String(children).replace(/\n$/, '')} language={match?.[1] ?? ''} />`，否则原样返回 `<code>`。
- `components.a`：加 `target="_blank" rel="noreferrer"`。
- 包一层 `<div className="md">`。

- [ ] **Step 2: 实现 `CodeBlock` 的复制按钮**

放在 `Markdown.tsx` 内：`<pre class="code-block"><button class="copy">复制</button><code>{code}</code></pre>`。点击 `navigator.clipboard.writeText(code)`，成功把按钮文字改成 `已复制`，1.5 秒后复原；失败改成 `复制失败`。

- [ ] **Step 3: 实现其余组件与样式**

- `Composer`：`<textarea>` 自动增高（`rows` 随内容到 6 行封顶），Enter 发送、Shift+Enter 换行；`streaming` 时按钮显示"停止"并调 `stop()`，否则"发送"。
- `MessageBubble`：用户消息纯文本 `white-space: pre-wrap`；助手消息用 `<Markdown>`；空内容的流式助手消息显示光标块 `▍`（带闪烁 CSS）；悬停显示"复制"；助手消息且非 streaming 时显示"重新生成"。
- `MessageList`：按消息渲染，空列表显示引导文字 `问点什么吧`。
- `ChatView`：包住列表 + 输入框；顶部标题、模型名与"新对话"按钮（`newConversation`）。
- 自动滚动：`listRef` 上 `onScroll` 记录 `stickToBottom`（距底 < 80px 为真）；消息变化时若 `stickToBottom` 则滚到底（`useEffect` + `scrollTo({ top: scrollHeight })`）。
- 错误条：`error` 存在时在输入框上方显示 `error.message`，带关闭按钮（关闭仅本地 state 隐藏，不改 reducer）。

样式补充：`.app` 用 `min-height:100vh; display:flex; flex-direction:column; max-width:860px; margin:0 auto`；消息气泡 `max-width:80%`、助手靠左、用户靠右；`.md code` 背景 `--panel`；代码块 `overflow:auto`。

- [ ] **Step 4: 手动验证**

Run: `npm run dev`，填入 Key，发一句"用中文解释什么是流式输出"。Expected：逐字出现；控制台无报错；中文无乱码。

- [ ] **Step 5: 提交**

```bash
git add src/components src/App.tsx src/styles.css
git commit -m "feat: chat UI with markdown streaming and stop"
```

---

### Task 8: Key 引导与设置面板

**Files:**
- Create: `src/components/KeySetup.tsx`, `src/components/SettingsPanel.tsx`
- Modify: `src/App.tsx`, `src/hooks/useChat.ts`（暴露刷新 Key/模型的方法）
- Test: 无（依赖 Task 4 已测的存储逻辑）

**Interfaces:**
- Consumes: `loadApiKey`、`saveApiKey`、`loadSettings`、`saveSettings`、`clearAll`（Task 4）。
- Produces: `useChat` 返回值追加 `settings: Settings`、`setModel(model: ModelId): void`、`setApiKey(key: string, remember: boolean): void`；`hasKey: boolean`。

- [ ] **Step 1: 扩展 `useChat`**

- 挂载时读 `settings` 存 state；`setModel` 写 storage 并 `saveSettings`；`setApiKey` 调 `saveApiKey` 并更新内部的 key ref（`useRef`），流式发起时读 ref 而不是挂载时快照。
- 暴露 `hasKey`（基于 key ref 是否非空）。

- [ ] **Step 2: 实现 `KeySetup.tsx`**

整页卡片：标题"填入你的 DeepSeek API Key"；密码型 `<input>`（可见性切换可选）；复选框"记住这台设备"（默认勾选）；说明文字"Key 只保存在你自己的浏览器里，不会发送到除 DeepSeek 以外的任何服务器"；链接 `https://platform.deepseek.com/api_keys`（新窗口打开）；"开始聊天"按钮，空白 Key 时禁用。提交时 `setApiKey(key, remember)`。

- [ ] **Step 3: 实现 `SettingsPanel.tsx`**

按钮打开浮层：Key 输入（显示当前 Key 的前 6 位 + `…`）；模型选择 `deepseek-flash / deepseek-v4-pro`（附一行说明"flash 更快更便宜；v4-pro 更强"）；"清除本地数据"按钮，点击需二次确认（`window.confirm`），确认后 `clearAll` 并重载页面。

- [ ] **Step 4: `App.tsx` 接线**

`const chat = useChat()`；`chat.hasKey ? <ChatView chat={chat} ?> : <KeySetup onSubmit={chat.setApiKey} />`。把顶部"设置"按钮接到 `SettingsPanel`。

- [ ] **Step 5: 手动验证**

Run: `npm run dev`
Expected：无 Key 时看到引导页；粘贴带换行空格的 Key 也能成功；刷新后 Key 和模型设置保留；取消"记住"后，关闭标签页再打开需要在引导页重新填。

- [ ] **Step 6: 提交**

```bash
git add src/components/KeySetup.tsx src/components/SettingsPanel.tsx src/App.tsx src/hooks/useChat.ts
git commit -m "feat: key onboarding and settings panel"
```

---

### Task 9: 收尾、验收与文档

**Files:**
- Create: `README.md`
- Modify: 无功能代码（修 bug 除外）

- [ ] **Step 1: 写 `README.md`**

内容：项目一句话；截图占位；运行方式（`npm install` / `npm run dev`）；如何拿到 Key；Key 存放策略与风险说明；架构两句话（浏览器直连 + 自写 SSE 解析）；`npm test` 测什么；已知限制（单会话、不裁剪历史、思考模式未展示）。

- [ ] **Step 2: 跑完整测试与构建**

Run: `npm test && npm run build`
Expected：所有测试通过；`dist/` 生成成功。

- [ ] **Step 3: 按验收清单手动过一遍**

1. 中文流式无乱码，逐字出现。
2. 生成中点"停止"，网络请求中断，已生成内容保留。
3. 追问"刚才说的第二点再说一遍"能答对（上下文正确）。
4. 刷新页面，对话和设置还在。
5. 错误 Key → `Key 无效或已过期…`；断网 → `网络连接失败…`；界面不白屏。
6. 代码块高亮、复制可用；"重新生成"可用。
7. 生成中按 Enter 不会发起第二条请求。

- [ ] **Step 4: 检查无 Key 泄露**

Run: `git grep -n "sk-" -- ':!docs' ':!package-lock.json'`
Expected：只有测试里的 `sk-test` 之类假值，无真实 Key。

- [ ] **Step 5: 提交**

```bash
git add README.md
git commit -m "docs: add README and verification notes"
```

---

## 自查记录

- **Spec 覆盖**：Goal 1–8 分别落在 Task 2（流式/中文/停止/长度）、Task 3（错误提示）、Task 4（Key 两档 + 本地保存 + 清除）、Task 5（401/中断/abort）、Task 6（多轮上下文/重新生成/防并发）、Task 7（Markdown/复制/自动滚动）、Task 8（Key 引导/模型切换）、Task 9（验收）。非目标均未出现任务。
- **Review Focus**：5 条均有对应测试（Task 2 两条字节级、Task 2 role-only、Task 4 Key trim、Task 5 无 `[DONE]`）。
- **类型一致性**：`ChatError`/`Message`/`StreamEvent`/`ChatAction` 只在 Task 2、3 定义一次，后续任务只引用。
- **规模**：计划约为设计文档 2 倍长，多数步骤是签名与测试而不是实现正文。
