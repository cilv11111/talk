import { useState } from 'react'

type Props = {
  onSubmit: (key: string, remember: boolean) => void
  defaultRemember: boolean
}

export default function KeySetup({ onSubmit, defaultRemember }: Props) {
  const [key, setKey] = useState('')
  const [remember, setRemember] = useState(defaultRemember)
  const [visible, setVisible] = useState(false)

  function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!key.trim()) return
    onSubmit(key, remember)
  }

  return (
    <div className="setup">
      <form className="setup-card" onSubmit={submit}>
        <h1>填入你的 DeepSeek API Key</h1>
        <p className="hint">
          还没有 Key？到
          <a href="https://platform.deepseek.com/api_keys" target="_blank" rel="noreferrer">
            DeepSeek 开放平台
          </a>
          创建一个。
        </p>

        <div className="key-field">
          <input
            type={visible ? 'text' : 'password'}
            value={key}
            onChange={(e) => setKey(e.target.value)}
            placeholder="sk-…"
            autoFocus
            autoComplete="off"
            spellCheck={false}
          />
          <button type="button" onClick={() => setVisible((v) => !v)}>
            {visible ? '隐藏' : '显示'}
          </button>
        </div>

        <label className="remember">
          <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
          记住这台设备
        </label>

        <p className="privacy">Key 只保存在你自己的浏览器里，不会发送到除 DeepSeek 以外的任何服务器。</p>

        <button type="submit" className="primary start" disabled={!key.trim()}>
          开始聊天
        </button>
      </form>
    </div>
  )
}
