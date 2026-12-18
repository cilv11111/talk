import { useChat } from './hooks/useChat'
import ChatView from './components/ChatView'
import KeySetup from './components/KeySetup'

export default function App() {
  const chat = useChat()
  return (
    <div className="app">
      {chat.hasKey ? (
        <ChatView chat={chat} />
      ) : (
        <KeySetup onSubmit={chat.setApiKey} defaultRemember={chat.settings.rememberKey} />
      )}
    </div>
  )
}
