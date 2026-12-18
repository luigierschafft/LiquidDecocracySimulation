'use client'

import { useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/browser'

type Vote = 'agree' | 'pass' | 'disagree'

interface Props {
  statementId: string
  userId: string
  currentRating: number | null
  currentVote: Vote | null
  avgRating: number | null
  ratings: any[]
  onRatingChange: (rating: number | null, newAvg: number | null) => void
  onVoteChange?: (vote: Vote | null) => void
}

const MIN = 0
const MAX = 10

function averageWith(ratings: any[], userId: string, value: number | null): number | null {
  const others = ratings.filter((r: any) => r.user_id !== userId && r.rating != null).map((r: any) => r.rating as number)
  const all = value === null ? others : [...others, value]
  return all.length > 0 ? all.reduce((s, v) => s + v, 0) / all.length : null
}

export function StatementRating({ statementId, userId, currentRating, currentVote, avgRating, ratings, onRatingChange, onVoteChange }: Props) {
  const [selectedVote, setSelectedVote] = useState<Vote | null>(currentVote)
  const [rating, setRating] = useState<number | null>(currentRating)
  const [dragging, setDragging] = useState(false)
  const voteSeq = useRef(0)
  const ratingSeq = useRef(0)
  const trackRef = useRef<HTMLDivElement>(null)
  const savedRating = useRef<number | null>(currentRating)

  // ── Vote buttons: colour changes at once, saving happens in the background ──
  async function handleVote(vote: Vote) {
    const previous = selectedVote
    const next = vote === previous ? null : vote
    setSelectedVote(next)
    onVoteChange?.(next)
    const seq = ++voteSeq.current

    let ok = true
    try {
      if (next !== null) {
        // API route so delegation proxy votes are applied
        const res = await fetch('/api/vote/statement', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ statement_id: statementId, vote: next }),
        })
        ok = res.ok
      } else {
        const { error } = await createClient()
          .from('ev_statement_ratings')
          .update({ vote: null })
          .eq('statement_id', statementId)
          .eq('user_id', userId)
        ok = !error
      }
    } catch {
      ok = false
    }
    // Roll back only if no newer click happened meanwhile
    if (!ok && seq === voteSeq.current) {
      setSelectedVote(previous)
      onVoteChange?.(previous)
    }
  }

  // ── Importance slider (0–10): click or drag the dot ──
  function valueFromPointer(clientX: number): number {
    const el = trackRef.current
    if (!el) return MIN
    const rect = el.getBoundingClientRect()
    const t = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width))
    return Math.round(MIN + t * (MAX - MIN))
  }

  async function commitRating(value: number) {
    if (value === savedRating.current) return
    const previous = savedRating.current
    savedRating.current = value
    onRatingChange(value, averageWith(ratings, userId, value))
    const seq = ++ratingSeq.current
    const { error } = await createClient()
      .from('ev_statement_ratings')
      .upsert({ statement_id: statementId, user_id: userId, rating: value }, { onConflict: 'statement_id,user_id' })
    if (error && seq === ratingSeq.current) {
      savedRating.current = previous
      setRating(previous)
      onRatingChange(previous, averageWith(ratings, userId, previous))
    }
  }

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    setDragging(true)
    setRating(valueFromPointer(e.clientX))
  }

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!dragging) return
    setRating(valueFromPointer(e.clientX))
  }

  function onPointerUp(e: React.PointerEvent<HTMLDivElement>) {
    if (!dragging) return
    setDragging(false)
    const value = valueFromPointer(e.clientX)
    setRating(value)
    commitRating(value)
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    const current = rating ?? 5
    let next: number | null = null
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next = Math.min(MAX, current + 1)
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next = Math.max(MIN, current - 1)
    if (e.key === 'Home') next = MIN
    if (e.key === 'End') next = MAX
    if (next === null) return
    e.preventDefault()
    setRating(next)
    commitRating(next)
  }

  const pct = rating === null ? 0 : ((rating - MIN) / (MAX - MIN)) * 100

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1.5">
        {(['disagree', 'pass', 'agree'] as const).map((v) => {
          const active = selectedVote === v
          const styles = {
            disagree: active ? 'bg-red-500 border-red-500 text-white' : 'border-red-200 text-red-500 hover:bg-red-50',
            pass:     active ? 'bg-gray-300 border-gray-400 text-gray-700' : 'border-gray-200 text-gray-500 hover:bg-gray-50',
            agree:    active ? 'bg-forest-500 border-forest-500 text-white' : 'border-forest-200 text-forest-600 hover:bg-forest-50',
          }
          return (
            <button
              key={v}
              onClick={() => handleVote(v)}
              aria-pressed={active}
              className={`flex-1 py-1.5 rounded-lg text-xs font-bold border-2 capitalize touch-manipulation ${styles[v]}`}
            >
              {v}
            </button>
          )
        })}
      </div>

      {/* Importance: average: 6.3   not important ——●—— very important */}
      <div className="flex items-center gap-x-3 gap-y-1 flex-wrap text-xs text-gray-500">
        <span className="font-semibold text-gray-700 shrink-0">Importance:</span>
        <span className="shrink-0">
          average: <span className="font-semibold text-terra-700">{avgRating !== null ? avgRating.toFixed(1) : '–'}</span>
        </span>
        <div className="flex items-center gap-2 flex-1 min-w-[240px]">
          <span className="shrink-0">not important</span>
          <div
            ref={trackRef}
            role="slider"
            tabIndex={0}
            aria-label="Importance"
            aria-valuemin={MIN}
            aria-valuemax={MAX}
            aria-valuenow={rating ?? undefined}
            aria-valuetext={rating === null ? 'not rated' : `${rating} of 10`}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={() => setDragging(false)}
            onKeyDown={onKeyDown}
            className="relative flex-1 h-6 cursor-pointer touch-none select-none focus:outline-none group"
          >
            <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 h-1 rounded-full bg-gray-200" />
            {rating !== null && (
              <div
                className="absolute left-0 top-1/2 -translate-y-1/2 h-1 rounded-full bg-terra-500"
                style={{ width: `${pct}%` }}
              />
            )}
            {rating !== null ? (
              <div
                className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-4 h-4 rounded-full bg-terra-600 border-2 border-white shadow group-focus-visible:ring-2 group-focus-visible:ring-terra-400 ${dragging ? 'scale-125' : ''} transition-transform`}
                style={{ left: `${pct}%` }}
              >
                {dragging && (
                  <span className="absolute top-5 left-1/2 -translate-x-1/2 text-[10px] font-bold text-white bg-terra-700 rounded px-1">
                    {rating}
                  </span>
                )}
              </div>
            ) : (
              <span className="absolute inset-0 flex items-center justify-center text-[10px] text-gray-400 pointer-events-none">
                <span className="bg-white px-1">tap to rate</span>
              </span>
            )}
          </div>
          <span className="shrink-0">very important</span>
        </div>
      </div>
    </div>
  )
}
