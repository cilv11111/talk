# DeepSeek 流式聊天

一个单页应用：填入你自己的 DeepSeek API Key，对话回复像打字一样逐字流出。为练习 vibecoding 而写——链路短、代码少、每一段都能读懂。

## 运行

```bash
npm install
npm run dev
```

打开终端里给出的地址，填入 Key 即可。Key 从 [platform.deepseek.com/api_keys](https://platform.deepseek.com/api_keys) 获取。

```bash
npm test    # 纯函数的单元测试（SSE 解析、错误归类、存储、状态机）
npm run build
```

## 它是怎么工作的

```
浏览器 ──fetch──> api.deepseek.com/chat/completions (stream: true)
   │                     │
   │                 SSE 增量帧
   │                     ▼
   └── getReader() ──> TextDecoder(stream) ──> 自写 SSE 解析器 ──> 逐块追加到气泡
```

没有后端。DeepSeek 的接口允许浏览器跨域直连，所以 Key 由浏览器直接发给 DeepSeek。

**Key 放在哪**：勾选"记住这台设备"时存在 `localStorage`，否则只存在 `sessionStorage`（关掉标签页就没了）。任何能在本页运行的脚本都能读到它——这是纯前端直连的代价，适合个人使用，不适合拿去部署成公开服务。

## 代码地图

| 文件 | 职责 |
| --- | --- |
| `src/api/sse.ts` | 把字节流切成 SSE 帧并解析成增量事件。中文防截断就靠这里的 `TextDecoder` 流模式 |
| `src/api/chat.ts` | 发请求、读流、串起解析器和回调，处理 401 / 断流 / 主动停止 |
| `src/api/errors.ts` | 状态码和异常到中文提示的映射 |
| `src/storage/local.ts` | localStorage / sessionStorage 读写，带版本号与损坏兜底 |
| `src/hooks/chatReducer.ts` | 聊天状态机（纯函数） |
| `src/hooks/useChat.ts` | 把上面这些接到 React |
| `src/components/` | 界面 |

## 已知限制

- 单会话，没有会话列表。
- 多轮历史不裁剪，长对话最终会超出模型上下文。
- 不展示思考模式（请求里固定 `thinking: disabled`）。
- 不支持文件、图片、语音、联网工具。
