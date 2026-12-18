import type { Message } from '../types'
import MessageBubble from './MessageBubble'

type Props = {
  messages: Message[]
  streaming: boolean
  onRegenerate: () => void
}

export default function MessageList({ messages, streaming, onRegenerate }: Props) {
  if (messages.length === 0) {
    return <div className="empty">问点什么吧</div>
  }

  return (
    <>
      {messages.map((message) => (
        <MessageBubble
          key={message.id}
          message={message}
          streaming={streaming && message === messages[messages.length - 1]}
          onRegenerate={onRegenerate}
        />
      ))}
    </>
  )
}
