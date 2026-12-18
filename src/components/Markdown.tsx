import { isValidElement, useState } from 'react'
import type { ReactNode } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeHighlight from 'rehype-highlight'
import 'highlight.js/styles/github-dark.css'

/** 从已被高亮插件拆成元素的子节点里取回原始文本，供复制按钮用 */
function rawText(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(rawText).join('')
  if (isValidElement(node)) {
    const props = node.props as { children?: ReactNode }
    return rawText(props.children)
  }
  return ''
}

function CopyButton({ code }: { code: string }) {
  const [label, setLabel] = useState('复制')

  async function copy() {
    try {
      await navigator.clipboard.writeText(code)
      setLabel('已复制')
    } catch {
      setLabel('复制失败')
    }
    setTimeout(() => setLabel('复制'), 1500)
  }

  return (
    <button type="button" className="copy" onClick={copy}>
      {label}
    </button>
  )
}

export default function Markdown({ text }: { text: string }) {
  return (
    <div className="md">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeHighlight]}
        components={{
          a({ href, children, ...rest }) {
            return (
              <a href={href} target="_blank" rel="noreferrer" {...rest}>
                {children}
              </a>
            )
          },
          pre({ children }) {
            return (
              <div className="code-block">
                <CopyButton code={rawText(children).replace(/\n$/, '')} />
                <pre>{children}</pre>
              </div>
            )
          },
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  )
}
