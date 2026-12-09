import { z } from 'zod'

// ─── Personas ─────────────────────────────────────────────────────────────

export const PersonaSchema = z.object({
  id: z.string().regex(/^[a-z][a-z0-9-]*$/, 'nur Kleinbuchstaben, Zahlen und Bindestriche'),
  /** Internal first name (used in the prompt so the persona has an identity) */
  name: z.string().min(1),
  /** What other people see on the platform instead of a name, e.g. "Newcomer" */
  label: z.string().min(1).max(40),
  age: z.number().int().min(14).max(110),
  /** One line: who they are in the community */
  role: z.string().min(1),
  background: z.string().min(1),
  /** Their place in Auroville: settlement, unit or service, status (Newcomer, Aurovilian …) */
  aurovilleLife: z.string().optional(),
  /** What they care about beyond any one scenario (used in lab mode for replies and new topics) */
  interests: z.array(z.string()).default([]),
  values: z.array(z.string()).default([]),
  personality: z.string().min(1),
  /** How they write (language, length, tone, typos …) */
  writingStyle: z.string().min(1),
  techSkill: z.enum(['low', 'medium', 'high']).default('medium'),
  /** normal | lurker (reads, rarely writes) | troll | delegator (prefers to delegate) | collector (wants delegations) */
  behavior: z.enum(['normal', 'lurker', 'troll', 'delegator', 'collector']).default('normal'),
  /** Chance (0–1) to open the platform in a round */
  activity: z.number().min(0).max(1),
  /** How many items they actually read per visit */
  attention: z.number().int().min(2).max(30).default(6),
  /** Max actions per visit */
  maxActions: z.number().int().min(1).max(5).default(2),
  /** 0 = changes mind easily, 1 = never */
  stubbornness: z.number().min(0).max(1).default(0.5),
  /** Persona ids they trust (delegation candidates) */
  trusts: z.array(z.string()).default([]),
  distrusts: z.array(z.string()).default([]),
  /** What they tend to say (also used by the offline brain) */
  talkingPoints: z.array(z.string()).default([]),
})
export type Persona = z.infer<typeof PersonaSchema>

// ─── Scenarios ────────────────────────────────────────────────────────────

export const ISSUE_STATUSES = ['admission', 'discussion', 'voting', 'closed'] as const
export type IssueStatus = (typeof ISSUE_STATUSES)[number]

/** Labels the app shows for issue.status */
export const STATUS_LABEL: Record<IssueStatus, string> = {
  admission: 'Discussion',
  discussion: 'Proposition',
  voting: 'Voting',
  closed: 'Closed',
}

export const ScenarioSchema = z.object({
  id: z.string(),
  title: z.string().min(3),
  description: z.string().min(10),
  /** "What is part of this topic" (ev_topic_meta.scope) */
  scope: z.string().min(3),
  /** Name of an existing area, e.g. "Water Management" (fallback: first area) */
  area: z.string().optional(),
  /** Persona id that opens the topic */
  initiator: z.string(),
  /** The question each persona has a position on (-1 … +1) */
  axis: z.object({
    question: z.string(),
    minus: z.string(),
    plus: z.string(),
  }),
  rounds: z.number().int().min(1).max(100).default(10),
  phases: z
    .array(
      z.object({
        fromRound: z.number().int().min(1),
        status: z.enum(ISSUE_STATUSES),
      })
    )
    .min(1),
  events: z.array(z.object({ round: z.number().int().min(1), text: z.string() })).default([]),
  initialPositions: z.record(z.string(), z.number().min(-1).max(1)).default({}),
  /** Subset of persona ids (default: all) */
  personas: z.array(z.string()).optional(),
})
export type Scenario = z.infer<typeof ScenarioSchema>

// ─── Actions ──────────────────────────────────────────────────────────────

export const STATEMENT_MAX = 200
export const ARGUMENT_MAX = 300
export const PROPOSAL_MAX = 600
export const TOPIC_TITLE_MAX = 120
export const TOPIC_DESCRIPTION_MAX = 600

export const PROPOSAL_VOTES = ['approve', 'abstain', 'disapprove', 'strong_disapproval'] as const
export type ProposalVote = (typeof PROPOSAL_VOTES)[number]
export const STATEMENT_VOTES = ['agree', 'pass', 'disagree'] as const
export type StatementVote = (typeof STATEMENT_VOTES)[number]

/** Actions with real database ids (what the world executes) */
export type ResolvedAction =
  | { type: 'statement'; text: string }
  | {
      type: 'argument'
      statementId: string
      parentId: string | null
      stance: 'pro' | 'contra' | 'question'
      text: string
    }
  | { type: 'rate'; statementId: string; value: number }
  | { type: 'vote_statement'; statementId: string; vote: StatementVote }
  | { type: 'proposal'; text: string }
  | { type: 'proposal_argument'; proposalId: string; stance: 'pro' | 'contra'; text: string }
  | { type: 'improvement'; proposalId: string; text: string }
  | { type: 'vote_proposal'; proposalId: string; vote: ProposalVote }
  | { type: 'delegate'; toMemberId: string }
  | { type: 'revoke_delegation' }
  | { type: 'topic'; title: string; description: string }
  | { type: 'rate_argument'; nodeId: string; value: number }
  | { type: 'vote_improvement'; improvementId: string; vote: ProposalVote }
  | { type: 'start_plan'; proposalId: string }
  | { type: 'plan_comment'; planId: string; text: string }
  | { type: 'section_suggestion'; sectionId: string; text: string }

export type ActionType = ResolvedAction['type']

/** Which actions make sense in which phase (mirrors the app's flow) */
export const PHASE_ACTIONS: Record<IssueStatus, ActionType[]> = {
  admission: ['statement', 'argument', 'rate', 'vote_statement', 'rate_argument', 'delegate', 'revoke_delegation'],
  discussion: [
    'statement',
    'argument',
    'rate',
    'vote_statement',
    'proposal',
    'proposal_argument',
    'improvement',
    'vote_improvement',
    'rate_argument',
    'delegate',
    'revoke_delegation',
  ],
  voting: [
    'argument',
    'rate',
    'vote_statement',
    'proposal_argument',
    'vote_proposal',
    'vote_improvement',
    'rate_argument',
    'start_plan',
    'plan_comment',
    'section_suggestion',
    'delegate',
    'revoke_delegation',
  ],
  closed: [],
}

export interface ActionOutcome {
  ok: boolean
  error?: string
  /** Extra info, e.g. "2 Stimmen per Delegation übernommen" */
  detail?: string
  createdId?: string
  proxied?: number
}

// ─── Snapshot of the platform state ───────────────────────────────────────

export interface MemberInfo {
  id: string
  name: string
  personaId: string | null
}

export interface RatingInfo {
  userId: string
  rating: number | null
  vote: StatementVote | null
  isProxy: boolean
}

export interface StatementInfo {
  id: string
  text: string
  authorId: string
  createdAt: string
  moderationStatus: string
  ratings: RatingInfo[]
}

export interface NodeInfo {
  id: string
  statementId: string
  parentId: string | null
  type: 'pro' | 'contra' | 'question' | 'statement'
  text: string
  authorId: string
  createdAt: string
  ratings: { userId: string; rating: number }[]
}

export interface ProposalInfo {
  id: string
  text: string
  authorId: string
  createdAt: string
  votes: { userId: string; vote: ProposalVote; isProxy: boolean }[]
  arguments: { id: string; type: 'pro' | 'contra'; text: string; authorId: string }[]
  improvements: { id: string; text: string; authorId: string; votes: { userId: string; vote: ProposalVote }[] }[]
  plan: PlanInfo | null
}

export interface PlanInfo {
  id: string
  sections: {
    id: string
    key: string
    title: string
    content: string
    suggestions: { text: string; authorId: string }[]
  }[]
  comments: { text: string; authorId: string }[]
}

export interface DelegationInfo {
  id: string
  from: string
  to: string
  issueId: string | null
  areaId: string | null
  unitId: string | null
}

export interface TopicInfo {
  id: string
  title: string
  description: string
  status: IssueStatus
  areaId: string | null
}

export interface WorldSnapshot {
  topic: TopicInfo
  members: MemberInfo[]
  statements: StatementInfo[]
  nodes: NodeInfo[]
  proposals: ProposalInfo[]
  delegations: DelegationInfo[]
}

export interface TopicListItem {
  id: string
  title: string
  description: string
  status: IssueStatus
  authorId: string
  createdAt: string
  /** Opened by a bot persona (not by a human) */
  byBot: boolean
}

export interface PreparedWorld {
  topicId: string
  memberIds: Record<string, string>
  description: string
}

export interface World {
  readonly kind: 'supabase' | 'memory'
  prepare(personas: Persona[], scenario: Scenario): Promise<PreparedWorld>
  snapshot(): Promise<WorldSnapshot>
  act(personaId: string, action: ResolvedAction): Promise<ActionOutcome>
  setStatus(status: IssueStatus): Promise<void>
  /** Lab mode: accounts only, no scenario topic */
  prepareAccounts(personas: Persona[]): Promise<PreparedWorld>
  /** Open topics on the platform (lab mode) */
  listTopics(): Promise<TopicListItem[]>
  /** Switch the topic that snapshot/act/setStatus work on */
  useTopic(topicId: string): void
  /** How many topics bots opened since this time (ISO) */
  botTopicsSince(sinceIso: string): Promise<number>
}
