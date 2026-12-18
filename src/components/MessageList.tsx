import type { Message } from '../types'
import MessageBubble from './MessageBubble'

type Props = {
  messages: Message[]
  streaming: boolean
  onRegenerate: (id: string) => void
}

export default function MessageList({ messages, streaming, onRegenerate }: Props) {
  if (messages.length === 0) {
    return <div className="empty">问点什么吧</div>
  }

  const lastIndex = messages.length - 1

  return (
    <>
      {messages.map((message, index) => (
        <MessageBubble
          key={message.id}
          message={message}
          isLive={streaming && index === lastIndex}
          busy={streaming}
          onRegenerate={onRegenerate}
        />
      ))}
    </>
  )
}
