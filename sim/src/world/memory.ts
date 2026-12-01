import { randomUUID } from 'node:crypto'
import { findProxyDelegators, type DelegationEdge } from '../../../lib/delegation/resolveProxy'
import type {
  ActionOutcome,
  IssueStatus,
  Persona,
  PreparedWorld,
  ResolvedAction,
  Scenario,
  World,
  WorldSnapshot,
} from '../types'

/**
 * In-memory platform for offline runs and tests. Uses the same proxy-vote
 * logic as the app (lib/delegation/resolveProxy) and the same basic rules.
 */
export class MemoryWorld implements World {
  readonly kind = 'memory' as const
  private state!: WorldSnapshot
  private memberOf = new Map<string, string>()
  private clock = Date.parse('2026-01-01T08:00:00Z')

  private now() {
    this.clock += 60_000
    return new Date(this.clock).toISOString()
  }

  async prepare(personas: Persona[], scenario: Scenario): Promise<PreparedWorld> {
    for (const p of personas) this.memberOf.set(p.id, randomUUID())
    const topicId = randomUUID()
    this.state = {
      topic: { id: topicId, title: scenario.title, description: scenario.description, status: 'admission', areaId: 'area-1' },
      members: personas.map((p) => ({ id: this.memberOf.get(p.id)!, name: p.name, personaId: p.id })),
      statements: [],
      nodes: [],
      proposals: [],
      delegations: [],
    }
    return {
      topicId,
      memberIds: Object.fromEntries(this.memberOf),
      description: `Speicher-Welt (offline), ${personas.length} Personas`,
    }
  }

  async snapshot(): Promise<WorldSnapshot> {
    return structuredClone(this.state)
  }

  async setStatus(status: IssueStatus) {
    this.state.topic.status = status
  }

  private proxy(
    voterId: string,
    directVoters: Set<string>,
    apply: (memberId: string) => void
  ): number {
    const edges: DelegationEdge[] = this.state.delegations.map((d) => ({
      from_member_id: d.from,
      to_member_id: d.to,
      issue_id: d.issueId,
      area_id: d.areaId,
      unit_id: d.unitId,
    }))
    const ctx = { issueId: this.state.topic.id, areaId: this.state.topic.areaId, unitId: null }
    const targets = findProxyDelegators(edges, voterId, ctx, directVoters)
    targets.forEach(apply)
    return targets.length
  }

  async act(personaId: string, a: ResolvedAction): Promise<ActionOutcome> {
    const me = this.memberOf.get(personaId)
    if (!me) return { ok: false, error: `unbekannte Persona ${personaId}` }
    const s = this.state
    switch (a.type) {
      case 'statement': {
        const id = randomUUID()
        s.statements.push({ id, text: a.text, authorId: me, createdAt: this.now(), moderationStatus: 'approved', ratings: [] })
        return { ok: true, createdId: id }
      }
      case 'argument': {
        if (!s.statements.some((x) => x.id === a.statementId)) return { ok: false, error: 'Statement existiert nicht' }
        const id = randomUUID()
        s.nodes.push({ id, statementId: a.statementId, parentId: a.parentId, type: a.stance, text: a.text, authorId: me, createdAt: this.now() })
        return { ok: true, createdId: id }
      }
      case 'rate':
      case 'vote_statement': {
        const st = s.statements.find((x) => x.id === a.statementId)
        if (!st) return { ok: false, error: 'Statement existiert nicht' }
        let row = st.ratings.find((r) => r.userId === me)
        if (!row) {
          row = { userId: me, rating: null, vote: null, isProxy: false }
          st.ratings.push(row)
        }
        if (a.type === 'rate') {
          row.rating = a.value
          return { ok: true }
        }
        row.vote = a.vote
        row.isProxy = false
        const direct = new Set(st.ratings.filter((r) => !r.isProxy).map((r) => r.userId))
        const proxied = this.proxy(me, direct, (memberId) => {
          const existing = st.ratings.find((r) => r.userId === memberId)
          if (existing) {
            existing.vote = a.vote
            existing.isProxy = true
          } else st.ratings.push({ userId: memberId, rating: null, vote: a.vote, isProxy: true })
        })
        return { ok: true, proxied }
      }
      case 'proposal': {
        const id = randomUUID()
        s.proposals.push({ id, text: a.text, authorId: me, createdAt: this.now(), votes: [], arguments: [], improvements: [] })
        return { ok: true, createdId: id }
      }
      case 'proposal_argument':
      case 'improvement': {
        const p = s.proposals.find((x) => x.id === a.proposalId)
        if (!p) return { ok: false, error: 'Proposal existiert nicht' }
        const id = randomUUID()
        if (a.type === 'proposal_argument') p.arguments.push({ id, type: a.stance, text: a.text, authorId: me })
        else p.improvements.push({ id, text: a.text, authorId: me })
        return { ok: true, createdId: id }
      }
      case 'vote_proposal': {
        const p = s.proposals.find((x) => x.id === a.proposalId)
        if (!p) return { ok: false, error: 'Proposal existiert nicht' }
        p.votes = p.votes.filter((v) => v.userId !== me)
        p.votes.push({ userId: me, vote: a.vote, isProxy: false })
        const direct = new Set(p.votes.filter((v) => !v.isProxy).map((v) => v.userId))
        const proxied = this.proxy(me, direct, (memberId) => {
          p.votes = p.votes.filter((v) => v.userId !== memberId)
          p.votes.push({ userId: memberId, vote: a.vote, isProxy: true })
        })
        return { ok: true, proxied }
      }
      case 'delegate': {
        if (a.toMemberId === me) return { ok: false, error: 'Cannot delegate to yourself' }
        s.delegations = s.delegations.filter((d) => !(d.from === me && d.issueId === s.topic.id))
        s.delegations.push({ id: randomUUID(), from: me, to: a.toMemberId, issueId: s.topic.id, areaId: null, unitId: null })
        return { ok: true }
      }
      case 'revoke_delegation': {
        const before = s.delegations.length
        s.delegations = s.delegations.filter((d) => !(d.from === me && d.issueId === s.topic.id))
        return before === s.delegations.length ? { ok: false, error: 'keine Delegation vorhanden' } : { ok: true }
      }
    }
  }
}
