'use client'

import { useEffect, useRef, useState } from 'react'
import Image from 'next/image'
import ReactMarkdown from 'react-markdown'

type Msg = { role: 'user' | 'assistant'; content: string }

const STARTERS = ['What is the Auroville Charter?', 'Who decides in Auroville?', 'What is the Green Belt?']

/** Small chat at the bottom of a discussion: general questions about Auroville, answered from the knowledge base. */
export function AurovilleInfoChat() {
  const [messages, setMessages] = useState<Msg[]>([])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const boxRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    boxRef.current?.scrollTo({ top: boxRef.current.scrollHeight, behavior: 'smooth' })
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
      const res = await fetch('/api/auroville-info', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: next }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.answer) throw new Error(data.error || 'Something went wrong.')
      setMessages([...next, { role: 'assistant', content: data.answer }])
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <section className="rounded-2xl border border-amber-200/70 bg-gradient-to-b from-amber-50/70 to-white shadow-sm">
      <div className="flex items-center gap-3 px-4 pt-4">
        <Image src="/mongoose.png" alt="Mungo" width={44} height={44} className="shrink-0" />
        <div>
          <h2 className="font-bold text-foreground leading-tight">Questions about Auroville?</h2>
          <p className="text-xs text-foreground/60">Mungo answers from the Auroville knowledge base, only about Auroville.</p>
        </div>
      </div>

      {(messages.length > 0 || loading || error) && (
        <div ref={boxRef} className="px-4 pt-3 space-y-2 max-h-80 overflow-y-auto">
          {messages.map((m, i) =>
            m.role === 'user' ? (
              <div key={i} className="flex justify-end">
                <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-accent text-white px-3 py-2 text-sm whitespace-pre-wrap">{m.content}</div>
              </div>
            ) : (
              <div key={i} className="flex justify-start">
                <div className="max-w-[90%] rounded-2xl rounded-bl-sm bg-sand/50 px-3 py-2 text-sm text-foreground [&_p]:my-1 [&_ul]:list-disc [&_ul]:pl-5">
                  <ReactMarkdown>{m.content}</ReactMarkdown>
                </div>
              </div>
            )
          )}
          {loading && <div className="text-sm text-foreground/50">Mungo is looking it up…</div>}
          {error && <div className="text-sm text-red-600">{error}</div>}
        </div>
      )}

      {!messages.length && (
        <div className="flex flex-wrap gap-2 px-4 pt-3">
          {STARTERS.map((s) => (
            <button key={s} onClick={() => send(s)} className="text-xs rounded-full border border-accent/40 text-accent px-3 py-1.5 hover:bg-accent/10">
              {s}
            </button>
          ))}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault()
          send(input)
        }}
        className="flex gap-2 p-4"
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask something about Auroville…"
          maxLength={1000}
          className="flex-1 rounded-xl border border-foreground/15 bg-white px-3 py-2 text-sm focus:outline-none focus:border-accent"
        />
        <button type="submit" disabled={loading || !input.trim()} className="btn-primary px-4 py-2 text-sm disabled:opacity-50">
          Ask
        </button>
      </form>
    </section>
  )
}
