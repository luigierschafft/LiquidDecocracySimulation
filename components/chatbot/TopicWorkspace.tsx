'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { TopicGuideChat } from './TopicGuideChat'
import { MungoPanel } from './MungoPanel'

type Statement = { id: string; text: string }
type ArgNode = { id: string; statement_id: string; type: 'pro' | 'contra'; text: string }
type Important = { id: string; source: string; keyword: string; pending?: boolean }

const MAX_SOURCE = 400

function firstWords(text: string, n = 5) {
  const w = text.replace(/\s+/g, ' ').trim().split(' ')
  return w.length <= n ? w.join(' ') : w.slice(0, n).join(' ') + '…'
}

/** Text of the part of the conversation that was double-clicked (a paragraph, list item or card). */
function textAt(target: EventTarget | null): string | null {
  const el = target instanceof HTMLElement ? target : null
  if (!el || el.closest('input, textarea, button, a, form, summary')) return null
  const block = el.closest('p, li, h3, [data-important-text]') as HTMLElement | null
  const text = ((block ?? el).innerText || '').replace(/\s+/g, ' ').trim()
  if (!text || text.length > 1500) return null
  return text.slice(0, MAX_SOURCE)
}

export function TopicWorkspace(props: {
  topicId: string
  topicTitle: string
  statements: Statement[]
  nodes: ArgNode[]
  initialQuestion?: string
  listStatements: any[]
  userId: string | null
}) {
  const { topicId, topicTitle, listStatements } = props
  const storageKey = `mungo-important:${topicId}`
  const [items, setItems] = useState<Important[]>([])
  const [tab, setTab] = useState<'mine' | 'all'>('mine')
  const itemsRef = useRef<Important[]>([])
  itemsRef.current = items

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || '[]')
      if (Array.isArray(saved)) setItems(saved.map((i: Important) => ({ ...i, pending: false })))
    } catch {}
  }, [storageKey])

  useEffect(() => {
    localStorage.setItem(storageKey, JSON.stringify(items))
  }, [items, storageKey])

  const toggle = useCallback(async (source: string) => {
    window.getSelection()?.removeAllRanges()
    if (itemsRef.current.some((i) => i.source === source)) {
      setItems((prev) => prev.filter((i) => i.source !== source))
      return
    }
    const item: Important = { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, source, keyword: firstWords(source), pending: true }
    itemsRef.current = [...itemsRef.current, item]
    setItems((prev) => [...prev, item])
    // Shorten the text to a keyword (1 to 5 words)
    if (source.split(/\s+/).length <= 5) {
      setItems((prev) => prev.map((i) => (i.id === item.id ? { ...i, keyword: source, pending: false } : i)))
      return
    }
    try {
      const res = await fetch('/api/topic-guide/keyword', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: source }),
      })
      const data = await res.json()
      setItems((prev) => prev.map((i) => (i.id === item.id ? { ...i, keyword: data.keyword || i.keyword, pending: false } : i)))
    } catch {
      setItems((prev) => prev.map((i) => (i.id === item.id ? { ...i, pending: false } : i)))
    }
  }, [])

  function onDoubleClick(e: React.MouseEvent) {
    // Only on desktop: the side panel is hidden on small screens
    if (!window.matchMedia('(min-width: 1024px)').matches) return
    const text = textAt(e.target)
    if (text) toggle(text)
  }

  const marked = new Set(items.map((i) => i.source))

  return (
    <div className="flex flex-col lg:grid lg:grid-cols-[1fr_300px] gap-6 items-start">
      {/* Mungo on top on phones; on desktop the side panel takes its place */}
      <div className="w-full lg:hidden">
        <MungoPanel />
      </div>

      <div className="w-full space-y-2 min-w-0" onDoubleClick={onDoubleClick}>
        <TopicGuideChat {...props} />
        <p className="hidden lg:block text-xs text-foreground/40">
          Tip: double-click any part of the conversation to keep it under “Important for me”. Double-click again to remove it.
        </p>
      </div>

      <aside className="hidden lg:flex flex-col w-full rounded-2xl border border-amber-200/60 bg-gradient-to-b from-amber-50 to-white shadow-sm sticky top-20 max-h-[calc(100vh-6rem)]">
        <div className="flex items-center gap-3 p-4 border-b border-amber-200/60">
          <Image src="/mongoose.png" alt="Mungo" width={56} height={56} className="shrink-0" />
          <div className="min-w-0">
            <p className="text-xs text-foreground/50">Topic</p>
            <p className="font-bold text-foreground leading-snug">{topicTitle}</p>
          </div>
        </div>

        <div className="flex gap-1 p-2">
          {(
            [
              ['mine', `Important for me (${items.length})`],
              ['all', `All statements (${listStatements.length})`],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              onClick={() => setTab(k)}
              className={`flex-1 text-xs font-semibold rounded-lg px-2 py-1.5 transition-colors ${
                tab === k ? 'bg-accent text-white' : 'text-foreground/60 hover:bg-sand/60'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="overflow-y-auto px-3 pb-3 space-y-1.5">
          {tab === 'mine' &&
            (items.length ? (
              items.map((i) => (
                <div
                  key={i.id}
                  title={`${i.source}\n\nDouble-click to remove`}
                  onDoubleClick={() => toggle(i.source)}
                  className="group flex items-center gap-2 rounded-xl bg-white border border-amber-200 px-3 py-2 cursor-default select-none"
                >
                  <span className="text-amber-500">★</span>
                  <span className={`flex-1 text-sm font-medium ${i.pending ? 'text-foreground/40' : 'text-foreground'}`}>{i.keyword}</span>
                  <button
                    onClick={() => toggle(i.source)}
                    aria-label="Remove"
                    className="text-foreground/30 hover:text-red-500 opacity-0 group-hover:opacity-100 transition-opacity"
                  >
                    ×
                  </button>
                </div>
              ))
            ) : (
              <p className="text-xs text-foreground/50 leading-relaxed px-1 py-2">
                Double-click any part of the conversation (an answer, a statement, an argument) and it shows up here as a short keyword.
              </p>
            ))}

          {tab === 'all' &&
            (listStatements.length ? (
              listStatements.map((s: any) => (
                <div
                  key={s.id}
                  onDoubleClick={() => toggle(String(s.text).slice(0, MAX_SOURCE))}
                  className={`rounded-xl border px-3 py-2 cursor-default ${
                    marked.has(String(s.text).slice(0, MAX_SOURCE)) ? 'bg-amber-50 border-amber-300' : 'bg-white border-foreground/10'
                  }`}
                >
                  <p className="text-sm text-foreground leading-snug" data-important-text>{s.text}</p>
                  <p className="text-[11px] text-foreground/50 mt-1">
                    {s.avg_rating != null ? `avg ${Number(s.avg_rating).toFixed(1)} · ` : ''}
                    {s.rating_count} {s.rating_count === 1 ? 'rating' : 'ratings'}
                  </p>
                </div>
              ))
            ) : (
              <p className="text-xs text-foreground/50 px-1 py-2">No statements yet.</p>
            ))}
        </div>

        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs p-3 border-t border-amber-200/60">
          <Link href={`/topics/${topicId}`} className="text-accent underline underline-offset-4">Open the full discussion</Link>
          <Link href={`/playful/${topicId}`} className="text-foreground/50 underline underline-offset-4">Open in Playful</Link>
        </div>
      </aside>
    </div>
  )
}
