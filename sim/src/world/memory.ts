import { randomUUID } from 'node:crypto'
import { findProxyDelegators, type DelegationEdge } from '../../../lib/delegation/resolveProxy'
import type {
  TopicListItem,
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
  /** All topics; `state` is the current one. Members and delegations are shared. */
  private topics = new Map<string, WorldSnapshot & { authorId: string; createdAt: string }>()
  private memberOf = new Map<string, string>()
  private clock = Date.parse('2026-01-01T08:00:00Z')

  private now() {
    this.clock += 60_000
    return new Date(this.clock).toISOString()
  }

  private members: WorldSnapshot['members'] = []
  private delegations: WorldSnapshot['delegations'] = []

  async prepareAccounts(personas: Persona[]): Promise<PreparedWorld> {
    for (const p of personas) this.memberOf.set(p.id, randomUUID())
    this.members = personas.map((p) => ({ id: this.memberOf.get(p.id)!, name: `${p.label} 🤖`, personaId: p.id }))
    return { topicId: '', memberIds: Object.fromEntries(this.memberOf), description: `Speicher-Welt (offline), ${personas.length} Personas` }
  }

  private createTopic(title: string, description: string, authorId: string): string {
    const id = randomUUID()
    const t = {
      topic: { id, title, description, status: 'admission' as IssueStatus, areaId: 'area-1' },
      members: this.members,
      statements: [],
      nodes: [],
      proposals: [],
      delegations: this.delegations,
      authorId,
      createdAt: this.now(),
    }
    this.topics.set(id, t)
    return id
  }

  async listTopics(): Promise<TopicListItem[]> {
    const bots = new Set(this.memberOf.values())
    return Array.from(this.topics.values())
      .filter((t) => t.topic.status !== 'closed')
      .map((t) => ({ id: t.topic.id, title: t.topic.title, description: t.topic.description, status: t.topic.status, authorId: t.authorId, createdAt: t.createdAt, byBot: bots.has(t.authorId) }))
      .reverse()
  }

  useTopic(topicId: string) {
    const t = this.topics.get(topicId)
    if (!t) throw new Error(`Topic ${topicId} unbekannt`)
    this.state = t
  }

  async botTopicsSince(sinceIso: string): Promise<number> {
    const bots = new Set(this.memberOf.values())
    return Array.from(this.topics.values()).filter((t) => bots.has(t.authorId) && t.createdAt >= sinceIso).length
  }

  async prepare(personas: Persona[], scenario: Scenario): Promise<PreparedWorld> {
    await this.prepareAccounts(personas)
    const topicId = this.createTopic(scenario.title, scenario.description, this.memberOf.get(scenario.initiator)!)
    this.useTopic(topicId)
    return {
      topicId,
      memberIds: Object.fromEntries(this.memberOf),
      description: `Speicher-Welt (offline), ${personas.length} Personas`,
    }
  }

  async snapshot(): Promise<WorldSnapshot> {
    const { topic, members, statements, nodes, proposals, delegations } = this.state
    return structuredClone({ topic, members, statements, nodes, proposals, delegations })
  }

  async setStatus(status: IssueStatus) {
    this.state.topic.status = status
  }

  private proxy(
    voterId: string,
    directVoters: Set<string>,
    apply: (memberId: string) => void
  ): number {
    const edges: DelegationEdge[] = this.delegations.map((d) => ({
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
        s.nodes.push({ id, statementId: a.statementId, parentId: a.parentId, type: a.stance, text: a.text, authorId: me, createdAt: this.now(), ratings: [] })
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
        s.proposals.push({ id, text: a.text, authorId: me, createdAt: this.now(), votes: [], arguments: [], improvements: [], plan: null })
        return { ok: true, createdId: id }
      }
      case 'proposal_argument':
      case 'improvement': {
        const p = s.proposals.find((x) => x.id === a.proposalId)
        if (!p) return { ok: false, error: 'Proposal existiert nicht' }
        const id = randomUUID()
        if (a.type === 'proposal_argument') p.arguments.push({ id, type: a.stance, text: a.text, authorId: me })
        else p.improvements.push({ id, text: a.text, authorId: me, votes: [] })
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
        const old = this.delegations.findIndex((d) => d.from === me && d.issueId === s.topic.id)
        if (old >= 0) this.delegations.splice(old, 1)
        this.delegations.push({ id: randomUUID(), from: me, to: a.toMemberId, issueId: s.topic.id, areaId: null, unitId: null })
        return { ok: true }
      }
      case 'revoke_delegation': {
        const i = this.delegations.findIndex((d) => d.from === me && d.issueId === s.topic.id)
        if (i < 0) return { ok: false, error: 'keine Delegation vorhanden' }
        this.delegations.splice(i, 1)
        return { ok: true }
      }
      case 'topic':
        return { ok: true, createdId: this.createTopic(a.title, a.description, me) }
      case 'rate_argument': {
        const n = s.nodes.find((x) => x.id === a.nodeId)
        if (!n) return { ok: false, error: 'Argument existiert nicht' }
        n.ratings = n.ratings.filter((r) => r.userId !== me)
        n.ratings.push({ userId: me, rating: a.value })
        return { ok: true }
      }
      case 'vote_improvement': {
        const imp = s.proposals.flatMap((p) => p.improvements).find((x) => x.id === a.improvementId)
        if (!imp) return { ok: false, error: 'Verbesserung existiert nicht' }
        imp.votes = imp.votes.filter((v) => v.userId !== me)
        imp.votes.push({ userId: me, vote: a.vote })
        return { ok: true }
      }
      case 'start_plan': {
        const p = s.proposals.find((x) => x.id === a.proposalId)
        if (!p) return { ok: false, error: 'Proposal existiert nicht' }
        if (p.plan) return { ok: false, error: 'Plan existiert schon' }
        const titles = ['Executive Summary', 'Problem Statement', 'Proposed Solution', 'Budget Breakdown', 'Timeline & Phases']
        p.plan = { id: randomUUID(), sections: titles.map((t) => ({ id: randomUUID(), key: t, title: t, content: '', suggestions: [] })), comments: [] }
        return { ok: true, createdId: p.plan.id }
      }
      case 'plan_comment': {
        const plan = s.proposals.map((p) => p.plan).find((x) => x?.id === a.planId)
        if (!plan) return { ok: false, error: 'Plan existiert nicht' }
        plan.comments.push({ text: a.text, authorId: me })
        return { ok: true }
      }
      case 'section_suggestion': {
        const sec = s.proposals.flatMap((p) => p.plan?.sections ?? []).find((x) => x.id === a.sectionId)
        if (!sec) return { ok: false, error: 'Abschnitt existiert nicht' }
        sec.suggestions.push({ text: a.text, authorId: me })
        return { ok: true }
      }
    }
  }
}
