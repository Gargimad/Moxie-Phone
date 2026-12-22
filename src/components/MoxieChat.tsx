import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Bot, Send, Sparkles } from 'lucide-react';
import { account, type MoxieUser } from '../lib/appwrite';
import './moxie-chat.css';

type ChatMessage = { role: 'user' | 'assistant'; content: string };

const suggestions = [
  'How do I find and sign up for an opportunity?',
  'Where can I see my upcoming volunteer events?',
  'How do bookmarks and Volunteer Match work?'
];

export default function MoxieChat({ user }: { user: MoxieUser }) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, busy]);

  async function sendMessage(question = draft) {
    const content = question.trim();
    if (!content || busy) return;

    const nextMessages = [...messages, { role: 'user' as const, content }];
    setMessages(nextMessages);
    setDraft('');
    setError('');
    setBusy(true);

    try {
      const { jwt } = await account.createJWT();
      const response = await fetch('/api/moxie-chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${jwt}`
        },
        body: JSON.stringify({ messages: nextMessages.slice(-10) })
      });
      const responseText = await response.text();
      let result: { answer?: unknown; error?: unknown } | null = null;
      try {
        result = responseText ? JSON.parse(responseText) as { answer?: unknown; error?: unknown } : null;
      } catch {
        result = null;
      }
      if (!result || typeof result !== 'object') {
        throw new Error(`Chat service returned an invalid response (HTTP ${response.status}). Confirm the Vercel API route is deployed and check its function logs.`);
      }
      if (!response.ok) {
        throw new Error(typeof result.error === 'string' ? result.error : 'Moxie could not answer right now. Please try again.');
      }
      if (typeof result.answer !== 'string' || !result.answer.trim()) {
        throw new Error('Moxie returned an empty answer. Please try again.');
      }
      const answer = result.answer.trim();
      setMessages(current => [...current, { role: 'assistant', content: answer }]);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not reach Moxie. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  return <div className="moxie-chat">
    <header className="page-heading">
      <div>
        <div className="eyebrow">YOUR MOXIE GUIDE</div>
        <h1>Chat with Moxie</h1>
        <p>Ask questions about using Moxie and finding volunteer opportunities.</p>
      </div>
    </header>

    <section className="moxie-chat-panel" aria-label="Chat with Moxie">
      <div className="moxie-chat-messages" aria-live="polite">
        {!messages.length&&<div className="moxie-chat-welcome">
          <div className="moxie-chat-avatar"><Sparkles size={22}/></div>
          <h2>Hi there! How can I help?</h2>
          <p>I'm here to guide you around Moxie. Try asking about opportunities, signups, bookmarks, or your calendar.</p>
          <div className="moxie-chat-suggestions">{suggestions.map(suggestion=><button type="button" key={suggestion} disabled={busy} onClick={()=>void sendMessage(suggestion)}>{suggestion}<ArrowRight size={14}/></button>)}</div>
        </div>}
        {messages.map((message,index)=><article className={`moxie-chat-message ${message.role}`} key={`${index}-${message.role}`}>
          <span className="moxie-chat-message-icon">{message.role==='assistant'?<Bot size={16}/>:user.role==='org'?'O':'Y'}</span>
          <p>{message.content}</p>
        </article>)}
        {busy&&<div className="moxie-chat-message assistant"><span className="moxie-chat-message-icon"><Bot size={16}/></span><p className="moxie-chat-typing">Moxie is thinking…</p></div>}
        <div ref={bottomRef}/>
      </div>
      <div className="moxie-chat-compose-wrap">
        {error&&<div className="error-box moxie-chat-error" role="alert">{error}</div>}
        <form className="moxie-chat-compose" onSubmit={event=>{event.preventDefault();void sendMessage()}}>
          <label className="sr-only" htmlFor="moxie-chat-question">Your question</label>
          <textarea id="moxie-chat-question" value={draft} onChange={event=>setDraft(event.target.value)} maxLength={1500} rows={2} placeholder="Ask Moxie a question…" disabled={busy}/>
          <button type="submit" className="primary-btn" disabled={busy||!draft.trim()} aria-label="Send message">{busy?'Thinking…':'Send'} <Send size={15}/></button>
        </form>
        <p className="moxie-chat-privacy">AI answers can be mistaken. Messages are sent to Groq to generate replies and aren’t saved in Moxie chat history. Don’t include passwords or private information.</p>
      </div>
    </section>
  </div>;
}
