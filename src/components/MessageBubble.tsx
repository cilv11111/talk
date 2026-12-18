import { memo, useState } from 'react'
import type { Message } from '../types'
import Markdown from './Markdown'

type Props = {
  message: Message
  isLive: boolean
  busy: boolean
  onRegenerate: (id: string) => void
}

function MessageBubbleInner({ message, isLive, busy, onRegenerate }: Props) {
  const [copyLabel, setCopyLabel] = useState('复制')
  const isAssistant = message.role === 'assistant'
  const showCaret = isLive && message.content === ''
  const showInterrupted = !isLive && isAssistant && message.incomplete === true

  async function copy() {
    try {
      await navigator.clipboard.writeText(message.content)
      setCopyLabel('已复制')
    } catch {
      setCopyLabel('复制失败')
    }
    setTimeout(() => setCopyLabel('复制'), 1500)
  }

  return (
    <div className={`bubble-row ${isAssistant ? 'assistant' : 'user'}`}>
      <div className={`bubble ${isAssistant ? 'assistant' : 'user'}`}>
        {showCaret ? (
          <span className="caret" aria-label="正在生成" />
        ) : isAssistant ? (
          <Markdown text={message.content} />
        ) : (
          <div className="plain">{message.content}</div>
        )}
        {showInterrupted && <div className="interrupted">已中断，上方内容可能不完整</div>}
      </div>
      {!busy && (
        <div className="bubble-actions">
          <button type="button" onClick={copy}>
            {copyLabel}
          </button>
          {isAssistant && (
            <button type="button" onClick={() => onRegenerate(message.id)}>
              重新生成
            </button>
          )}
        </div>
      )}
    </div>
  )
}

export default memo(MessageBubbleInner)
