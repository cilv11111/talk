import { useChat } from './hooks/useChat'
import ChatView from './components/ChatView'

export default function App() {
  const chat = useChat()
  return (
    <div className="app">
      <ChatView chat={chat} />
    </div>
  )
}
