import { useEffect, useRef, useState } from 'react'
import type { UseChat } from '../hooks/useChat'
import Composer from './Composer'
import MessageList from './MessageList'
import SettingsPanel from './SettingsPanel'

type Props = {
  chat: UseChat
}

export default function ChatView({ chat }: Props) {
  const listRef = useRef<HTMLDivElement>(null)
  const stickRef = useRef(true)
  const [dismissedError, setDismissedError] = useState(false)

  useEffect(() => {
    if (!chat.error) setDismissedError(false)
  }, [chat.error])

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
          />
        </div>
      </header>

      <div className="list" ref={listRef} onScroll={onScroll}>
        <MessageList messages={chat.messages} streaming={chat.streaming} onRegenerate={chat.regenerate} />
      </div>

      {chat.error && !dismissedError && (
        <div className={`error-bar ${chat.error.kind}`}>
          <span>{chat.error.message}</span>
          <button type="button" onClick={() => setDismissedError(true)}>
            关闭
          </button>
        </div>
      )}

      <Composer streaming={chat.streaming} onSend={chat.send} onStop={chat.stop} />
    </div>
  )
}
