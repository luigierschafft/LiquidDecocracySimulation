import { Rng, seedFromString } from '../rng'
import type { ActionType, Persona, ProposalVote } from '../types'
import type { RawAction } from '../view'
import type { Brain, BrainInput, Decision } from './types'

const TOPIC_IDEAS: [string, string][] = [
  ['Shade trees along the main cycle paths', 'Cycling at noon is too hot. Should we plant shade trees along the main cycle paths?'],
  ['A shared tool library for all communities', 'Many households buy the same tools. A shared library could save money and space.'],
  ['Quiet hours after 10 pm', 'Music and motorbikes late at night disturb people. Do we need agreed quiet hours?'],
  ['More Tamil classes for newcomers', 'Newcomers rarely learn Tamil. Should learning it be part of the Newcomer process?'],
  ['Monthly open kitchen for neighbours from the villages', 'A simple shared meal every month to meet our neighbours.'],
]

/**
 * Rule-based brain without any AI. Texts come from the personas'
 * talkingPoints. Good for testing the mechanics (free, fast, reproducible),
 * not for realistic discussions.
 */
export class OfflineBrain implements Brain {
  readonly name = 'offline (Regeln, ohne KI)'
  private used = new Map<string, Set<number>>()
  private calls = 0

  constructor(private seed: number) {}

  usage() {
    return { calls: this.calls, promptTokens: 0, completionTokens: 0 }
  }

  private weights(p: Persona): Partial<Record<ActionType, number>> {
    const w: Partial<Record<ActionType, number>> = {
      statement: 3,
      argument: 3,
      rate: 4,
      vote_statement: 3,
      proposal: 1.5,
      proposal_argument: 2,
      improvement: 1,
      vote_proposal: 8,
      delegate: 0.5,
      revoke_delegation: 0.1,
      topic: 0.4,
    }
    if (p.behavior === 'lurker') Object.assign(w, { statement: 0.3, argument: 0.4, proposal: 0, improvement: 0.2, rate: 6 })
    if (p.behavior === 'troll') Object.assign(w, { argument: 6, statement: 3, proposal: 0.2 })
    if (p.behavior === 'delegator') Object.assign(w, { delegate: 8, statement: 0.5, argument: 0.5 })
    if (p.behavior === 'collector') Object.assign(w, { proposal: 3, vote_proposal: 10 })
    return w
  }

  private nextTalkingPoint(p: Persona, rng: Rng): string | null {
    const used = this.used.get(p.id) ?? new Set<number>()
    this.used.set(p.id, used)
    const free = p.talkingPoints.map((_, i) => i).filter((i) => !used.has(i))
    const i = rng.pick(free)
    if (i === undefined) return null
    used.add(i)
    return p.talkingPoints[i]
  }

  async decide(input: BrainInput): Promise<Decision> {
    this.calls++
    const { persona, view } = input
    const rng = new Rng(seedFromString(`${this.seed}:${persona.id}:${view.round}`))
    const weights = this.weights(persona)
    for (const key of Object.keys(weights) as ActionType[]) {
      if (!view.allowed.includes(key)) delete weights[key]
    }
    if (view.statements.length === 0) {
      delete weights.argument
      delete weights.rate
      delete weights.vote_statement
    }
    if (view.proposals.length === 0) {
      delete weights.vote_proposal
      delete weights.proposal_argument
      delete weights.improvement
    }
    if (view.myDelegation) delete weights.delegate
    else delete weights.revoke_delegation

    const actions: RawAction[] = []
    const budget = rng.int(1, persona.maxActions)
    let position = input.position
    const unvotedProposals = view.proposals.filter((p) => !p.myVote || p.myVote.isProxy)

    for (let i = 0; i < budget; i++) {
      const type = rng.weighted(weights)
      if (!type) break
      const s = rng.pick(view.statements)
      switch (type) {
        case 'statement': {
          const text = this.nextTalkingPoint(persona, rng)
          if (text) actions.push({ type, text })
          break
        }
        case 'argument': {
          if (!s) break
          const target = rng.chance(0.3) && s.args.length ? rng.pick(s.args)!.ref : s.ref
          const stance = persona.behavior === 'troll' ? 'contra' : rng.pick(['pro', 'contra', 'question'] as const)!
          const point = rng.pick(persona.talkingPoints) ?? 'I am not sure about this.'
          const text =
            stance === 'question' ? `Honest question: ${point.replace(/[.!]$/, '')}?` : stance === 'pro' ? `Yes. ${point}` : `I disagree. ${point}`
          actions.push({ type, target, stance, text })
          break
        }
        case 'rate':
          if (s) actions.push({ type, target: s.ref, value: rng.int(0, 10) })
          break
        case 'vote_statement':
          if (s) actions.push({ type, target: s.ref, vote: rng.pick(['agree', 'agree', 'pass', 'disagree'] as const) })
          break
        case 'proposal': {
          const text = this.nextTalkingPoint(persona, rng)
          if (text) actions.push({ type, text: `Proposal: ${text}` })
          break
        }
        case 'proposal_argument': {
          const p = rng.pick(view.proposals)
          if (p) actions.push({ type, target: p.ref, stance: position >= 0 ? 'pro' : 'contra', text: rng.pick(persona.talkingPoints) ?? 'Hmm.' })
          break
        }
        case 'improvement': {
          const p = rng.pick(view.proposals)
          if (p) actions.push({ type, target: p.ref, text: `Please add: ${rng.pick(persona.talkingPoints) ?? 'a review after one year'}` })
          break
        }
        case 'vote_proposal': {
          const p = unvotedProposals.shift()
          if (!p) break
          const vote: ProposalVote =
            position > 0.3 ? 'approve' : position < -0.6 ? 'strong_disapproval' : position < -0.2 ? 'disapprove' : 'abstain'
          actions.push({ type, target: p.ref, vote })
          break
        }
        case 'delegate': {
          const m = view.members.find((x) => x.trusted) ?? view.members[0]
          if (m) actions.push({ type, to: m.ref })
          delete weights.delegate
          break
        }
        case 'topic': {
          const idea = rng.pick(TOPIC_IDEAS)!
          actions.push({ type, title: idea[0], description: idea[1] })
          delete weights.topic
          break
        }
        case 'revoke_delegation':
          actions.push({ type })
          delete weights.revoke_delegation
          break
      }
    }

    position = Math.max(-1, Math.min(1, position + (rng.next() - 0.5) * 0.2 * (1 - persona.stubbornness)))
    return {
      thought: `Offline-Modus: ${actions.length} Aktion(en) nach Regeln gewählt.`,
      actions,
      position,
      confusion: null,
    }
  }
}
