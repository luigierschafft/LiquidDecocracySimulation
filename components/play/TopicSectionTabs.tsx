'use client'

import { useEffect, useRef } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'

type Section = { key: string; label: string; emoji: string; aiOnly?: boolean }

const SECTIONS: Section[] = [
  { key: 'summary',    label: 'Summary',    emoji: '✨', aiOnly: true },
  { key: 'discussion', label: 'Discussion', emoji: '💬' },
  { key: 'proposals',  label: 'Proposals',  emoji: '💡' },
  { key: 'plan',       label: 'Plans',      emoji: '🗺️' },
  { key: 'statement',  label: 'Statements', emoji: '⚖️' },
  { key: 'learn',      label: 'Learn',      emoji: '🎓', aiOnly: true },
]

/**
 * Pill bar that lets people jump between the areas of one topic
 * (summary, discussion, proposals, plans, …) without going back to the
 * topic overview. Hidden on the overview itself, which already shows
 * the big buttons.
 */
export function TopicSectionTabs({ topicId, aiEnabled }: { topicId: string; aiEnabled: boolean }) {
  const pathname = usePathname()
  const rowRef = useRef<HTMLDivElement>(null)
  const base = `/playful/${topicId}`
  const active = pathname.slice(base.length + 1).split('/')[0]

  // On phones the row scrolls sideways: bring the current section into view.
  useEffect(() => {
    const row = rowRef.current
    const el = row?.querySelector<HTMLElement>('[aria-current="page"]')
    if (row && el) row.scrollLeft = el.offsetLeft - (row.clientWidth - el.offsetWidth) / 2
  }, [active])

  if (!active) return null

  return (
    <nav
      aria-label="Topic sections"
      className="sticky top-0 z-30 -mx-2 sm:mx-0 pt-2 pb-2 bg-[#f5f0eb]/90 backdrop-blur"
    >
      <div ref={rowRef} className="relative flex gap-2 overflow-x-auto no-scrollbar px-2 sm:px-0 md:justify-center">
        <Link
          href={base}
          className="shrink-0 rounded-full px-3 py-1.5 text-xs md:text-sm font-bold bg-white/80 text-gray-600 shadow-sm hover:bg-white transition-colors"
          aria-label="Topic overview"
        >
          ← Topic
        </Link>
        {SECTIONS.map((s) => {
          const isActive = active === s.key
          const disabled = s.aiOnly && !aiEnabled
          const cls = `shrink-0 rounded-full px-3 py-1.5 text-xs md:text-sm font-bold whitespace-nowrap transition-colors ${
            isActive
              ? 'bg-gradient-to-r from-amber-400 to-orange-400 text-gray-900 shadow-md'
              : disabled
                ? 'bg-gray-200 text-gray-400 cursor-not-allowed'
                : 'bg-white/80 text-gray-700 shadow-sm hover:bg-white'
          }`
          if (disabled) {
            return (
              <span key={s.key} className={cls} title="AI features are only available for new topics">
                {s.emoji} {s.label}
              </span>
            )
          }
          return (
            <Link key={s.key} href={`${base}/${s.key}`} className={cls} aria-current={isActive ? 'page' : undefined}>
              {s.emoji} {s.label}
            </Link>
          )
        })}
      </div>
    </nav>
  )
}
