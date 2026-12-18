'use client'

import { useEffect, useCallback, useId, useMemo, useState } from 'react'
import { createClient } from '@/lib/supabase/browser'
import type { DiscussionNode } from '@/lib/types/ev'

// ─── Tree building ────────────────────────────────────────────────────────────

export function buildTree(nodes: DiscussionNode[]): DiscussionNode[] {
  const filtered = nodes.filter((n) => n.type === 'pro' || n.type === 'contra')
  const map = new Map<string, DiscussionNode>()
  filtered.forEach((n) => map.set(n.id, { ...n, children: [] }))
  const roots: DiscussionNode[] = []
  map.forEach((node) => {
    if (!node.parent_id) {
      roots.push(node)
    } else if (map.has(node.parent_id)) {
      map.get(node.parent_id)!.children!.push(node)
    }
  })
  return roots
}

// ─── Color helpers ────────────────────────────────────────────────────────────
// One hue per side, light → dark = weak → strong support (sequential scale).

type RGB = [number, number, number]
const PRO_LIGHT: RGB = [220, 252, 231] // green-100
const PRO_DARK: RGB = [21, 128, 61] // green-700
const CONTRA_LIGHT: RGB = [254, 226, 226] // red-100
const CONTRA_DARK: RGB = [185, 28, 28] // red-700
const NO_RATING: RGB = [229, 231, 235] // gray-200
const INK_DARK = '#1f2937' // gray-800
const INK_LIGHT = '#ffffff'

function mix(a: RGB, b: RGB, t: number): RGB {
  return [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * t)) as RGB
}

function fillFor(type: 'pro' | 'contra', avg: number | null): RGB {
  if (avg == null) return NO_RATING
  // Ratings run 1..10; keep even weak arguments visibly tinted.
  const t = 0.15 + 0.85 * Math.min(1, Math.max(0, (avg - 1) / 9))
  return type === 'pro' ? mix(PRO_LIGHT, PRO_DARK, t) : mix(CONTRA_LIGHT, CONTRA_DARK, t)
}

function luminance([r, g, b]: RGB): number {
  const f = (c: number) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
  }
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
}

/** Pick whichever text ink has the higher contrast on the given fill. */
function inkFor(fill: RGB): string {
  const L = luminance(fill)
  const onWhite = 1.05 / (L + 0.05)
  const onDark = (L + 0.05) / (luminance([31, 41, 55]) + 0.05)
  return onWhite >= onDark ? INK_LIGHT : INK_DARK
}

const rgb = (c: RGB) => `rgb(${c[0]},${c[1]},${c[2]})`

// ─── Geometry ─────────────────────────────────────────────────────────────────
// Angles in radians, 0 = 12 o'clock, clockwise. Pro = top half, contra = bottom.

const SIZE = 400
const C = SIZE / 2
const R_CENTER = 112 // the one big statement circle
const RING_GAP = 4
const R1_IN = R_CENTER + RING_GAP
const R2_OUT = 197

function pt(a: number, r: number): [number, number] {
  return [C + r * Math.sin(a), C - r * Math.cos(a)]
}

function sectorPath(a0: number, a1: number, rIn: number, rOut: number): string {
  const large = a1 - a0 > Math.PI ? 1 : 0
  const [x0, y0] = pt(a0, rOut)
  const [x1, y1] = pt(a1, rOut)
  const [x2, y2] = pt(a1, rIn)
  const [x3, y3] = pt(a0, rIn)
  return [
    `M${x0},${y0}`,
    `A${rOut},${rOut} 0 ${large} 1 ${x1},${y1}`,
    `L${x2},${y2}`,
    `A${rIn},${rIn} 0 ${large} 0 ${x3},${y3}`,
    'Z',
  ].join(' ')
}

/** Arc path used as a text baseline. Bottom half runs right→left in angle so text stays upright. */
function textArcPath(a0: number, a1: number, r: number, flip: boolean): string {
  const large = a1 - a0 > Math.PI ? 1 : 0
  if (!flip) {
    const [x0, y0] = pt(a0, r)
    const [x1, y1] = pt(a1, r)
    return `M${x0},${y0} A${r},${r} 0 ${large} 1 ${x1},${y1}`
  }
  const [x0, y0] = pt(a1, r)
  const [x1, y1] = pt(a0, r)
  return `M${x0},${y0} A${r},${r} 0 ${large} 0 ${x1},${y1}`
}

// ─── Text wrapping ────────────────────────────────────────────────────────────

const FONT = 12.5
const LINE = 14.5
const META_FONT = 9.5
const CHAR_W = FONT * 0.55

/** Greedy word wrap into at most two lines; second line ends with … if cut. */
function wrapTwo(text: string, maxChars1: number, maxChars2: number): string[] {
  const words = text.trim().split(/\s+/)
  const lines: string[] = []
  let cur = ''
  let i = 0
  const limit = () => (lines.length === 0 ? maxChars1 : maxChars2)
  while (i < words.length && lines.length < 2) {
    const w = words[i]
    const next = cur ? `${cur} ${w}` : w
    if (next.length <= limit()) {
      cur = next
      i++
    } else if (!cur) {
      // single word longer than the line: hard-cut it
      cur = w.slice(0, Math.max(1, limit() - 1)) + (lines.length === 1 ? '…' : '-')
      words[i] = w.slice(Math.max(1, limit() - 1))
      if (lines.length === 1) i = words.length
      lines.push(cur)
      cur = ''
    } else {
      lines.push(cur)
      cur = ''
    }
  }
  if (cur && lines.length < 2) lines.push(cur)
  if (i < words.length && lines.length === 2) {
    let last = lines[1]
    while (last.length > 1 && last.length + 1 > maxChars2) last = last.slice(0, -1)
    lines[1] = last.replace(/[\s,.;:-]+$/, '') + '…'
  }
  return lines.filter(Boolean)
}

// ─── Layout ───────────────────────────────────────────────────────────────────

interface Seg {
  node: DiscussionNode
  type: 'pro' | 'contra'
  a0: number
  a1: number
  depth: 1 | 2
  avg: number | null
  count: number
}

export interface Stats {
  avg: number | null
  count: number
}

function layoutHalf(
  nodes: DiscussionNode[],
  type: 'pro' | 'contra',
  start: number,
  end: number,
  stats: Map<string, Stats>
): Seg[] {
  const segs: Seg[] = []
  if (nodes.length === 0) return segs
  const step = (end - start) / nodes.length
  nodes.forEach((n, i) => {
    const a0 = start + i * step
    const a1 = a0 + step
    const s = stats.get(n.id)
    segs.push({ node: n, type, a0, a1, depth: 1, avg: s?.avg ?? null, count: s?.count ?? 0 })
    const kids = n.children ?? []
    if (kids.length > 0) {
      const ks = step / kids.length
      kids.forEach((k, j) => {
        const ksStats = stats.get(k.id)
        segs.push({
          node: k,
          type: k.type as 'pro' | 'contra',
          a0: a0 + j * ks,
          a1: a0 + (j + 1) * ks,
          depth: 2,
          avg: ksStats?.avg ?? null,
          count: ksStats?.count ?? 0,
        })
      })
    }
  })
  return segs
}

function centerFontSize(text: string): number {
  const n = text.length
  if (n <= 40) return 22
  if (n <= 80) return 18
  if (n <= 140) return 15
  if (n <= 220) return 13
  return 11.5
}

// ─── Component ────────────────────────────────────────────────────────────────

interface Props {
  statementId: string
  statementText: string
  userId: string | null
  onNodeClick?: (nodeId: string) => void
}

export function SunView({ statementId, statementText, onNodeClick }: Props) {
  const [dataLoaded, setDataLoaded] = useState(false)
  const [tree, setTree] = useState<DiscussionNode[]>([])
  const [stats, setStats] = useState<Map<string, Stats>>(new Map())

  const loadData = useCallback(async () => {
    const supabase = createClient()
    const { data: nodes } = await supabase
      .from('ev_discussion_nodes')
      .select('*, author:member(display_name, email)')
      .eq('statement_id', statementId)
      .order('created_at', { ascending: true })

    const nodeIds = (nodes ?? []).map((n: any) => n.id)
    const map = new Map<string, Stats>()

    if (nodeIds.length > 0) {
      const { data: ratings } = await supabase
        .from('ev_argument_ratings')
        .select('node_id, rating')
        .in('node_id', nodeIds)

      const groups = new Map<string, number[]>()
      for (const r of ratings ?? []) {
        const arr = groups.get(r.node_id) ?? []
        arr.push(r.rating)
        groups.set(r.node_id, arr)
      }
      groups.forEach((vals, id) => {
        map.set(id, { avg: vals.reduce((s, v) => s + v, 0) / vals.length, count: vals.length })
      })
    }

    setStats(map)
    setTree(buildTree(nodes ?? []))
    setDataLoaded(true)
  }, [statementId])

  useEffect(() => {
    loadData()
  }, [loadData])

  if (!dataLoaded) {
    return <div className="text-xs text-gray-500 py-6 text-center">Loading…</div>
  }

  return <SunChart statementText={statementText} tree={tree} stats={stats} onNodeClick={onNodeClick} />
}

// ─── Pure chart (no data fetching) ────────────────────────────────────────────

export function SunChart({
  statementText,
  tree,
  stats,
  onNodeClick,
}: {
  statementText: string
  tree: DiscussionNode[]
  stats: Map<string, Stats>
  onNodeClick?: (nodeId: string) => void
}) {
  const [activeId, setActiveId] = useState<string | null>(null)
  const pros = useMemo(() => tree.filter((n) => n.type === 'pro'), [tree])
  const contras = useMemo(() => tree.filter((n) => n.type === 'contra'), [tree])
  const hasChildren = tree.some((n) => (n.children ?? []).length > 0)

  // Ring radii: with sub-arguments, a thin outer ring holds them; otherwise ring 1 uses the full width.
  const r1Out = hasChildren ? 178 : R2_OUT
  const r2In = r1Out + 3

  const segs = useMemo(
    () => [
      ...layoutHalf(pros, 'pro', -Math.PI / 2, Math.PI / 2, stats),
      ...layoutHalf(contras, 'contra', Math.PI / 2, (3 * Math.PI) / 2, stats),
    ],
    [pros, contras, stats]
  )

  const active = segs.find((s) => s.node.id === activeId) ?? null

  function select(seg: Seg) {
    setActiveId(seg.node.id)
    onNodeClick?.(seg.node.id)
  }

  const centerFont = centerFontSize(statementText)
  const boxW = R_CENTER * 2 * 0.8
  const boxH = R_CENTER * 2 * 0.74

  return (
    <div className="space-y-3">
      <svg
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        className="block w-full max-w-[440px] mx-auto select-none"
        role="img"
        aria-label={`Argument map for: ${statementText}. ${pros.length} pro and ${contras.length} contra arguments.`}
      >
        {/* Empty-half placeholders */}
        {pros.length === 0 && (
          <EmptyHalf a0={-Math.PI / 2} a1={Math.PI / 2} rOut={r1Out} label="No pro arguments yet" flip={false} />
        )}
        {contras.length === 0 && (
          <EmptyHalf a0={Math.PI / 2} a1={(3 * Math.PI) / 2} rOut={r1Out} label="No contra arguments yet" flip />
        )}

        {/* Argument segments */}
        {segs.map((s) => {
          const fill = fillFor(s.type, s.avg)
          const isActive = s.node.id === activeId
          const rIn = s.depth === 1 ? R1_IN : r2In
          const rOut = s.depth === 1 ? r1Out : R2_OUT
          return (
            <g
              key={s.node.id}
              className="cursor-pointer outline-none"
              style={{ outline: 'none', WebkitTapHighlightColor: 'transparent' }}
              onClick={() => select(s)}
              onMouseEnter={() => setActiveId(s.node.id)}
              role="button"
              tabIndex={0}
              aria-label={`${s.type === 'pro' ? 'Pro' : 'Contra'}: ${s.node.text}`}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  select(s)
                }
              }}
            >
              <title>{`${s.type === 'pro' ? 'PRO' : 'CONTRA'}: ${s.node.text}`}</title>
              <path
                d={sectorPath(s.a0, s.a1, rIn, rOut)}
                fill={rgb(fill)}
                stroke="white"
                strokeWidth={2}
                strokeLinejoin="round"
                style={{
                  filter: isActive ? 'brightness(0.93)' : undefined,
                  transition: 'filter 120ms',
                }}
              />
              {s.depth === 1 && (
                <SegmentLabel seg={s} rIn={R1_IN} rOut={r1Out} ink={inkFor(fill)} />
              )}
            </g>
          )
        })}

        {/* Halves divider hint */}
        <line x1={C - r1Out - 2} y1={C} x2={C - R_CENTER} y2={C} stroke="white" strokeWidth={3} />
        <line x1={C + R_CENTER} y1={C} x2={C + r1Out + 2} y2={C} stroke="white" strokeWidth={3} />

        {/* The one big statement circle */}
        <circle cx={C} cy={C} r={R_CENTER} fill="#6d28d9" />
        <foreignObject x={C - boxW / 2} y={C - boxH / 2} width={boxW} height={boxH} pointerEvents="none">
          <div
            // @ts-expect-error xmlns is needed for foreignObject content in some browsers
            xmlns="http://www.w3.org/1999/xhtml"
            style={{
              width: '100%',
              height: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              textAlign: 'center',
            }}
          >
            <p
              style={{
                margin: 0,
                color: 'white',
                fontWeight: 700,
                fontSize: `${centerFont}px`,
                lineHeight: 1.25,
                overflowWrap: 'break-word',
                display: '-webkit-box',
                WebkitLineClamp: 7,
                WebkitBoxOrient: 'vertical',
                overflow: 'hidden',
              }}
            >
              {statementText}
            </p>
          </div>
        </foreignObject>
      </svg>

      {/* Detail of the hovered / tapped argument */}
      <div className="min-h-[52px] max-w-[440px] mx-auto">
        {active ? (
          <div className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-800">
            <div className="flex items-center gap-2 mb-0.5 text-xs">
              <span
                className={`font-bold ${active.type === 'pro' ? 'text-green-700' : 'text-red-700'}`}
              >
                {active.type === 'pro' ? 'PRO' : 'CONTRA'}
                {active.depth === 2 ? ' (reply)' : ''}
              </span>
              <span className="text-gray-500">
                {active.count > 0
                  ? `Ø ${active.avg!.toFixed(1)} · ${active.count} ${active.count === 1 ? 'rating' : 'ratings'}`
                  : 'no ratings yet'}
              </span>
            </div>
            <p className="leading-snug">{active.node.text}</p>
          </div>
        ) : (
          tree.length > 0 && (
            <p className="text-xs text-gray-400 text-center pt-3">Tap an argument to read it in full.</p>
          )
        )}
      </div>

      {/* Legend */}
      {tree.length > 0 && (
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-gray-600">
          <span className="flex items-center gap-1.5">
            <span className="inline-block w-3 h-3 rounded-sm" style={{ background: rgb(PRO_DARK) }} />
            Pro (top)
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block w-3 h-3 rounded-sm" style={{ background: rgb(CONTRA_DARK) }} />
            Contra (bottom)
          </span>
          <span className="flex items-center gap-1.5">
            <span
              className="inline-block w-8 h-3 rounded-sm"
              style={{ background: `linear-gradient(90deg, ${rgb(mix(PRO_LIGHT, PRO_DARK, 0.15))}, ${rgb(PRO_DARK)})` }}
            />
            darker = stronger support
          </span>
        </div>
      )}

      {tree.length === 0 && (
        <p className="text-xs text-gray-500 text-center pb-2">
          No arguments yet — switch to Split view to add some.
        </p>
      )}
    </div>
  )
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function SegmentLabel({ seg, rIn, rOut, ink }: { seg: Seg; rIn: number; rOut: number; ink: string }) {
  const flip = seg.type === 'contra'
  const span = seg.a1 - seg.a0
  const pad = 0.86 // keep text away from segment edges
  const ringW = rOut - rIn
  const mid = (rIn + rOut) / 2

  // Reading order top → bottom. On the top half that is outer → inner; on the bottom half inner → outer.
  const dir = flip ? 1 : -1
  const META_GAP = 12

  const fitsAt = (r: number, t: string) => r * span * pad >= t.length * META_FONT * 0.52
  const metaLong =
    seg.count > 0 ? `Ø ${seg.avg!.toFixed(1)} · ${seg.count} ${seg.count === 1 ? 'vote' : 'votes'}` : 'not rated yet'
  const metaShort = seg.count > 0 ? `Ø ${seg.avg!.toFixed(1)} · ${seg.count}` : '–'

  // Available characters per line, measured at a provisional two-line layout.
  const provR1 = mid - (dir * (LINE + META_GAP)) / 2
  const provR2 = provR1 + dir * LINE
  const max1 = Math.floor((provR1 * span * pad) / CHAR_W)
  const max2 = Math.floor((provR2 * span * pad) / CHAR_W)

  if (max1 < 4 || ringW < 40) {
    // Too narrow for words: show only the rating
    const meta = fitsAt(mid, metaShort) ? metaShort : null
    if (!meta) return null
    return <ArcText id={`m-${seg.node.id}`} seg={seg} r={mid} flip={flip} size={META_FONT} weight={600} ink={ink} text={meta} />
  }

  const lines = wrapTwo(seg.node.text, max1, max2)
  // Stack: lines (LINE apart), then the meta line (META_GAP after), centred in the ring.
  const blockH = (lines.length - 1) * LINE + META_GAP
  const rFirst = mid - (dir * blockH) / 2
  const radii = lines.map((_, i) => rFirst + dir * i * LINE)
  const rMeta = radii[radii.length - 1] + dir * META_GAP
  const meta = fitsAt(rMeta, metaLong) ? metaLong : fitsAt(rMeta, metaShort) ? metaShort : null

  return (
    <g pointerEvents="none">
      {lines.map((l, i) => (
        <ArcText
          key={i}
          id={`l${i}-${seg.node.id}`}
          seg={seg}
          r={radii[i]}
          flip={flip}
          size={FONT}
          weight={600}
          ink={ink}
          text={l}
        />
      ))}
      {meta && (
        <ArcText
          id={`m-${seg.node.id}`}
          seg={seg}
          r={rMeta}
          flip={flip}
          size={META_FONT}
          weight={500}
          ink={ink}
          opacity={0.85}
          text={meta}
        />
      )}
    </g>
  )
}

function ArcText({
  id,
  seg,
  r,
  flip,
  size,
  weight,
  ink,
  text,
  opacity = 1,
}: {
  id: string
  seg: Seg
  r: number
  flip: boolean
  size: number
  weight: number
  ink: string
  text: string
  opacity?: number
}) {
  const pathId = `sun-${id}`
  return (
    <>
      <path id={pathId} d={textArcPath(seg.a0, seg.a1, r, flip)} fill="none" stroke="none" />
      <text
        fontSize={size}
        fontWeight={weight}
        fill={ink}
        opacity={opacity}
        dominantBaseline="central"
        style={{ fontFamily: 'inherit' }}
      >
        <textPath href={`#${pathId}`} startOffset="50%" textAnchor="middle">
          {text}
        </textPath>
      </text>
    </>
  )
}

function EmptyHalf({
  a0,
  a1,
  rOut,
  label,
  flip,
}: {
  a0: number
  a1: number
  rOut: number
  label: string
  flip: boolean
}) {
  const mid = (R1_IN + rOut) / 2
  const id = `sun-empty-${useId().replace(/:/g, '')}`
  return (
    <g pointerEvents="none">
      <path
        d={sectorPath(a0, a1, R1_IN, rOut)}
        fill="#f9fafb"
        stroke="#d1d5db"
        strokeWidth={1.5}
        strokeDasharray="5 4"
      />
      <path id={id} d={textArcPath(a0, a1, mid, flip)} fill="none" stroke="none" />
      <text fontSize={11} fill="#6b7280" dominantBaseline="central" fontStyle="italic">
        <textPath href={`#${id}`} startOffset="50%" textAnchor="middle">
          {label}
        </textPath>
      </text>
    </g>
  )
}
