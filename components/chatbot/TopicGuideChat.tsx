'use client'

import { useEffect, useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import { StatementSwiper } from '@/components/play/StatementSwiper'
import { StatementList } from '@/components/discussion/StatementList'

type Msg = { role: 'user' | 'assistant'; content: string; widget?: 'statements' | 'list' | null }
type Statement = { id: string; text: string }
type ArgNode = { id: string; statement_id: string; type: 'pro' | 'contra'; text: string }

const STARTERS = [
  'What is this topic about?',
  'What are the arguments for and against?',
  'Which proposals are there?',
  'Explain the terms used here simply.',
]

/** Pull "→ question" lines out of an answer so they can be shown as tap-able chips. */
export function splitFollowUps(text: string) {
  const followUps: string[] = []
  const body = text
    .split('\n')
    .filter((line) => {
      const m = line.match(/^\s*(?:[-*]\s*)?→\s*(.+)$/)
      if (m) followUps.push(m[1].replace(/\*\*/g, '').trim())
      return !m
    })
    .join('\n')
    .trim()
  return { body, followUps: followUps.slice(0, 3) }
}

export function TopicGuideChat({
  topicId,
  topicTitle,
  statements,
  nodes,
  initialQuestion,
  listStatements,
  userId,
}: {
  topicId: string
  topicTitle: string
  statements: Statement[]
  nodes: ArgNode[]
  initialQuestion?: string
  listStatements: any[]
  userId: string | null
}) {
  const [messages, setMessages] = useState<Msg[]>([])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const bottomRef = useRef<HTMLDivElement>(null)

  // Coming from Talk with a question (e.g. "show me pro and contra"): ask it right away
  const asked = useRef(false)
  useEffect(() => {
    if (initialQuestion && !asked.current) {
      asked.current = true
      send(initialQuestion)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialQuestion])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [messages, loading])

  function showList() {
    setMessages((m) => [
      ...m,
      { role: 'user', content: 'Show me all statements as a list' },
      {
        role: 'assistant',
        content: 'Here are all statements, the most-rated and best-rated first. Scroll down to read and rate them.',
        widget: 'list',
      },
    ])
  }

  async function send(text: string, mode?: 'summary') {
    const q = text.trim()
    if (!q || loading) return
    const next: Msg[] = [...messages, { role: 'user', content: q }]
    setMessages(next)
    setInput('')
    setError(null)
    setLoading(true)
    try {
      const res = await fetch('/api/topic-guide', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topicId, mode, messages: next.map(({ role, content }) => ({ role, content })) }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.answer) throw new Error(data.error || 'Something went wrong.')
      setMessages([...next, { role: 'assistant', content: data.answer, widget: data.widget ?? null }])
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.')
    } finally {
      setLoading(false)
    }
  }

  const last = messages[messages.length - 1]
  const chips = !messages.length
    ? STARTERS
    : last?.role === 'assistant'
      ? splitFollowUps(last.content).followUps
      : []

  return (
    <div className="rounded-2xl border border-foreground/10 bg-white shadow-sm flex flex-col">
      <div className="p-4 space-y-3 min-h-[260px] max-h-[75vh] overflow-y-auto">
        {!messages.length && (
          <div className="text-sm text-foreground/70 bg-sand/40 rounded-xl px-3 py-2">
            Hi, I&apos;m Mungo. Ask me anything about <strong>{topicTitle}</strong>. I only use what people
            have actually written in this discussion, and I won&apos;t tell you how to vote.
          </div>
        )}
        {messages.map((m, i) =>
          m.role === 'user' ? (
            <div key={i} className="flex justify-end">
              <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-accent text-white px-3 py-2 text-sm whitespace-pre-wrap">
                {m.content}
              </div>
            </div>
          ) : (
            <div key={i} className="flex flex-col items-start gap-3">
              <div className="max-w-[90%] rounded-2xl rounded-bl-sm bg-sand/40 px-3 py-2 text-sm text-foreground [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:my-1">
                <ReactMarkdown>{splitFollowUps(m.content).body}</ReactMarkdown>
              </div>
              {m.widget === 'statements' && (
                <div className="w-full flex justify-center rounded-2xl bg-[#f5f0eb] border border-amber-200/60 px-3 py-5">
                  <StatementSwiper statements={statements} nodes={nodes} topicId={topicId} topicTitle={topicTitle} />
                </div>
              )}
              {m.widget === 'statements' && i === messages.length - 1 && !loading && (
                <div className="flex flex-wrap gap-2">
                  <button onClick={showList} className="text-sm rounded-xl border border-accent/40 bg-white text-accent px-3 py-2 hover:bg-accent/10">
                    📋 Show all statements as a list
                  </button>
                  <button
                    onClick={() => send('Summarize the pro and contra arguments for me as text.', 'summary')}
                    className="text-sm rounded-xl border border-accent/40 bg-white text-accent px-3 py-2 hover:bg-accent/10"
                  >
                    ✍️ Summarize pro &amp; contra as text
                  </button>
                </div>
              )}
              {m.widget === 'list' && (
                <div className="w-full rounded-2xl bg-[#f5f0eb] border border-amber-200/60 p-3">
                  <StatementList statements={listStatements} userId={userId} topicId={topicId} />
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
            <button
              key={c}
              onClick={() => send(c)}
              className="text-xs rounded-full border border-accent/40 text-accent px-3 py-1.5 hover:bg-accent/10 text-left"
            >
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
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask Mungo…"
          maxLength={1500}
          className="flex-1 rounded-xl border border-foreground/15 px-3 py-2 text-sm focus:outline-none focus:border-accent"
        />
        <button type="submit" disabled={loading || !input.trim()} className="btn-primary px-4 py-2 text-sm disabled:opacity-50">
          Send
        </button>
      </form>
    </div>
  )
}
