// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Composer from './Composer'

afterEach(cleanup)

function setup(streaming: boolean) {
  const onSend = vi.fn()
  const onStop = vi.fn()
  const utils = render(<Composer streaming={streaming} onSend={onSend} onStop={onStop} />)
  return { ...utils, onSend, onStop }
}

describe('Composer', () => {
  it('回车发送，发送后清空输入框', () => {
    const { onSend } = setup(false)
    const area = screen.getByRole('textbox')
    fireEvent.change(area, { target: { value: '你好' } })
    fireEvent.keyDown(area, { key: 'Enter' })
    expect(onSend).toHaveBeenCalledWith('你好')
    expect((area as HTMLTextAreaElement).value).toBe('')
  })

  it('Shift+Enter 换行不发送', () => {
    const { onSend } = setup(false)
    const area = screen.getByRole('textbox')
    fireEvent.change(area, { target: { value: '第一行' } })
    fireEvent.keyDown(area, { key: 'Enter', shiftKey: true })
    expect(onSend).not.toHaveBeenCalled()
  })

  it('输入法组合中按回车不发送', () => {
    const { onSend } = setup(false)
    const area = screen.getByRole('textbox')
    fireEvent.change(area, { target: { value: '拼音输入' } })
    fireEvent.keyDown(area, { key: 'Enter', isComposing: true })
    expect(onSend).not.toHaveBeenCalled()
  })

  it('生成中回车不会发起第二条请求', () => {
    const { onSend } = setup(true)
    const area = screen.getByRole('textbox')
    fireEvent.change(area, { target: { value: '又想问' } })
    fireEvent.keyDown(area, { key: 'Enter' })
    expect(onSend).not.toHaveBeenCalled()
  })

  it('刚切换到停止的瞬间，双击不会把请求停掉', () => {
    const onStop = vi.fn()
    const view = render(<Composer streaming={false} onSend={() => {}} onStop={onStop} />)
    view.rerender(<Composer streaming={true} onSend={() => {}} onStop={onStop} />)
    fireEvent.click(screen.getByRole('button', { name: '停止' }))
    expect(onStop).not.toHaveBeenCalled()
  })

  it('稍后点停止才会真的停', async () => {
    const onStop = vi.fn()
    const view = render(<Composer streaming={false} onSend={() => {}} onStop={onStop} />)
    view.rerender(<Composer streaming={true} onSend={() => {}} onStop={onStop} />)
    await new Promise((r) => setTimeout(r, 300))
    fireEvent.click(screen.getByRole('button', { name: '停止' }))
    expect(onStop).toHaveBeenCalledOnce()
  })
})
