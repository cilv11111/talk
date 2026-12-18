# DeepSeek 流式聊天：设计文档

日期：2026-12-18
状态：待审阅

## 1. 意图与"为什么"

这是用来练习 vibecoding 的项目：由人和 AI 一起，把一个能真正用起来的软件从零做出来，并在过程中尽量多遇到真实工程里会撞上的问题。

所以"成功"不是功能多少，而是：

- 整条链路自己写出来、看得懂：浏览器 → DeepSeek 流式接口 → 逐块解析 → 界面逐字渲染。
- 踩到并解决几类真实问题：SSE 手工解析、UTF-8 多字节截断、中断请求、Key 缺失/错误、网络断流、状态持久化。
- 代码规模小到 AI 改完你能读得完、读得懂。

不是给别人上线用的产品，不需要账号体系、计费、并发或服务器部署。

## 2. 用户与场景

只有一个用户：项目作者本人（及拿到本仓库的人）。典型使用：

1. 第一次打开 → 看到填入 API Key 的引导页。
2. 填 Key 后进入聊天，输入问题，回复逐字流出，随时可以点"停止"。
3. 问代码类问题时，回复以 Markdown 渲染，代码块高亮、可一键复制。
4. 刷新页面，对话还在。
5. Key 填错了、额度用完了、网络断了，都能看懂发生了什么，而不是白屏。

## 3. 目标 / 非目标 / 反目标

### 目标（v1 必须做到）

- 单会话多轮聊天，流式渲染，中文正常显示，无乱码。
- 停止生成（中断上游请求，已输出内容保留）。
- 用户自行输入并管理 DeepSeek API Key；可"记住"也可"仅本次会话"。
- 设置中可切换模型：`deepseek-flash`（默认，快且便宜）/ `deepseek-v4-pro`。
- Markdown + 代码高亮渲染；每条消息可复制；助手消息可"重新生成"。
- 对话与设置存浏览器本地，刷新不丢。
- 明确的错误提示：401 / 402 / 429 / 5xx / 网络中断 / 流被截断。
- 代码浅显直白，核心流式逻辑集中在一个可单测的纯函数里。

### 非目标（v1 不做，但预留位置）

- 多会话列表、会话标题、会话切换（第三档功能）。
- 思考模式（`reasoning_content`）的展开 UI；v1 默认 `thinking: {type: "disabled"}`，请求层预留参数位。
- 文件/图片上传、语音、联网工具、系统提示词编辑。
- 后端服务、部署、多用户、Key 服务端托管。
- 深色/浅色主题切换（先定一套）。
- 国际化。

### 反目标（即使做出来也算失败）

- 引入重型脚手架/UI 框架/状态库，让核心链路被框架遮住、看不懂。
- 为了"功能多"把时间花在 CRUD 界面上，流式本身反而没做扎实。
- 代码里出现看不懂的黑盒抽象，"能跑但不知道为什么能跑"。

## 4. 约束（已核实的事实）

- DeepSeek Chat Completions：`POST https://api.deepseek.com/chat/completions`，OpenAI 兼容格式。
- 模型名当前为 `deepseek-flash`、`deepseek-v4-pro`（以此为准，不写 `deepseek-chat` 之类旧名）。
- `stream: true` 返回 SSE 增量，结束帧为 `data: [DONE]`；最后一个内容块带 `usage`。
- 浏览器可直连：实测 CORS 预检返回 `Access-Control-Allow-Origin` 回显来源，并允许 `authorization` 请求头。**因此 v1 不需要后端。**
- 纯前端直连意味着 Key 会存在于浏览器端：这是被接受、并被界面明示的风险。
- 本机：Node 24 / npm 11，Windows 11 + Git Bash。
- 仓库尚未 `git init`（文档路径按约定放在 `docs/superpowers/specs/`，首次提交时一并初始化）。

## 5. 方案对比

| 方案 | 形态 | 代价 |
| --- | --- | --- |
| **A（选定）** | 浏览器直接 fetch DeepSeek，自写 SSE 解析 | Key 暴露在浏览器端；服务端策略若变需补代理 |
| B | 前端 + 薄 Node 代理转发 | 多一层进程与两段流，调试面变大，偏离练习重点 |
| C | `openai` SDK 直连 | SDK 代做流式解析，正好练不到核心 |

选择 A 的理由：练习重点是流式解析、前端状态、错误处理；A 把这些全部留在自己手里，且启动只需一条 `npm run dev`。A → B 的迁移成本很低（加开发代理即可）。

## 6. 设计

### 6.1 技术栈（作者决定）

- Vite + React 19 + TypeScript。
- 样式：单个 CSS 文件 + CSS 自定义属性，不引入 Tailwind 或组件库。规模小，手写足够。
- Markdown：`react-markdown` + `remark-gfm`；代码高亮：`rehype-highlight`（体积小于 shiki）。
- 测试：`vitest`，只测纯逻辑（SSE 解析、存储读写、错误归类），不测 UI 交互。
- 不引入状态库：`useReducer` + 一个自定义 hook `useChat`。

### 6.2 页面结构

```
┌──────────────────────────────────────────────┐
│ DeepSeek 聊天          [模型 ▾] [设置] [新对话] │
├──────────────────────────────────────────────┤
│                                              │
│            你：帮我解释一下这段代码            │
│                                              │
│      助手：这段的逻辑是先……                    │
│            ```js                             │
│            代码块（带复制按钮）                 │
│            ```                               │
│             ▍                                 │
│                                              │
│  ┌──────────────────────────────────────┐    │
│  │ ! Key 无效或已过期，请到设置中检查       │    │  ← 错误条
│  └──────────────────────────────────────┘    │
├──────────────────────────────────────────────┤
│ [ 输入框…………………………………… ]  [停止] / [发送] │
└──────────────────────────────────────────────┘
```

- 首次打开且无 Key：整页换成引导卡片（Key 输入框、是否记住、说明"Key 只保存在你自己的浏览器里"、前往获取 Key 的链接）。
- 设置面板：Key 修改、模型选择、清除本地数据。
- 每条消息悬停显示：复制；助手消息额外有重新生成。
- 生成中：输入框可继续打字但不能发送；按钮变"停止"。
- 用户上滑阅读时暂停自动滚动，回到底部恢复。

### 6.3 代码结构

```
src/
  main.tsx / App.tsx
  api/
    chat.ts          // buildRequest + fetch 流 + AbortController
    sse.ts           // 纯函数：TextDecoder → 切帧 → JSON 解析（单测目标）
    errors.ts        // 状态码 / 网络异常 / 截断 → 中文提示（单测目标）
  hooks/
    useChat.ts       // messages、streaming、send、stop、regenerate
  storage/
    local.ts         // localStorage / sessionStorage 读写、版本号、容错（单测目标）
  components/
    ChatView / MessageList / MessageBubble / Composer / SettingsPanel / KeySetup
  styles.css
```

### 6.4 流式处理（核心）

1. `fetch(url, { method:'POST', headers:{ Authorization: 'Bearer '+key, 'Content-Type':'application/json' }, body, signal })`。
2. 非 2xx：读响应体拿 message，走 `errors.ts` 映射成中文提示，**不进入流式**。
3. `res.body.getReader()` + `TextDecoder('utf-8', { stream: true })` 逐块解码——必须开启 `stream: true`，否则中文会在 UTF-8 多字节边界被切坏。
4. 按空行切分 SSE 帧；忽略 `:` 开头的注释/心跳行；取 `data:` 后的 JSON；`data: [DONE]` 结束。
5. 取 `choices[0].delta.content` 追加到当前助手消息；`finish_reason` 为 `length` 时提示"已达长度上限"。
6. 流读完但没有 `[DONE]`：视为连接中断，保留已输出内容并提示。
7. 用户点"停止"：`AbortController.abort()`，按用户主动停止处理，不显示为错误。
8. 每块追加到 UI 用 rAF 合批，避免每 token 一次 render 造成卡顿（若实测不卡可去掉）。

### 6.5 请求构造

- `messages`：当前会话全部消息，`{role, content}`（去除 UI 侧的 id/状态等字段）。
- `stream: true`；`thinking: {type:'disabled'}`；`model` 取设置。
- 多轮历史过长时不裁剪（v1），只在设计里注明：后续由实现者决定截断策略（如保留最近 N 条）。

### 6.6 本地存储

- `ds-chat:conversation`：消息数组 + 更新时间（自动保存，防抖）。
- `ds-chat:settings`：模型、是否记住 Key。
- Key：勾选"记住"→ `localStorage['ds-chat:apiKey']`；否则 `sessionStorage['ds-chat:apiKey']`。
- 读写都 try/catch；解析失败或版本不符则丢弃并提示，不白屏。
- "新对话"清空会话与对应存储。

### 6.7 错误对照

| 情况 | 提示 |
| --- | --- |
| 未填 Key / 401 | Key 无效或已过期，请到设置中检查 |
| 402 | 账户余额不足，请到 DeepSeek 平台充值 |
| 429 | 请求太频繁，请稍后再试 |
| 400 `Content Exists Risk` | 内容未通过平台审核 |
| 5xx | DeepSeek 服务异常，请稍后再试 |
| fetch 抛 TypeError | 网络连接失败，请检查网络或代理 |
| 无 `[DONE]` 结束 | 连接中断，已保留已生成的内容 |
| `AbortError` | 不提示（用户主动停止） |

## 7. 验收标准

1. `npm run dev` 启动，填入 Key 后能完成一次中文问答，回复逐字出现，无乱码。
2. 生成中按"停止"，网络请求确实被中断，已生成内容保留。
3. 多轮对话能记住上下文（追问"刚才第二个点再说一遍"能答对）。
4. 刷新页面，对话和设置都还在。
5. 用错误 Key 实测出 401 提示；断网/关代理实测出网络错误提示；两种情况界面都不崩。
6. 代码块高亮正常、复制按钮可复制原始代码。
7. `sse.ts` / `errors.ts` / `local.ts` 有通过的单元测试。
8. 全仓库无硬编码 Key，无 `console.log` 打印 Key。

## 8. 留给实现者的判断

- 具体配色与排版（以克制、可读为准；不用组件库）。
- 自动滚动阈值、rAF 合批的取舍。
- 历史消息截断策略（何时、保留多少条）。
- `react-markdown` 组件映射的细节（代码块复制按钮的实现方式）。
- 是否需要开发期 `vite` 代理（v1 直连，不需要）。
