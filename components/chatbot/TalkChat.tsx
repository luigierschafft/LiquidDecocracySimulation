'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import ReactMarkdown from 'react-markdown'
import { splitFollowUps } from './TopicGuideChat'

type Draft = { title: string; description: string }
type Msg = {
  role: 'user' | 'assistant'
  content: string
  topics?: { id: string; title: string }[]
  draft?: Draft | null
}

const STARTERS = ['What topics are there?', 'I want to start a new topic', 'What is new right now?', 'Help me find a topic']

/** What we send back to the model: the text plus what the buttons showed, so "the first one" still makes sense. */
function forModel(m: Msg) {
  let c = m.content
  if (m.topics?.length) c += `\n(Shown topics: ${m.topics.map((t) => t.title).join('; ')})`
  if (m.draft) c += `\n(Draft new topic: ${m.draft.title} — ${m.draft.description})`
  return { role: m.role, content: c }
}

const ARG_RE = /\b(pro|contra|kontra|for and against|pros and cons|arguments?|argumente?|dafür|dagegen)\b/i

/** If the person asked about pro/contra before this answer, open the topic chat with that question. */
function argQuestion(messages: Msg[], answerIndex: number) {
  for (let j = answerIndex - 1; j >= 0; j--) {
    if (messages[j].role === 'user') {
      return ARG_RE.test(messages[j].content) ? `?q=${encodeURIComponent('What are the arguments for and against?')}` : ''
    }
  }
  return ''
}

export function TalkChat() {
  const [messages, setMessages] = useState<Msg[]>([])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const bottomRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [messages, loading])

  async function send(text: string) {
    const q = text.trim()
    if (!q || loading) return
    const next: Msg[] = [...messages, { role: 'user', content: q }]
    setMessages(next)
    setInput('')
    setError(null)
    setLoading(true)
    try {
      const res = await fetch('/api/talk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: next.map(forModel) }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.answer) throw new Error(data.error || 'Something went wrong.')
      setMessages([...next, { role: 'assistant', content: data.answer, topics: data.topics ?? [], draft: data.draft ?? null }])
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.')
    } finally {
      setLoading(false)
      inputRef.current?.focus()
    }
  }

  const last = messages[messages.length - 1]
  const chips = !messages.length ? STARTERS : last?.role === 'assistant' ? splitFollowUps(last.content).followUps : []

  return (
    <div className="rounded-2xl border border-foreground/10 bg-white shadow-sm flex flex-col">
      <div className="p-4 space-y-3 min-h-[320px] max-h-[65vh] overflow-y-auto">
        <div className="flex justify-start">
          <div className="max-w-[90%] rounded-2xl rounded-bl-sm bg-sand/40 px-3 py-2 text-sm text-foreground">
            Hi, I&apos;m Mungo! What would you like to talk about today? Tell me a topic you&apos;re curious about,
            or tell me about an idea and I&apos;ll help you start a new topic.
          </div>
        </div>

        {messages.map((m, i) =>
          m.role === 'user' ? (
            <div key={i} className="flex justify-end">
              <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-accent text-white px-3 py-2 text-sm whitespace-pre-wrap">{m.content}</div>
            </div>
          ) : (
            <div key={i} className="flex flex-col items-start gap-2">
              <div className="max-w-[90%] rounded-2xl rounded-bl-sm bg-sand/40 px-3 py-2 text-sm text-foreground [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:my-1">
                <ReactMarkdown>{splitFollowUps(m.content).body}</ReactMarkdown>
              </div>

              {m.topics?.map((t) => (
                <Link
                  key={t.id}
                  href={`/chatbot/${t.id}${argQuestion(messages, i)}`}
                  className="max-w-[90%] w-full sm:w-auto rounded-xl border border-accent/40 bg-white px-4 py-2.5 text-sm hover:bg-accent/5 transition-colors"
                >
                  <span className="text-xs text-foreground/50 block">Talk about</span>
                  <span className="font-semibold text-accent">{t.title} →</span>
                </Link>
              ))}

              {m.draft && (
                <div className="max-w-[90%] w-full rounded-xl border-2 border-dashed border-teal-300 bg-teal-50/60 px-4 py-3 space-y-1.5">
                  <p className="text-xs font-semibold text-teal-700 uppercase tracking-wide">Draft for a new topic</p>
                  <p className="font-semibold text-foreground">{m.draft.title}</p>
                  {m.draft.description && <p className="text-sm text-foreground/70 leading-relaxed">{m.draft.description}</p>}
                  <div className="flex flex-wrap gap-2 pt-1">
                    <Link
                      href={`/proposals/new?${new URLSearchParams({ title: m.draft.title, description: m.draft.description })}`}
                      className="btn-primary text-sm px-4 py-2"
                    >
                      Create this topic
                    </Link>
                    <button
                      onClick={() => {
                        setInput('Please change the draft: ')
                        inputRef.current?.focus()
                      }}
                      className="text-sm px-3 py-2 rounded-xl border border-foreground/15 hover:bg-sand/40"
                    >
                      Change it
                    </button>
                  </div>
                  <p className="text-xs text-foreground/50">Opens the form with this text. You choose the area and publish it yourself.</p>
                </div>
              )}
            </div>
          )
        )}
        {loading && <div className="text-sm text-foreground/50">Mungo is thinking…</div>}
        {error && <div className="text-sm text-red-600">{error}</div>}
        <div ref={bottomRef} />
      </div>

      {chips.length > 0 && !loading && (
        <div className="flex flex-wrap gap-2 px-4 pb-3">
          {chips.map((c) => (
            <button key={c} onClick={() => send(c)} className="text-xs rounded-full border border-accent/40 text-accent px-3 py-1.5 hover:bg-accent/10 text-left">
              {c}
            </button>
          ))}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault()
          send(input)
        }}
        className="flex gap-2 border-t border-foreground/10 p-3"
      >
        <input
          ref={inputRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="What do you want to talk about?"
          maxLength={1500}
          autoFocus
          className="flex-1 rounded-xl border border-foreground/15 px-3 py-2 text-sm focus:outline-none focus:border-accent"
        />
        <button type="submit" disabled={loading || !input.trim()} className="btn-primary px-4 py-2 text-sm disabled:opacity-50">
          Send
        </button>
      </form>
    </div>
  )
}
