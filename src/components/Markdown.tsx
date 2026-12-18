import { isValidElement, memo, useState } from 'react'
import type { Components } from 'react-markdown'
import type { ReactNode } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeHighlight from 'rehype-highlight'
import 'highlight.js/styles/github-dark.css'

/** rehype-highlight 会把原始字符串拆成元素节点，这里递归取回纯文本给复制按钮用 */
function rawText(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(rawText).join('')
  if (isValidElement(node)) {
    const element = node as { props: { children?: ReactNode } }
    return rawText(element.props.children)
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

// 这些必须定义在模块作用域：每渲染一次就新建函数，会让代码块被整段卸载重挂，
// 复制按钮状态和横向滚动位置都会在流式输出中不断被重置。
const components: Components = {
  a({ href, children, node: _node, ...rest }) {
    return (
      <a href={href} target="_blank" rel="noreferrer" {...rest}>
        {children}
      </a>
    )
  },
  pre({ children, node: _node, ...rest }) {
    return (
      <div className="code-block">
        <CopyButton code={rawText(children).replace(/\n$/, '')} />
        <pre {...rest}>{children}</pre>
      </div>
    )
  },
}

const remarkPlugins = [remarkGfm]
const rehypePlugins = [rehypeHighlight]

function MarkdownInner({ text }: { text: string }) {
  return (
    <div className="md">
      <ReactMarkdown remarkPlugins={remarkPlugins} rehypePlugins={rehypePlugins} components={components}>
        {text}
      </ReactMarkdown>
    </div>
  )
}

export default memo(MarkdownInner)
