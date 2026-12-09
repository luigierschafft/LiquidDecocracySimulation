import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { Brain } from './brain/types'
import type { RunLog, SimEvent } from './log'
import { Rng } from './rng'
import { describeAction } from './runner'
import { BudgetExhaustedError } from './brain/llm'
import { STATUS_LABEL, type IssueStatus, type Persona, type TopicListItem, type World, type WorldSnapshot } from './types'
import { buildView, resolveAction } from './view'

/**
 * Lab mode: the bots live on a platform (e.g. "Persona Lab") together with
 * a few humans. There is no fixed scenario: each round every present bot
 * visits one open topic — topics opened by humans are visited more often —
 * and may open a new topic, but the whole bot community opens at most one
 * new topic per round ("day"). In --live mode the limit is one per 24 hours.
 *
 * Bots never change topic phases of human topics. Their own topics move on
 * by age: Discussion → Proposition → Voting.
 */

export interface LabOptions {
  world: World
  brain: Brain
  personas: Persona[]
  rounds: number
  seed: number
  log: RunLog
  delayMs?: number
  /** Pause between rounds (live mode). Topic limit is then 1 per 24 h. */
  liveIntervalMs?: number
  /** Allow every action type in every phase (bots cannot change phases without the service key) */
  allPhases?: boolean
  /** Extra instruction for every visit, e.g. "vote and argue" */
  focus?: string
  /** Called after every round (e.g. to write the report) */
  onRound?: (round: number) => void
  /** File that keeps each bot's memory between runs (scheduled single rounds forget everything otherwise) */
  memoryFile?: string
  /** Raise every bot's chance to show up: activity' = boost + (1 − boost) · activity (0 = unchanged) */
  activityBoost?: number
  /** New bot topics allowed per 24 hours (all bots together) */
  topicsPerDay?: number
}

const MEMORY_KEEP = 20
const stamp = () => new Date().toISOString().slice(0, 16).replace('T', ' ')

function loadMemory(file: string | undefined, personas: Persona[]): Record<string, string[]> {
  const memory: Record<string, string[]> = Object.fromEntries(personas.map((p) => [p.id, []]))
  if (!file || !existsSync(file)) return memory
  try {
    const saved = JSON.parse(readFileSync(file, 'utf8')) as Record<string, string[]>
    for (const p of personas) if (Array.isArray(saved[p.id])) memory[p.id] = saved[p.id].slice(-MEMORY_KEEP)
  } catch {
    // broken file: start fresh
  }
  return memory
}

function saveMemory(file: string | undefined, memory: Record<string, string[]>) {
  if (!file) return
  let saved: Record<string, string[]> = {}
  try {
    if (existsSync(file)) saved = JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    saved = {}
  }
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify({ ...saved, ...memory }, null, 2))
}

/** Lowercase letters and digits only, for spotting copy-paste repeats */
function norm(text: string) {
  return text.toLowerCase().replace(/[^a-z0-9\u00c0-\u024f\u0900-\u0bff]+/g, ' ').trim()
}

/** All texts a bot could repeat: what is on screen plus what it wrote before */
function knownTexts(view: ReturnType<typeof buildView>, memory: string[]): string[] {
  const out: string[] = []
  for (const s of view.statements) {
    out.push(s.text)
    for (const a of s.args) out.push(a.text)
  }
  for (const p of view.proposals) {
    out.push(p.text)
    for (const a of p.args) out.push(a.text)
    for (const m of p.improvements) out.push(m.text)
  }
  out.push(...memory)
  return out.map(norm).filter((t) => t.length > 0)
}

function isRepeat(text: string, known: string[]) {
  const t = norm(text)
  if (t.length < 15) return false
  const head = t.slice(0, 60)
  return known.some((k) => k === t || k.includes(head) || (k.length >= 40 && t.includes(k)))
}

function writtenText(a: { type: string } & Record<string, unknown>): string | null {
  return ['statement', 'argument', 'proposal', 'proposal_argument', 'improvement', 'plan_comment', 'section_suggestion'].includes(a.type) && typeof a.text === 'string'
    ? a.text
    : null
}

const PHASE_BY_AGE: { fromAge: number; status: IssueStatus }[] = [
  { fromAge: 0, status: 'admission' },
  { fromAge: 3, status: 'discussion' },
  { fromAge: 5, status: 'voting' },
]

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

function emptySnapshot(members: WorldSnapshot['members']): WorldSnapshot {
  return {
    topic: { id: '', title: 'No topics yet', description: 'The platform is still empty.', status: 'closed', areaId: null },
    members,
    statements: [],
    nodes: [],
    proposals: [],
    delegations: [],
  }
}

export async function runLab(opts: LabOptions) {
  const { world, brain, personas, log } = opts
  const rng = new Rng(opts.seed)
  const prepared = await world.prepareAccounts(personas)
  const personaNames = Object.fromEntries(personas.map((p) => [p.id, p.label]))
  const memory = loadMemory(opts.memoryFile, personas)
  const boost = Math.max(0, Math.min(1, opts.activityBoost ?? 0))
  const topicsPerDay = opts.topicsPerDay ?? 1
  const birthRound = new Map<string, number>()
  const live = !!opts.liveIntervalMs

  log.emit(
    {
      kind: 'run_start',
      at: new Date().toISOString(),
      scenario: 'lab',
      world: prepared.description,
      brain: brain.name,
      personas: personas.map((p) => p.id),
      rounds: opts.rounds,
      seed: opts.seed,
      topicId: '',
    },
    `\n▶ Lab-Modus · ${personas.length} Bots · ${Number.isFinite(opts.rounds) ? `${opts.rounds} Runden` : 'läuft bis Strg+C'}\n  Welt: ${prepared.description}\n  Gehirn: ${brain.name}\n`
  )

  for (let round = 1; round <= opts.rounds; round++) {
    let topics: TopicListItem[] = await world.listTopics()

    // Bot topics opened in this run move through the phases by age
    for (const t of topics) {
      const born = birthRound.get(t.id)
      if (born === undefined) continue
      const age = round - born
      const wanted = [...PHASE_BY_AGE].reverse().find((p) => age >= p.fromAge)!.status
      if (wanted !== t.status) {
        world.useTopic(t.id)
        await world.setStatus(wanted)
        t.status = wanted
        log.emit({ kind: 'phase', round, status: wanted, label: STATUS_LABEL[wanted] }, `   ⏩ "${t.title}" ist jetzt in Phase ${STATUS_LABEL[wanted]}`)
      }
    }

    // Topic limit counts real time, so it also holds across scheduled single-round runs
    let topicOpen = topicsPerDay > 0
    if (topicOpen && (live || opts.memoryFile)) {
      const lastDay = new Date(Date.now() - 24 * 3600 * 1000).toISOString()
      topicOpen = (await world.botTopicsSince(lastDay)) < topicsPerDay
    }
    log.emit({ kind: 'phase', round, status: 'admission', label: 'Lab' }, `\n── Runde ${round} · ${topics.length} offene Themen${topicOpen ? '' : ' · heute schon ein neues Thema eröffnet'} ──`)

    let active = 0
    let actionCount = 0
    for (const basePersona of rng.shuffle(personas)) {
      // one extra action per visit, so a bot can vote AND write
      const persona = {
        ...basePersona,
        maxActions: Math.min(4, basePersona.maxActions + 1),
        activity: boost + (1 - boost) * basePersona.activity,
      }
      if (!rng.chance(persona.activity)) {
        log.emit({ kind: 'absent', round, persona: persona.id })
        continue
      }
      active++
      const me = prepared.memberIds[persona.id]

      // Pick a topic: human topics ×3, newer topics a bit more likely
      let topic: TopicListItem | undefined
      if (topics.length) {
        const weights: Record<string, number> = {}
        topics.forEach((t, i) => (weights[t.id] = (t.byBot ? 1 : 3) * (1 + 1 / (i + 1))))
        const id = rng.weighted(weights)
        topic = topics.find((t) => t.id === id)
      }

      let snap: WorldSnapshot
      if (topic) {
        world.useTopic(topic.id)
        snap = await world.snapshot()
      } else {
        const anyTopic = emptySnapshot([])
        snap = anyTopic
      }
      const view = buildView(snap, persona, me, round, rng)
      if (topic && opts.allPhases) {
        view.allowed = ['statement', 'argument', 'rate', 'vote_statement', 'rate_argument', 'proposal', 'proposal_argument', 'improvement', 'vote_improvement', 'vote_proposal', 'start_plan', 'plan_comment', 'section_suggestion', 'delegate', 'revoke_delegation']
        if (!view.proposals.length && snap.proposals.length) {
          // proposals are hidden in the Discussion phase of the view; show them anyway
          const full = buildView({ ...snap, topic: { ...snap.topic, status: 'discussion' } }, persona, me, round, rng)
          view.proposals = full.proposals
          Object.assign(view.refs, Object.fromEntries(Object.entries(full.refs).filter(([k]) => /^[PILD]\d/.test(k))))
        }
      }
      if (!topic) view.allowed = []
      if (topicOpen) view.allowed = [...view.allowed, 'topic']
      if (view.allowed.length === 0) {
        log.emit({ kind: 'absent', round, persona: persona.id })
        continue
      }

      let decision
      try {
        decision = await brain.decide({
        persona,
        personaNames,
        axis: null,
        view,
        memory: memory[persona.id],
        position: 0,
        news: [],
        otherTopics: topics.filter((t) => t.id !== topic?.id).map((t) => t.title).slice(0, 12),
        focus: opts.focus,
        })
      } catch (e) {
        if (!(e instanceof BudgetExhaustedError) || !live) throw e
        const now = new Date()
        const tomorrow = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 2)
        console.log(`   ⏸ ${e.message}\n   … warte bis ${new Date(tomorrow).toISOString().slice(0, 16)} UTC`)
        await sleep(tomorrow - Date.now())
        break
      }
      log.emit(
        {
          kind: 'decision',
          round,
          persona: persona.id,
          thought: decision.thought,
          position: null,
          confusion: decision.confusion,
          error: decision.error,
          rawActions: decision.actions.length,
          topic: topic?.title,
        },
        `\n👤 ${persona.label}${topic ? ` · in "${topic.title}"` : ''}${decision.thought ? `\n   💭 ${decision.thought}` : ''}` +
          (decision.error ? `\n   ⚠ ${decision.error}` : '') +
          (decision.confusion ? `\n   ❓ verwirrt: ${decision.confusion}` : '')
      )

      for (const raw of decision.actions.slice(0, persona.maxActions)) {
        const res = resolveAction(raw, view, me)
        if ('problem' in res) {
          log.emit({ kind: 'invalid_action', round, persona: persona.id, problem: res.problem, raw }, `   ✗ ${res.problem}`)
          continue
        }
        if (res.action.type === 'topic' && !topicOpen) {
          log.emit({ kind: 'invalid_action', round, persona: persona.id, problem: 'Heute wurde schon ein neues Thema eröffnet', raw }, '   ✗ wollte ein neues Thema eröffnen, aber heute gab es schon eins')
          continue
        }
        const text = writtenText(res.action as unknown as { type: string } & Record<string, unknown>)
        if (text && isRepeat(text, knownTexts(view, memory[persona.id]))) {
          log.emit({ kind: 'invalid_action', round, persona: persona.id, problem: 'Wiederholung von schon Geschriebenem', raw }, '   ✗ übersprungen: wiederholt schon Geschriebenes')
          continue
        }
        const nameOf = (id: string) => snap.members.find((m) => m.id === id)?.name ?? id
        const summary = describeAction(res.action, view, nameOf)
        const outcome = await world.act(persona.id, res.action)
        actionCount++
        log.emit(
          { kind: 'action', round, persona: persona.id, action: res.action, summary, outcome, note: res.note, topic: res.action.type === 'topic' ? res.action.title : topic?.title },
          `   ${outcome.ok ? '✓' : '✗'} ${summary}${outcome.detail ? ` · ${outcome.detail}` : ''}${outcome.error ? `\n     FEHLER der Plattform: ${outcome.error}` : ''}`
        )
        const where = topic ? ` (topic "${topic.title}")` : ''
        if (res.action.type === 'topic' && outcome.ok && outcome.createdId) {
          topicOpen = false
          birthRound.set(outcome.createdId, round)
          memory[persona.id].push(`${stamp()}: you opened the topic "${res.action.title}"`)
          topics = await world.listTopics()
        } else {
          memory[persona.id].push(`${stamp()}${where}: you ${summary}${outcome.ok ? '' : ' (failed)'}`)
        }
        if (opts.delayMs) await sleep(opts.delayMs)
      }
      if (memory[persona.id].length > MEMORY_KEEP) memory[persona.id] = memory[persona.id].slice(-MEMORY_KEEP)
    }
    log.emit({ kind: 'round_end', round, active, actions: actionCount }, `   (${active} von ${personas.length} Bots waren da, ${actionCount} Aktionen)`)
    saveMemory(opts.memoryFile, memory)
    opts.onRound?.(round)
    if (live && round < opts.rounds) {
      console.log(`   … nächste Runde in ${Math.round(opts.liveIntervalMs! / 60000)} min (Strg+C beendet)`)
      await sleep(opts.liveIntervalMs!)
    }
  }
  log.emit({ kind: 'run_end', at: new Date().toISOString(), usage: brain.usage() })
}

/** Short German report for lab runs. */
export function writeLabReport(dir: string, personas: Persona[], events: SimEvent[]) {
  const label = (id: string) => personas.find((p) => p.id === id)?.label ?? id
  const actions = events.filter((e): e is Extract<SimEvent, { kind: 'action' }> => e.kind === 'action')
  const decisions = events.filter((e): e is Extract<SimEvent, { kind: 'decision' }> => e.kind === 'decision')
  const start = events.find((e) => e.kind === 'run_start') as Extract<SimEvent, { kind: 'run_start' }> | undefined
  const L: string[] = ['# Lab-Bericht', '', `- Start: ${start?.at.slice(0, 16).replace('T', ' ')} (UTC) · ${start?.brain} · ${start?.world}`, '']

  const failed = actions.filter((a) => !a.outcome.ok)
  L.push('## Fehler der Plattform', '', failed.length ? '' : 'Keine. ✓')
  for (const a of failed) L.push(`- ${label(a.persona)}: ${a.summary} — \`${a.outcome.error}\``)
  L.push('', '## Was die Bots verwirrt hat', '')
  const conf = decisions.filter((d) => d.confusion)
  L.push(...(conf.length ? conf.map((d) => `- **${label(d.persona)}**${d.topic ? ` in "${d.topic}"` : ''}: ${d.confusion}`) : ['Nichts gemeldet.']))

  L.push('', '## Neue Themen der Bots', '')
  const newTopics = actions.filter((a) => a.action.type === 'topic' && a.outcome.ok)
  L.push(...(newTopics.length ? newTopics.map((a) => `- Runde ${a.round}: **${label(a.persona)}** — ${a.topic}`) : ['Keine.']))

  L.push('', '## Aktivität pro Thema', '')
  const byTopic = new Map<string, number>()
  for (const a of actions) if (a.topic) byTopic.set(a.topic, (byTopic.get(a.topic) ?? 0) + 1)
  for (const [t, n] of Array.from(byTopic.entries()).sort((a, b) => b[1] - a[1])) L.push(`- ${n} Aktionen — ${t}`)

  L.push('', '## Verlauf', '')
  for (const d of decisions) {
    L.push(`- R${d.round} **${label(d.persona)}**${d.topic ? ` in "${d.topic}"` : ''}${d.thought ? ` 💭 _${d.thought}_` : ''}`)
    for (const a of actions.filter((x) => x.round === d.round && x.persona === d.persona)) L.push(`  - ${a.outcome.ok ? '✓' : '✗'} ${a.summary}`)
  }
  writeFileSync(path.join(dir, 'bericht.md'), L.join('\n'))
}
