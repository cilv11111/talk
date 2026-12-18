import { useEffect, useRef, useState } from 'react'
import type { UseChat } from '../hooks/useChat'
import Composer from './Composer'
import MessageList from './MessageList'
import SettingsPanel from './SettingsPanel'

type Props = {
  chat: UseChat
}

/** 给每次错误一个标识：用户关掉一次后，下一次相同文案的错误仍会重新显示 */
function errorKey(error: NonNullable<UseChat['error']>, index: number): string {
  return `${index}:${error.kind}:${error.message}`
}

export default function ChatView({ chat }: Props) {
  const listRef = useRef<HTMLDivElement>(null)
  const stickRef = useRef(true)
  const [dismissed, setDismissed] = useState<string | null>(null)
  const [errorCount, setErrorCount] = useState(0)

  useEffect(() => {
    if (chat.error) setErrorCount((n) => n + 1)
  }, [chat.error])

  // 发送后回到对话区：新消息在往下长，用户应该看到它
  useEffect(() => {
    if (chat.streaming) stickRef.current = true
  }, [chat.streaming])

  // 新对话清空后（以及首次加载）都回到可自动跟随状态
  useEffect(() => {
    if (chat.messages.length === 0) stickRef.current = true
  }, [chat.messages.length])

  useEffect(() => {
    const el = listRef.current
    if (!el || !stickRef.current) return
    el.scrollTop = el.scrollHeight
  }, [chat.messages, chat.error])

  function onScroll() {
    const el = listRef.current
    if (!el) return
    stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
  }

  const errorId = chat.error ? errorKey(chat.error, errorCount) : null
  const showError = chat.error && errorId !== dismissed

  return (
    <div className="chat">
      <header className="topbar">
        <span className="title">DeepSeek 聊天</span>
        <div className="topbar-actions">
          <span className="model-tag">{chat.settings.model}</span>
          <button type="button" onClick={chat.newConversation} disabled={chat.streaming}>
            新对话
          </button>
          <SettingsPanel
            settings={chat.settings}
            apiKey={chat.apiKey}
            onModelChange={chat.setModel}
            onKeyChange={chat.setApiKey}
            onRememberChange={chat.setRememberKey}
          />
        </div>
      </header>

      {chat.restoredFromCorrupt && (
        <div className="notice-bar">
          <span>本地保存的对话读不出来，已开始一段新的对话。</span>
          <button type="button" onClick={chat.dismissRestoreNotice}>
            知道了
          </button>
        </div>
      )}

      <div className="list" ref={listRef} onScroll={onScroll}>
        <MessageList messages={chat.messages} streaming={chat.streaming} onRegenerate={chat.regenerate} />
      </div>

      {showError && (
        <div className={`error-bar ${chat.error!.kind}`}>
          <span>{chat.error!.message}</span>
          <button type="button" onClick={() => setDismissed(errorId)}>
            关闭
          </button>
        </div>
      )}

      <Composer streaming={chat.streaming} onSend={chat.send} onStop={chat.stop} />
    </div>
  )
}
