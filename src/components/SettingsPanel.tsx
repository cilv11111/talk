import { useState } from 'react'
import type { ModelId } from '../types'
import type { Settings } from '../storage/local'
import { clearAll } from '../storage/local'

type Props = {
  settings: Settings
  apiKey: string | null
  onModelChange: (model: ModelId) => void
  onKeyChange: (key: string, remember: boolean) => void
  onRememberChange: (remember: boolean) => void
}

export default function SettingsPanel({ settings, apiKey, onModelChange, onKeyChange, onRememberChange }: Props) {
  const [open, setOpen] = useState(false)
  const [draftKey, setDraftKey] = useState('')

  function saveKey() {
    if (!draftKey.trim()) return
    onKeyChange(draftKey, settings.rememberKey)
    setDraftKey('')
  }

  function clearData() {
    if (!window.confirm('清除后本地对话与 Key 都会删除，确定吗？')) return
    // 先断开正在进行中的请求和待写定时器，避免清除后又把数据写回来
    window.dispatchEvent(new Event('pagehide'))
    clearAll(localStorage, sessionStorage)
    window.location.reload()
  }

  return (
    <div className="settings">
      <button type="button" onClick={() => setOpen((v) => !v)}>
        设置
      </button>

      {open && (
        <div className="settings-panel">
          <section>
            <label className="field-label">API Key</label>
            <p className="current-key">{apiKey ? `${apiKey.slice(0, 6)}…` : '未设置'}</p>
            <div className="key-field">
              <input
                type="password"
                value={draftKey}
                onChange={(e) => setDraftKey(e.target.value)}
                placeholder="填入新 Key 以替换"
                autoComplete="off"
                spellCheck={false}
              />
              <button type="button" onClick={saveKey} disabled={!draftKey.trim()}>
                保存
              </button>
            </div>
            <label className="remember">
              <input
                type="checkbox"
                checked={settings.rememberKey}
                onChange={(e) => onRememberChange(e.target.checked)}
              />
              记住这台设备
            </label>
          </section>

          <section>
            <label className="field-label">模型</label>
            <select value={settings.model} onChange={(e) => onModelChange(e.target.value as ModelId)}>
              <option value="deepseek-flash">deepseek-flash（更快更便宜）</option>
              <option value="deepseek-v4-pro">deepseek-v4-pro（更强）</option>
            </select>
          </section>

          <section>
            <button type="button" className="danger" onClick={clearData}>
              清除本地数据
            </button>
          </section>
        </div>
      )}
    </div>
  )
}
