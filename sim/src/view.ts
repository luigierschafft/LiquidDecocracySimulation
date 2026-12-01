import type { Rng } from './rng'
import {
  ARGUMENT_MAX,
  PHASE_ACTIONS,
  PROPOSAL_MAX,
  PROPOSAL_VOTES,
  STATEMENT_MAX,
  STATEMENT_VOTES,
  STATUS_LABEL,
  TOPIC_DESCRIPTION_MAX,
  TOPIC_TITLE_MAX,
  type ActionType,
  type IssueStatus,
  type Persona,
  type ProposalVote,
  type ResolvedAction,
  type StatementVote,
  type WorldSnapshot,
} from './types'

/**
 * What one persona actually sees on one visit. Real people do not read
 * everything: they see the newest posts, the busiest ones, replies to their
 * own posts and a few random ones (persona.attention).
 */

export interface ViewArgument {
  ref: string
  id: string
  statementId: string
  type: 'pro' | 'contra' | 'question' | 'statement'
  text: string
  author: string
  mine: boolean
  avgRating: number | null
  myRating: number | null
}

export interface ViewStatement {
  ref: string
  id: string
  text: string
  author: string
  mine: boolean
  avgRating: number | null
  ratingCount: number
  agree: number
  disagree: number
  pass: number
  myRating: number | null
  myVote: StatementVote | null
  args: ViewArgument[]
  moreArgs: number
}

export interface ViewProposal {
  ref: string
  id: string
  text: string
  author: string
  mine: boolean
  tally: Record<ProposalVote, number>
  proxyVotes: number
  myVote: { vote: ProposalVote; isProxy: boolean } | null
  args: { type: 'pro' | 'contra'; text: string; author: string }[]
  improvements: { ref: string; text: string; author: string; approve: number; against: number; myVote: ProposalVote | null }[]
  plan: { ref: string; sections: { ref: string; title: string; content: string; suggestions: number }[]; comments: { text: string; author: string }[] } | null
}

export interface ViewMember {
  ref: string
  id: string
  name: string
  personaId: string | null
  trusted: boolean
  distrusted: boolean
  posts: number
  delegationsIn: number
}

export type RefTarget =
  | { kind: 'statement'; id: string }
  | { kind: 'argument'; id: string; statementId: string }
  | { kind: 'proposal'; id: string; planId: string | null }
  | { kind: 'member'; id: string }
  | { kind: 'improvement'; id: string }
  | { kind: 'section'; id: string }
  | { kind: 'plan'; id: string }

export interface PersonaView {
  round: number
  phase: IssueStatus
  phaseLabel: string
  allowed: ActionType[]
  topic: { title: string; description: string }
  statements: ViewStatement[]
  totalStatements: number
  proposals: ViewProposal[]
  members: ViewMember[]
  myDelegation: { ref: string | null; name: string } | null
  delegatorsToMe: number
  refs: Record<string, RefTarget>
}

export function buildView(
  snap: WorldSnapshot,
  persona: Persona,
  me: string,
  round: number,
  rng: Rng
): PersonaView {
  const nameOf = (id: string) => snap.members.find((m) => m.id === id)?.name ?? 'someone'
  const refs: Record<string, RefTarget> = {}

  // RLS mirror: flagged statements are only visible to their author
  const visible = snap.statements.filter((s) => s.moderationStatus === 'approved' || s.authorId === me)
  const nodesOf = (sid: string) => snap.nodes.filter((n) => n.statementId === sid)
  const activity = (sid: string) => {
    const s = visible.find((x) => x.id === sid)!
    return s.ratings.length + nodesOf(sid).length * 2
  }

  const chosen = new Set<string>()
  const add = (ids: string[], n: number) => {
    for (const id of ids) {
      if (n <= 0 || chosen.size >= persona.attention) break
      if (!chosen.has(id)) {
        chosen.add(id)
        n--
      }
    }
  }
  const byNewest = [...visible].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((s) => s.id)
  const byActivity = [...visible].sort((a, b) => activity(b.id) - activity(a.id)).map((s) => s.id)
  // Own posts with replies from others: people come back to see answers
  const ownWithReplies = visible
    .filter((s) => s.authorId === me && nodesOf(s.id).some((n) => n.authorId !== me))
    .map((s) => s.id)

  // Posts by real people (not bots) get attention first: that is who the lab is for
  const botIds = new Set(snap.members.filter((m) => m.personaId).map((m) => m.id))
  const byHumans = byNewest.filter((id) => !botIds.has(visible.find((s) => s.id === id)!.authorId))
  add(byHumans, 2)
  add(ownWithReplies, 1)
  add(byNewest, 2)
  add(byActivity, 2)
  add(rng.shuffle(visible.map((s) => s.id)), persona.attention)

  let argCounter = 0
  const statements: ViewStatement[] = byNewest
    .filter((id) => chosen.has(id))
    .map((id, i) => {
      const s = visible.find((x) => x.id === id)!
      const ref = `S${i + 1}`
      refs[ref] = { kind: 'statement', id: s.id }
      const ratings = s.ratings.filter((r) => r.rating !== null)
      const own = s.ratings.find((r) => r.userId === me)
      const allArgs = nodesOf(s.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      // Replies to me first, then newest
      const sortedArgs = [
        ...allArgs.filter((n) => n.parentId && allArgs.find((p) => p.id === n.parentId)?.authorId === me),
        ...allArgs,
      ].filter((n, idx, arr) => arr.findIndex((x) => x.id === n.id) === idx)
      const shownArgs = sortedArgs.slice(0, 2).map((n) => {
        const aref = `A${++argCounter}`
        refs[aref] = { kind: 'argument', id: n.id, statementId: s.id }
        return {
          ref: aref,
          id: n.id,
          statementId: s.id,
          type: n.type,
          text: n.text,
          author: nameOf(n.authorId),
          mine: n.authorId === me,
          avgRating: n.ratings.length ? n.ratings.reduce((sum, r) => sum + r.rating, 0) / n.ratings.length : null,
          myRating: n.ratings.find((r) => r.userId === me)?.rating ?? null,
        }
      })
      return {
        ref,
        id: s.id,
        text: s.text,
        author: nameOf(s.authorId),
        mine: s.authorId === me,
        avgRating: ratings.length ? ratings.reduce((sum, r) => sum + (r.rating ?? 0), 0) / ratings.length : null,
        ratingCount: ratings.length,
        agree: s.ratings.filter((r) => r.vote === 'agree').length,
        disagree: s.ratings.filter((r) => r.vote === 'disagree').length,
        pass: s.ratings.filter((r) => r.vote === 'pass').length,
        myRating: own?.rating ?? null,
        myVote: own?.vote ?? null,
        args: shownArgs,
        moreArgs: Math.max(0, allArgs.length - shownArgs.length),
      }
    })

  const showProposals = snap.topic.status !== 'admission'
  let impCounter = 0
  let secCounter = 0
  const proposals: ViewProposal[] = showProposals
    ? snap.proposals.map((p, i) => {
        const ref = `P${i + 1}`
        refs[ref] = { kind: 'proposal', id: p.id, planId: p.plan?.id ?? null }
        const tally = { approve: 0, abstain: 0, disapprove: 0, strong_disapproval: 0 } as Record<ProposalVote, number>
        for (const v of p.votes) tally[v.vote]++
        const mine = p.votes.find((v) => v.userId === me)
        return {
          ref,
          id: p.id,
          text: p.text,
          author: nameOf(p.authorId),
          mine: p.authorId === me,
          tally,
          proxyVotes: p.votes.filter((v) => v.isProxy).length,
          myVote: mine ? { vote: mine.vote, isProxy: mine.isProxy } : null,
          args: p.arguments.slice(-2).map((a) => ({ type: a.type, text: a.text, author: nameOf(a.authorId) })),
          improvements: p.improvements.slice(-3).map((m) => {
            const iref = `I${++impCounter}`
            refs[iref] = { kind: 'improvement', id: m.id }
            return {
              ref: iref,
              text: m.text,
              author: nameOf(m.authorId),
              approve: m.votes.filter((v) => v.vote === 'approve').length,
              against: m.votes.filter((v) => v.vote === 'disapprove' || v.vote === 'strong_disapproval').length,
              myVote: m.votes.find((v) => v.userId === me)?.vote ?? null,
            }
          }),
          plan: p.plan
            ? (() => {
                const lref = `L${i + 1}`
                refs[lref] = { kind: 'plan', id: p.plan!.id }
                return {
                  ref: lref,
                  sections: p.plan!.sections.map((sec) => {
                    const dref = `D${++secCounter}`
                    refs[dref] = { kind: 'section', id: sec.id }
                    return { ref: dref, title: sec.title, content: sec.content, suggestions: sec.suggestions.length }
                  }),
                  comments: p.plan!.comments.slice(-2).map((c) => ({ text: c.text, author: nameOf(c.authorId) })),
                }
              })()
            : null,
        }
      })
    : []

  const relevantDelegations = snap.delegations.filter(
    (d) => d.issueId === snap.topic.id || (!d.issueId && !d.areaId && !d.unitId)
  )
  const postsBy = (id: string) =>
    snap.statements.filter((s) => s.authorId === id).length + snap.nodes.filter((n) => n.authorId === id).length

  const others = snap.members
    .filter((m) => m.id !== me)
    .map((m) => ({
      m,
      trusted: m.personaId ? persona.trusts.includes(m.personaId) : false,
      distrusted: m.personaId ? persona.distrusts.includes(m.personaId) : false,
      posts: postsBy(m.id),
    }))
    .sort((a, b) => Number(b.trusted) - Number(a.trusted) || b.posts - a.posts)
    .slice(0, 8)

  const members: ViewMember[] = others.map(({ m, trusted, distrusted, posts }, i) => {
    const ref = `M${i + 1}`
    refs[ref] = { kind: 'member', id: m.id }
    return {
      ref,
      id: m.id,
      name: m.name,
      personaId: m.personaId,
      trusted,
      distrusted,
      posts,
      delegationsIn: relevantDelegations.filter((d) => d.to === m.id).length,
    }
  })

  const myDel =
    relevantDelegations.find((d) => d.from === me && d.issueId === snap.topic.id) ??
    relevantDelegations.find((d) => d.from === me)
  const myDelegation = myDel
    ? { ref: members.find((m) => m.id === myDel.to)?.ref ?? null, name: nameOf(myDel.to) }
    : null

  return {
    round,
    phase: snap.topic.status,
    phaseLabel: STATUS_LABEL[snap.topic.status],
    allowed: PHASE_ACTIONS[snap.topic.status],
    topic: { title: snap.topic.title, description: snap.topic.description },
    statements,
    totalStatements: visible.length,
    proposals,
    members,
    myDelegation,
    delegatorsToMe: relevantDelegations.filter((d) => d.to === me).length,
    refs,
  }
}

// ─── Turning a persona's raw answer into an executable action ─────────────

export interface RawAction {
  type?: unknown
  target?: unknown
  to?: unknown
  stance?: unknown
  vote?: unknown
  value?: unknown
  text?: unknown
  title?: unknown
  description?: unknown
}

export type Resolution = { action: ResolvedAction; note?: string } | { problem: string }

function cleanText(raw: unknown, max: number): { text: string; truncated: boolean } | null {
  if (typeof raw !== 'string') return null
  const text = raw.replace(/\s+/g, ' ').trim()
  if (!text) return null
  if (text.length <= max) return { text, truncated: false }
  return { text: text.slice(0, max - 1).trimEnd() + '…', truncated: true }
}

export function resolveAction(raw: RawAction, view: PersonaView, me: string): Resolution {
  const type = String(raw.type ?? '') as ActionType
  if (!view.allowed.includes(type)) {
    return { problem: `Aktion "${raw.type}" ist in der Phase ${view.phaseLabel} nicht möglich` }
  }
  const target = typeof raw.target === 'string' ? view.refs[raw.target.trim().toUpperCase()] : undefined
  const truncNote = (t: { truncated: boolean }, max: number) =>
    t.truncated ? `Text auf ${max} Zeichen gekürzt` : undefined

  switch (type) {
    case 'statement': {
      const t = cleanText(raw.text, STATEMENT_MAX)
      if (!t) return { problem: 'Statement ohne Text' }
      return { action: { type, text: t.text }, note: truncNote(t, STATEMENT_MAX) }
    }
    case 'argument': {
      const stance = raw.stance === 'pro' || raw.stance === 'contra' || raw.stance === 'question' ? raw.stance : null
      if (!stance) return { problem: `Argument mit unbekannter Haltung "${raw.stance}"` }
      if (!target || (target.kind !== 'statement' && target.kind !== 'argument')) {
        return { problem: `Argument-Ziel "${raw.target}" ist kein sichtbares Statement/Argument` }
      }
      const t = cleanText(raw.text, ARGUMENT_MAX)
      if (!t) return { problem: 'Argument ohne Text' }
      return {
        action: {
          type,
          statementId: target.kind === 'statement' ? target.id : target.statementId,
          parentId: target.kind === 'argument' ? target.id : null,
          stance,
          text: t.text,
        },
        note: truncNote(t, ARGUMENT_MAX),
      }
    }
    case 'rate': {
      const value = typeof raw.value === 'number' ? Math.round(raw.value) : Number.NaN
      if (!target || target.kind !== 'statement') return { problem: `Bewertungs-Ziel "${raw.target}" ist kein Statement` }
      if (!(value >= 0 && value <= 10)) return { problem: `Bewertung "${raw.value}" liegt nicht zwischen 0 und 10` }
      return { action: { type, statementId: target.id, value } }
    }
    case 'vote_statement': {
      if (!target || target.kind !== 'statement') return { problem: `Ziel "${raw.target}" ist kein Statement` }
      if (!STATEMENT_VOTES.includes(raw.vote as StatementVote)) return { problem: `Unbekannte Stimme "${raw.vote}"` }
      return { action: { type, statementId: target.id, vote: raw.vote as StatementVote } }
    }
    case 'proposal': {
      const t = cleanText(raw.text, PROPOSAL_MAX)
      if (!t) return { problem: 'Proposal ohne Text' }
      return { action: { type, text: t.text }, note: truncNote(t, PROPOSAL_MAX) }
    }
    case 'proposal_argument': {
      const stance = raw.stance === 'pro' || raw.stance === 'contra' ? raw.stance : null
      if (!stance) return { problem: `Proposal-Argument mit unbekannter Haltung "${raw.stance}"` }
      if (!target || target.kind !== 'proposal') return { problem: `Ziel "${raw.target}" ist kein Proposal` }
      const t = cleanText(raw.text, ARGUMENT_MAX)
      if (!t) return { problem: 'Argument ohne Text' }
      return { action: { type, proposalId: target.id, stance, text: t.text }, note: truncNote(t, ARGUMENT_MAX) }
    }
    case 'improvement': {
      if (!target || target.kind !== 'proposal') return { problem: `Ziel "${raw.target}" ist kein Proposal` }
      const t = cleanText(raw.text, ARGUMENT_MAX)
      if (!t) return { problem: 'Verbesserung ohne Text' }
      return { action: { type, proposalId: target.id, text: t.text }, note: truncNote(t, ARGUMENT_MAX) }
    }
    case 'vote_proposal': {
      if (!target || target.kind !== 'proposal') return { problem: `Ziel "${raw.target}" ist kein Proposal` }
      if (!PROPOSAL_VOTES.includes(raw.vote as ProposalVote)) return { problem: `Unbekannte Stimme "${raw.vote}"` }
      return { action: { type, proposalId: target.id, vote: raw.vote as ProposalVote } }
    }
    case 'delegate': {
      const ref = typeof raw.to === 'string' ? raw.to : raw.target
      const member = typeof ref === 'string' ? view.refs[ref.trim().toUpperCase()] : undefined
      if (!member || member.kind !== 'member') return { problem: `Delegations-Ziel "${ref}" ist kein Mitglied` }
      if (member.id === me) return { problem: 'Delegation an sich selbst' }
      return { action: { type, toMemberId: member.id } }
    }
    case 'topic': {
      const title = cleanText(raw.title, TOPIC_TITLE_MAX)
      const description = cleanText(raw.description ?? raw.text, TOPIC_DESCRIPTION_MAX)
      if (!title || title.text.length < 5) return { problem: 'Neues Thema ohne richtigen Titel' }
      if (!description || description.text.length < 10) return { problem: 'Neues Thema ohne Beschreibung' }
      return { action: { type, title: title.text, description: description.text } }
    }
    case 'rate_argument': {
      const value = typeof raw.value === 'number' ? Math.round(raw.value) : Number.NaN
      if (!target || target.kind !== 'argument') return { problem: `Ziel "${raw.target}" ist kein Argument` }
      if (!(value >= 0 && value <= 10)) return { problem: `Bewertung "${raw.value}" liegt nicht zwischen 0 und 10` }
      return { action: { type, nodeId: target.id, value } }
    }
    case 'vote_improvement': {
      if (!target || target.kind !== 'improvement') return { problem: `Ziel "${raw.target}" ist keine Verbesserung` }
      if (!PROPOSAL_VOTES.includes(raw.vote as ProposalVote)) return { problem: `Unbekannte Stimme "${raw.vote}"` }
      return { action: { type, improvementId: target.id, vote: raw.vote as ProposalVote } }
    }
    case 'start_plan': {
      if (!target || target.kind !== 'proposal') return { problem: `Ziel "${raw.target}" ist kein Proposal` }
      if (target.planId) return { problem: 'Für dieses Proposal gibt es schon einen Plan' }
      return { action: { type, proposalId: target.id } }
    }
    case 'plan_comment': {
      if (!target || target.kind !== 'plan') return { problem: `Ziel "${raw.target}" ist kein Plan` }
      const t = cleanText(raw.text, ARGUMENT_MAX)
      if (!t) return { problem: 'Kommentar ohne Text' }
      return { action: { type, planId: target.id, text: t.text } }
    }
    case 'section_suggestion': {
      if (!target || target.kind !== 'section') return { problem: `Ziel "${raw.target}" ist kein Plan-Abschnitt` }
      const t = cleanText(raw.text, ARGUMENT_MAX)
      if (!t) return { problem: 'Vorschlag ohne Text' }
      return { action: { type, sectionId: target.id, text: t.text } }
    }
    case 'revoke_delegation':
      if (!view.myDelegation) return { problem: 'Keine Delegation zum Zurücknehmen' }
      return { action: { type } }
    default:
      return { problem: `Unbekannte Aktion "${raw.type}"` }
  }
}
