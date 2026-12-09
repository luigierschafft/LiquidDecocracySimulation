import type { Brain } from './brain/types'
import type { RunLog } from './log'
import { Rng } from './rng'
import { STATUS_LABEL, type IssueStatus, type Persona, type ResolvedAction, type Scenario, type World, type WorldSnapshot } from './types'
import { buildView, resolveAction, type PersonaView } from './view'

export interface RunOptions {
  world: World
  brain: Brain
  personas: Persona[]
  scenario: Scenario
  rounds: number
  seed: number
  log: RunLog
  /** Pause after each action, so you can watch in the browser */
  delayMs?: number
}

export interface PersonaState {
  memory: string[]
  positions: number[]
  lastVisitRound: number
  activeRounds: number
}

export interface RunResult {
  topicId: string
  memberIds: Record<string, string>
  states: Record<string, PersonaState>
  finalSnapshot: WorldSnapshot
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

function quote(text: string, max = 60) {
  return `"${text.length > max ? text.slice(0, max - 1) + '…' : text}"`
}

export function describeAction(a: ResolvedAction, view: PersonaView, names: (id: string) => string): string {
  const refOf = (id: string) => Object.entries(view.refs).find(([, t]) => t.id === id)?.[0] ?? '?'
  const stText = (id: string) => view.statements.find((s) => s.id === id)?.text ?? ''
  const pText = (id: string) => view.proposals.find((p) => p.id === id)?.text ?? ''
  switch (a.type) {
    case 'statement':
      return `schreibt Statement ${quote(a.text)}`
    case 'argument':
      return `${a.stance.toUpperCase()} zu ${refOf(a.parentId ?? a.statementId)} ${quote(stText(a.statementId), 30)}: ${quote(a.text)}`
    case 'rate':
      return `bewertet ${quote(stText(a.statementId), 40)} mit ${a.value}/10`
    case 'vote_statement':
      return `sagt "${a.vote}" zu ${quote(stText(a.statementId), 40)}`
    case 'proposal':
      return `macht Proposal ${quote(a.text, 80)}`
    case 'proposal_argument':
      return `${a.stance.toUpperCase()} zu Proposal ${quote(pText(a.proposalId), 30)}: ${quote(a.text)}`
    case 'improvement':
      return `schlägt Verbesserung vor zu ${quote(pText(a.proposalId), 30)}: ${quote(a.text)}`
    case 'vote_proposal':
      return `stimmt "${a.vote}" für ${quote(pText(a.proposalId), 50)}`
    case 'delegate':
      return `delegiert an ${names(a.toMemberId)}`
    case 'revoke_delegation':
      return 'nimmt Delegation zurück'
    case 'topic':
      return `eröffnet neues Thema ${quote(a.title, 80)}`
    case 'rate_argument':
      return `bewertet Argument ${refOf(a.nodeId)} mit ${a.value}/10`
    case 'vote_improvement':
      return `stimmt "${a.vote}" für eine Verbesserung (${refOf(a.improvementId)})`
    case 'start_plan':
      return `startet Projektplan für ${quote(pText(a.proposalId), 50)}`
    case 'plan_comment':
      return `kommentiert den Plan: ${quote(a.text)}`
    case 'section_suggestion':
      return `schlägt für Plan-Abschnitt ${refOf(a.sectionId)} vor: ${quote(a.text)}`
  }
}

function statusForRound(scenario: Scenario, round: number): IssueStatus {
  const phases = [...scenario.phases].sort((a, b) => a.fromRound - b.fromRound)
  let status: IssueStatus = phases[0].status
  for (const p of phases) if (p.fromRound <= round) status = p.status
  return status
}

/** Visiting is less likely when a phase offers little to do for this persona. */
function visitChance(p: Persona, status: IssueStatus): number {
  let chance = p.activity
  if (status === 'voting') chance = Math.min(1, chance * 1.3) // voting pulls people in
  if (p.behavior === 'delegator' && status === 'admission') chance *= 0.6
  return chance
}

export async function runSimulation(opts: RunOptions): Promise<RunResult> {
  const { world, brain, personas, scenario, log } = opts
  const rng = new Rng(opts.seed)
  const prepared = await world.prepare(personas, scenario)
  const personaNames = Object.fromEntries(personas.map((p) => [p.id, p.label]))

  log.emit(
    {
      kind: 'run_start',
      at: new Date().toISOString(),
      scenario: scenario.id,
      world: prepared.description,
      brain: brain.name,
      personas: personas.map((p) => p.id),
      rounds: opts.rounds,
      seed: opts.seed,
      topicId: prepared.topicId,
    },
    `\n▶ Simulation "${scenario.title}" · ${personas.length} Personas · ${opts.rounds} Runden\n  Welt: ${prepared.description}\n  Gehirn: ${brain.name}\n  Topic-ID: ${prepared.topicId}\n`
  )

  const states: Record<string, PersonaState> = Object.fromEntries(
    personas.map((p) => [
      p.id,
      { memory: [], positions: [scenario.initialPositions[p.id] ?? 0], lastVisitRound: 0, activeRounds: 0 } satisfies PersonaState,
    ])
  )

  let status: IssueStatus = 'admission'
  for (let round = 1; round <= opts.rounds; round++) {
    const wanted = statusForRound(scenario, round)
    if (wanted !== status || round === 1) {
      if (wanted !== 'admission' || round !== 1) await world.setStatus(wanted)
      status = wanted
      log.emit({ kind: 'phase', round, status, label: STATUS_LABEL[status] }, `\n── Runde ${round} · Phase "${STATUS_LABEL[status]}" ──`)
    } else {
      log.emit({ kind: 'phase', round, status, label: STATUS_LABEL[status] }, `\n── Runde ${round} ──`)
    }
    for (const ev of scenario.events.filter((e) => e.round === round)) {
      log.emit({ kind: 'news', round, text: ev.text }, `   📰 ${ev.text}`)
    }
    if (status === 'closed') break

    let active = 0
    let actionCount = 0
    for (const persona of rng.shuffle(personas)) {
      const state = states[persona.id]
      if (!rng.chance(visitChance(persona, status))) {
        log.emit({ kind: 'absent', round, persona: persona.id })
        continue
      }
      active++
      state.activeRounds++
      const me = prepared.memberIds[persona.id]
      const snap = await world.snapshot()
      const nameOf = (id: string) => snap.members.find((m) => m.id === id)?.name ?? id
      const view = buildView(snap, persona, me, round, rng)
      const news = scenario.events.filter((e) => e.round > state.lastVisitRound && e.round <= round).map((e) => e.text)
      const position = state.positions[state.positions.length - 1]

      const decision = await brain.decide({ persona, personaNames, axis: scenario.axis, view, memory: state.memory, position, news })
      state.lastVisitRound = round
      if (decision.position !== null) state.positions.push(Math.max(-1, Math.min(1, decision.position)))
      log.emit(
        {
          kind: 'decision',
          round,
          persona: persona.id,
          thought: decision.thought,
          position: decision.position,
          confusion: decision.confusion,
          error: decision.error,
          rawActions: decision.actions.length,
        },
        `\n👤 ${persona.name}${decision.thought ? `: 💭 ${decision.thought}` : ''}` +
          (decision.error ? `\n   ⚠ ${decision.error}` : '') +
          (decision.confusion ? `\n   ❓ verwirrt: ${decision.confusion}` : '')
      )

      for (const raw of decision.actions.slice(0, persona.maxActions)) {
        const res = resolveAction(raw, view, me)
        if ('problem' in res) {
          log.emit({ kind: 'invalid_action', round, persona: persona.id, problem: res.problem, raw }, `   ✗ ${res.problem}`)
          continue
        }
        const summary = describeAction(res.action, view, nameOf)
        const outcome = await world.act(persona.id, res.action)
        actionCount++
        log.emit(
          { kind: 'action', round, persona: persona.id, action: res.action, summary, outcome, note: res.note },
          `   ${outcome.ok ? '✓' : '✗'} ${summary}` +
            (outcome.detail ? ` · ${outcome.detail}` : '') +
            (outcome.error ? `\n     FEHLER der Plattform: ${outcome.error}` : '')
        )
        state.memory.push(`Round ${round}: you ${englishSummary(res.action, view, nameOf)}${outcome.ok ? '' : ' (it failed with an error)'}`)
        if (opts.delayMs) await sleep(opts.delayMs)
      }
      if (decision.actions.length === 0 && !decision.error) {
        state.memory.push(`Round ${round}: you only read and did nothing`)
      }
    }
    log.emit({ kind: 'round_end', round, active, actions: actionCount }, `   (${active} von ${personas.length} Personas waren da, ${actionCount} Aktionen)`)
  }

  log.emit({ kind: 'run_end', at: new Date().toISOString(), usage: brain.usage() })
  return { topicId: prepared.topicId, memberIds: prepared.memberIds, states, finalSnapshot: await world.snapshot() }
}

/** Memory lines are fed back to the (English-speaking) persona. */
function englishSummary(a: ResolvedAction, view: PersonaView, names: (id: string) => string): string {
  const st = (id: string) => view.statements.find((s) => s.id === id)?.text ?? 'a statement'
  const pr = (id: string) => view.proposals.find((p) => p.id === id)?.text ?? 'a proposal'
  switch (a.type) {
    case 'statement':
      return `wrote the statement ${quote(a.text, 120)}`
    case 'argument':
      return `added a ${a.stance} argument under ${quote(st(a.statementId), 50)}: ${quote(a.text, 100)}`
    case 'rate':
      return `rated ${quote(st(a.statementId), 50)} ${a.value}/10`
    case 'vote_statement':
      return `said ${a.vote} to ${quote(st(a.statementId), 50)}`
    case 'proposal':
      return `made the proposal ${quote(a.text, 120)}`
    case 'proposal_argument':
      return `added a ${a.stance} argument to the proposal ${quote(pr(a.proposalId), 50)}`
    case 'improvement':
      return `suggested an improvement to ${quote(pr(a.proposalId), 50)}: ${quote(a.text, 80)}`
    case 'vote_proposal':
      return `voted ${a.vote} on ${quote(pr(a.proposalId), 60)}`
    case 'delegate':
      return `delegated your vote on this topic to ${names(a.toMemberId)}`
    case 'revoke_delegation':
      return 'revoked your delegation'
    case 'topic':
      return `opened the new topic ${quote(a.title, 100)}`
    case 'rate_argument':
      return `rated an argument ${a.value}/10`
    case 'vote_improvement':
      return `voted ${a.vote} on a suggested improvement`
    case 'start_plan':
      return `started a project plan for ${quote(pr(a.proposalId), 60)}`
    case 'plan_comment':
      return `commented on a project plan: ${quote(a.text, 80)}`
    case 'section_suggestion':
      return `suggested content for a plan section: ${quote(a.text, 80)}`
  }
}
