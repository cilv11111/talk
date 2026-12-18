import { useEffect, useRef, useState } from 'react'

type Props = {
  streaming: boolean
  onSend: (text: string) => void
  onStop: () => void
}

/** 双击时第二次点击会落在刚变成“停止”的按钮上，这段时间内忽略它 */
const STOP_ARM_DELAY_MS = 250

export default function Composer({ streaming, onSend, onStop }: Props) {
  const [text, setText] = useState('')
  const areaRef = useRef<HTMLTextAreaElement>(null)
  const streamStartedAt = useRef(0)

  useEffect(() => {
    if (streaming) streamStartedAt.current = Date.now()
  }, [streaming])

  function submit() {
    if (streaming) return
    const trimmed = text.trim()
    if (!trimmed) return
    onSend(trimmed)
    setText('')
    const el = areaRef.current
    if (el) el.style.height = 'auto'
  }

  function stop() {
    if (Date.now() - streamStartedAt.current < STOP_ARM_DELAY_MS) return
    onStop()
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      submit()
    }
  }

  function grow(e: React.FormEvent<HTMLTextAreaElement>) {
    const el = e.currentTarget
    setText(el.value)
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`
  }

  return (
    <div className="composer">
      <textarea
        ref={areaRef}
        rows={1}
        value={text}
        placeholder="输入消息，Enter 发送，Shift+Enter 换行"
        onChange={grow}
        onKeyDown={onKeyDown}
      />
      {streaming ? (
        <button type="button" className="primary stop" onClick={stop}>
          停止
        </button>
      ) : (
        <button type="button" className="primary" onClick={submit} disabled={!text.trim()}>
          发送
        </button>
      )}
    </div>
  )
}
