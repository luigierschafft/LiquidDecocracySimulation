import { randomBytes } from 'node:crypto'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { applyProxyVotes } from '../../../lib/delegation/resolveProxy'
import { SECTION_TEMPLATE } from '../../../lib/execution/sections'
import type { SimConfig } from '../env'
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
 * The real platform. Every persona logs in as a normal user (anon key +
 * own session), so every action goes through the same row-level security
 * rules as a human in the browser. Payloads mirror the app's components and
 * API routes. The service-role key is only used to create accounts, read
 * snapshots and write proxy votes (exactly like the app's server routes).
 */

const NO_SESSION = { auth: { persistSession: false, autoRefreshToken: false } }

export function adminClient(cfg: SimConfig): SupabaseClient {
  return createClient(cfg.supabaseUrl, cfg.serviceRoleKey, NO_SESSION)
}

export function botEmail(cfg: SimConfig, personaId: string) {
  return `${personaId}@${cfg.emailDomain}`
}

export function isBotEmail(cfg: SimConfig, email: string | null | undefined) {
  return !!email && email.toLowerCase().endsWith(`@${cfg.emailDomain.toLowerCase()}`)
}

function fmt(error: { code?: string; message: string } | null | undefined): string {
  if (!error) return 'unbekannter Fehler'
  return error.code ? `${error.code}: ${error.message}` : error.message
}

/** Refuse to fill a database that looks like the real community database. */
export async function assertTestDatabase(cfg: SimConfig, admin: SupabaseClient) {
  // A separate invite-only platform (e.g. "lab") keeps bots away from real
  // discussions, so it is fine even in the real database.
  const { data: platform } = await admin.from('platform').select('is_invite_only').eq('slug', cfg.platformSlug).maybeSingle()
  if (platform?.is_invite_only && cfg.platformSlug !== 'auroville') return
  const { data, error } = await admin.from('member').select('email')
  if (error) {
    throw new Error(
      `Kann die Datenbank nicht lesen (${fmt(error)}).\n` +
        '→ Stimmen SIM_SUPABASE_URL und SIM_SUPABASE_SERVICE_ROLE_KEY? Sind die Migrationen eingespielt?'
    )
  }
  const humans = (data ?? []).filter((m) => !isBotEmail(cfg, m.email as string))
  // 8 demo members come from the seed migrations
  if (humans.length > 20 && !cfg.allowSharedDb) {
    throw new Error(
      `Diese Datenbank hat ${humans.length} echte Mitglieder. Das sieht nach eurer echten Datenbank aus.\n` +
        'Die Simulation läuft nur auf einer eigenen Test-Datenbank (siehe sim/README.md).\n' +
        'Wenn du sicher bist, dass es eine Test-Datenbank ist: SIM_ALLOW_SHARED_DB=1 in sim/.env.sim setzen.'
    )
  }
}

async function findUserIdByEmail(admin: SupabaseClient, email: string): Promise<string | null> {
  for (let page = 1; page < 50; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 })
    if (error) throw new Error(`Benutzerliste nicht lesbar: ${error.message}`)
    const hit = data.users.find((u) => u.email?.toLowerCase() === email.toLowerCase())
    if (hit) return hit.id
    if (data.users.length < 1000) return null
  }
  return null
}

/**
 * Creates (or reuses) the account for a persona, approves it, adds it to the
 * platform and returns a logged-in client.
 */
export async function ensureBotAccount(
  cfg: SimConfig,
  admin: SupabaseClient,
  platformId: string,
  persona: Pick<Persona, 'id' | 'name' | 'label' | 'role'>
): Promise<{ id: string; client: SupabaseClient }> {
  const email = botEmail(cfg, persona.id)
  // Fresh random password per run: nothing to store, nothing to leak.
  const password = `sim-${randomBytes(18).toString('base64url')}`
  let id = await findUserIdByEmail(admin, email)
  if (id) {
    const { error } = await admin.auth.admin.updateUserById(id, { password })
    if (error) throw new Error(`Konto ${email}: ${error.message}`)
  } else {
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { display_name: persona.label, simulated: true },
    })
    if (error || !data.user) throw new Error(`Konto ${email} anlegen: ${error?.message}`)
    id = data.user.id
  }

  const { error: memberError } = await admin
    .from('member')
    .update({
      display_name: `${persona.label} 🤖`,
      is_approved: true,
      bio: `Simulated persona (Agora Sim): ${persona.role}`,
    })
    .eq('id', id)
  if (memberError) throw new Error(`Mitglied ${persona.id}: ${fmt(memberError)}`)

  const { error: pmError } = await admin
    .from('platform_member')
    .upsert({ platform_id: platformId, user_id: id, role: 'member', status: 'approved' }, { onConflict: 'platform_id,user_id' })
  if (pmError) throw new Error(`Plattform-Mitgliedschaft ${persona.id}: ${fmt(pmError)}`)

  const client = createClient(cfg.supabaseUrl, cfg.anonKey, NO_SESSION)
  const { error: loginError } = await client.auth.signInWithPassword({ email, password })
  if (loginError) throw new Error(`Login ${email}: ${loginError.message}`)
  return { id, client }
}

/** Log in a bot whose account was created beforehand (SQL), using SIM_BOT_PASSWORD. */
export async function loginBot(cfg: SimConfig, personaId: string): Promise<{ id: string; client: SupabaseClient }> {
  const client = createClient(cfg.supabaseUrl, cfg.anonKey, NO_SESSION)
  const { data, error } = await client.auth.signInWithPassword({ email: botEmail(cfg, personaId), password: cfg.botPassword ?? '' })
  if (error || !data.user) {
    throw new Error(`Login für Bot ${personaId} fehlgeschlagen (${error?.message}). Wurden die Bot-Konten angelegt?`)
  }
  return { id: data.user.id, client }
}

export class SupabaseWorld implements World {
  readonly kind = 'supabase' as const
  /** Service-role client, or null when running without the service key */
  private admin: SupabaseClient | null
  private clients = new Map<string, SupabaseClient>()
  private memberIds: Record<string, string> = {}
  private topicId = ''
  private areaId: string | null = null
  private platformId = ''

  constructor(private cfg: SimConfig, private opts: { topicId?: string } = {}) {
    this.admin = cfg.serviceRoleKey ? adminClient(cfg) : null
  }

  /** Client for reading: service role if available, otherwise a bot session */
  private get db(): SupabaseClient {
    if (this.admin) return this.admin
    const first = this.clients.values().next().value
    if (!first) throw new Error('Noch kein Bot angemeldet')
    return first
  }

  private warned = false
  private warnNoAdmin(what: string) {
    if (this.warned) return
    this.warned = true
    console.warn(`   ⚠ Ohne Service-Key: ${what} wird übersprungen.`)
  }

  async prepareAccounts(personas: Persona[]): Promise<PreparedWorld> {
    const anon = createClient(this.cfg.supabaseUrl, this.cfg.anonKey, NO_SESSION)
    await assertTestDatabase(this.cfg, this.admin ?? anon)

    const { data: platform } = await (this.admin ?? anon).from('platform').select('id, slug').eq('slug', this.cfg.platformSlug).maybeSingle()
    if (!platform) throw new Error(`Plattform "${this.cfg.platformSlug}" gibt es nicht. Sind alle Migrationen eingespielt?`)
    this.platformId = platform.id

    for (const p of personas) {
      const { id, client } = this.admin
        ? await ensureBotAccount(this.cfg, this.admin, this.platformId, p)
        : await loginBot(this.cfg, p.id)
      this.memberIds[p.id] = id
      this.clients.set(p.id, client)
    }
    this.areaId = await this.findArea()
    return {
      topicId: '',
      memberIds: { ...this.memberIds },
      description: `Supabase ${this.cfg.supabaseUrl} · Plattform "${this.cfg.platformSlug}"`,
    }
  }

  async listTopics(): Promise<TopicListItem[]> {
    const { data, error } = await this.db
      .from('issue')
      .select('id, title, description, status, author_id, created_at')
      .eq('platform_id', this.platformId)
      .not('status', 'in', '(closed,draft)')
      .order('created_at', { ascending: false })
      .limit(30)
    if (error) throw new Error(`Topics lesen: ${fmt(error)}`)
    const bots = new Set(Object.values(this.memberIds))
    return (data ?? []).map((t) => ({
      id: t.id,
      title: t.title,
      description: t.description ?? '',
      status: t.status as IssueStatus,
      authorId: t.author_id,
      createdAt: t.created_at,
      byBot: bots.has(t.author_id),
    }))
  }

  useTopic(topicId: string) {
    this.topicId = topicId
  }

  async botTopicsSince(sinceIso: string): Promise<number> {
    const ids = Object.values(this.memberIds)
    if (ids.length === 0) return 0
    const { count } = await this.db
      .from('issue')
      .select('id', { count: 'exact', head: true })
      .eq('platform_id', this.platformId)
      .in('author_id', ids)
      .gte('created_at', sinceIso)
    return count ?? 0
  }

  async prepare(personas: Persona[], scenario: Scenario): Promise<PreparedWorld> {
    await this.prepareAccounts(personas)

    if (this.opts.topicId) {
      const { data: issue } = await this.db.from('issue').select('id, area_id').eq('id', this.opts.topicId).maybeSingle()
      if (!issue) throw new Error(`Topic ${this.opts.topicId} nicht gefunden`)
      this.topicId = issue.id
      this.areaId = issue.area_id
    } else {
      this.areaId = await this.findArea(scenario.area)
      const initiator = this.clients.get(scenario.initiator)!
      // Same insert as app/proposals/new/NewProposalForm.tsx
      const { data: issue, error } = await initiator
        .from('issue')
        .insert({
          title: `${this.cfg.titlePrefix}${scenario.title}`,
          description: scenario.description,
          author_id: this.memberIds[scenario.initiator],
          area_id: this.areaId,
          status: 'admission',
          duration: '3_months',
          closes_at: new Date(Date.now() + 90 * 24 * 3600 * 1000).toISOString(),
          platform_id: this.platformId,
        })
        .select('id')
        .single()
      if (error || !issue) throw new Error(`Topic anlegen fehlgeschlagen: ${fmt(error)}`)
      this.topicId = issue.id
      const { error: metaError } = await initiator
        .from('ev_topic_meta')
        .insert({ issue_id: this.topicId, about: scenario.description, scope: scenario.scope })
      if (metaError) console.warn(`   ⚠ Topic-Beschreibung (ev_topic_meta) nicht gespeichert: ${fmt(metaError)}`)
    }

    return {
      topicId: this.topicId,
      memberIds: { ...this.memberIds },
      description: `Supabase ${this.cfg.supabaseUrl} · Plattform "${this.cfg.platformSlug}"`,
    }
  }

  private async findArea(name?: string): Promise<string | null> {
    if (name) {
      const { data } = await this.db.from('area').select('id').eq('name', name).limit(1)
      if (data?.[0]) return data[0].id
    }
    const { data } = await this.db.from('area').select('id').order('name').limit(1)
    return data?.[0]?.id ?? null
  }

  async setStatus(status: IssueStatus) {
    // Like app/api/admin/transition (runs with the service role)
    if (!this.admin) return this.warnNoAdmin('Phasen-Wechsel von Bot-Themen')
    const { error } = await this.admin.from('issue').update({ status }).eq('id', this.topicId)
    if (error) throw new Error(`Phase setzen fehlgeschlagen: ${fmt(error)}`)
  }

  async snapshot(): Promise<WorldSnapshot> {
    const a = this.db
    const { data: issue, error } = await a.from('issue').select('id, title, description, status, area_id, author_id').eq('id', this.topicId).single()
    if (error || !issue) throw new Error(`Topic lesen: ${fmt(error)}`)

    const { data: pms } = await a.from('platform_member').select('user_id').eq('platform_id', this.platformId).eq('status', 'approved')
    const memberIdList = Array.from(new Set([...(pms ?? []).map((r) => r.user_id as string), ...Object.values(this.memberIds)]))
    const personaByMember = new Map(Object.entries(this.memberIds).map(([pid, mid]) => [mid, pid]))

    const { data: statements } = await a
      .from('ev_statements')
      .select('id, text, author_id, created_at, moderation_status')
      .eq('issue_id', this.topicId)
      .order('created_at')
    const sIds = (statements ?? []).map((s) => s.id as string)
    const [{ data: ratings }, { data: nodes }] = await Promise.all([
      sIds.length
        ? a.from('ev_statement_ratings').select('statement_id, user_id, rating, vote, is_proxy').in('statement_id', sIds)
        : Promise.resolve({ data: [] as Record<string, unknown>[] }),
      sIds.length
        ? a.from('ev_discussion_nodes').select('id, statement_id, parent_id, type, text, author_id, created_at').in('statement_id', sIds).order('created_at')
        : Promise.resolve({ data: [] as Record<string, unknown>[] }),
    ])

    const { data: proposals } = await a.from('ev_topic_proposals').select('id, text, author_id, created_at').eq('issue_id', this.topicId).order('created_at')
    const pIds = (proposals ?? []).map((p) => p.id as string)
    const empty = Promise.resolve({ data: [] as Record<string, unknown>[] })
    const [{ data: votes }, { data: args }, { data: imps }] = await Promise.all([
      pIds.length ? a.from('ev_proposal_votes').select('proposal_id, user_id, vote, is_proxy').in('proposal_id', pIds) : empty,
      pIds.length ? a.from('ev_proposal_arguments').select('id, proposal_id, type, text, author_id').in('proposal_id', pIds).order('created_at') : empty,
      pIds.length ? a.from('ev_proposed_improvements').select('id, proposal_id, text, author_id').in('proposal_id', pIds).order('created_at') : empty,
    ])
    const impIds = (imps ?? []).map((x) => (x as { id: string }).id)
    const nodeIds = (nodes ?? []).map((x) => (x as { id: string }).id)
    const [{ data: impVotes }, { data: argRatings }, { data: plans }] = await Promise.all([
      impIds.length ? a.from('ev_improvement_votes').select('improvement_id, user_id, vote').in('improvement_id', impIds) : empty,
      nodeIds.length ? a.from('ev_argument_ratings').select('node_id, user_id, rating').in('node_id', nodeIds) : empty,
      pIds.length ? a.from('ev_execution_plans').select('id, proposal_id').in('proposal_id', pIds) : empty,
    ])
    const planIds = (plans ?? []).map((x) => (x as { id: string }).id)
    const [{ data: sections }, { data: comments }] = await Promise.all([
      planIds.length ? a.from('ev_execution_sections').select('id, plan_id, key, title, content, sort_order').in('plan_id', planIds).order('sort_order') : empty,
      planIds.length ? a.from('ev_execution_comments').select('plan_id, text, author_id, created_at').in('plan_id', planIds).order('created_at') : empty,
    ])
    const secIds = (sections ?? []).map((x) => (x as { id: string }).id)
    const { data: secSuggestions } = secIds.length
      ? await a.from('ev_section_improvements').select('section_id, text, author_id').in('section_id', secIds)
      : { data: [] as Record<string, unknown>[] }

    const { data: delegations } = memberIdList.length
      ? await a.from('delegation').select('id, from_member_id, to_member_id, issue_id, area_id, unit_id').in('from_member_id', memberIdList)
      : { data: [] as Record<string, unknown>[] }

    const rows = <T>(x: unknown) => (x ?? []) as T[]
    type R = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
    // Without the service key a bot only sees its own platform membership:
    // also include everyone who wrote or voted in this topic.
    const authorIds = [issue.author_id, ...rows<R>(statements), ...rows<R>(nodes), ...rows<R>(proposals), ...rows<R>(args), ...rows<R>(imps)]
      .map((x) => (typeof x === 'string' ? x : (x.author_id as string)))
      .concat(rows<R>(votes).map((v) => v.user_id as string), rows<R>(ratings).map((r) => r.user_id as string))
      .filter(Boolean)
    const allMemberIds = Array.from(new Set([...memberIdList, ...authorIds]))
    const { data: members } = await a.from('member').select('id, display_name, email').in('id', allMemberIds)

    return {
      topic: {
        id: issue.id,
        title: issue.title,
        description: issue.description ?? '',
        status: issue.status as IssueStatus,
        areaId: issue.area_id,
      },
      members: rows<R>(members).map((m) => ({
        id: m.id,
        name: (m.display_name as string) || String(m.email ?? '').split('@')[0] || 'member',
        personaId: personaByMember.get(m.id) ?? null,
      })),
      statements: rows<R>(statements).map((s) => ({
        id: s.id,
        text: s.text,
        authorId: s.author_id,
        createdAt: s.created_at,
        moderationStatus: s.moderation_status ?? 'approved',
        ratings: rows<R>(ratings)
          .filter((r) => r.statement_id === s.id)
          .map((r) => ({ userId: r.user_id, rating: r.rating, vote: r.vote, isProxy: !!r.is_proxy })),
      })),
      nodes: rows<R>(nodes).map((n) => ({
        id: n.id,
        statementId: n.statement_id,
        parentId: n.parent_id,
        type: n.type,
        text: n.text,
        authorId: n.author_id,
        createdAt: n.created_at,
        ratings: rows<R>(argRatings)
          .filter((r) => r.node_id === n.id)
          .map((r) => ({ userId: r.user_id, rating: r.rating })),
      })),
      proposals: rows<R>(proposals).map((p) => ({
        id: p.id,
        text: p.text,
        authorId: p.author_id,
        createdAt: p.created_at,
        votes: rows<R>(votes)
          .filter((v) => v.proposal_id === p.id)
          .map((v) => ({ userId: v.user_id, vote: v.vote, isProxy: !!v.is_proxy })),
        arguments: rows<R>(args)
          .filter((x) => x.proposal_id === p.id)
          .map((x) => ({ id: x.id, type: x.type, text: x.text, authorId: x.author_id })),
        improvements: rows<R>(imps)
          .filter((x) => x.proposal_id === p.id)
          .map((x) => ({
            id: x.id,
            text: x.text,
            authorId: x.author_id,
            votes: rows<R>(impVotes)
              .filter((v) => v.improvement_id === x.id)
              .map((v) => ({ userId: v.user_id, vote: v.vote })),
          })),
        plan: (() => {
          const pl = rows<R>(plans).find((x) => x.proposal_id === p.id)
          if (!pl) return null
          return {
            id: pl.id,
            sections: rows<R>(sections)
              .filter((x) => x.plan_id === pl.id)
              .map((x) => ({
                id: x.id,
                key: x.key,
                title: x.title,
                content: x.content ?? '',
                suggestions: rows<R>(secSuggestions)
                  .filter((g) => g.section_id === x.id)
                  .map((g) => ({ text: g.text, authorId: g.author_id })),
              })),
            comments: rows<R>(comments)
              .filter((x) => x.plan_id === pl.id)
              .map((x) => ({ text: x.text, authorId: x.author_id })),
          }
        })(),
      })),
      delegations: rows<R>(delegations).map((d) => ({
        id: d.id,
        from: d.from_member_id,
        to: d.to_member_id,
        issueId: d.issue_id,
        areaId: d.area_id,
        unitId: d.unit_id,
      })),
    }
  }

  async act(personaId: string, a: ResolvedAction): Promise<ActionOutcome> {
    const c = this.clients.get(personaId)
    const me = this.memberIds[personaId]
    if (!c || !me) return { ok: false, error: `Persona ${personaId} ist nicht angemeldet` }

    switch (a.type) {
      case 'statement': {
        // components/discussion/AddStatementForm.tsx
        const { data, error } = await c
          .from('ev_statements')
          .insert({ issue_id: this.topicId, text: a.text, author_id: me, source_links: [] })
          .select('id')
          .single()
        return error ? { ok: false, error: fmt(error) } : { ok: true, createdId: data.id }
      }
      case 'argument': {
        // components/discussion/DiscussionNode.tsx / KialoTreeView.tsx
        const { data, error } = await c
          .from('ev_discussion_nodes')
          .insert({ statement_id: a.statementId, parent_id: a.parentId, type: a.stance, text: a.text, author_id: me, source_links: [] })
          .select('id')
          .single()
        return error ? { ok: false, error: fmt(error) } : { ok: true, createdId: data.id }
      }
      case 'rate': {
        // components/discussion/StatementRating.tsx
        const { error } = await c
          .from('ev_statement_ratings')
          .upsert({ statement_id: a.statementId, user_id: me, rating: a.value }, { onConflict: 'statement_id,user_id' })
        return error ? { ok: false, error: fmt(error) } : { ok: true }
      }
      case 'vote_statement': {
        // app/api/vote/statement/route.ts
        const { error } = await c
          .from('ev_statement_ratings')
          .upsert({ statement_id: a.statementId, user_id: me, vote: a.vote, is_proxy: false }, { onConflict: 'statement_id,user_id' })
        if (error) return { ok: false, error: fmt(error) }
        const proxy = await applyProxyVotes({
          supabase: c,
          writeClient: this.admin,
          voterId: me,
          issueId: this.topicId,
          areaId: this.areaId,
          tableName: 'ev_statement_ratings',
          idField: 'statement_id',
          idValue: a.statementId,
          userField: 'user_id',
          voteField: 'vote',
          voteValue: a.vote,
        })
        return proxyOutcome(proxy)
      }
      case 'proposal': {
        // components/proposals/AddTopicProposalForm.tsx
        const { data, error } = await c
          .from('ev_topic_proposals')
          .insert({ issue_id: this.topicId, text: a.text, author_id: me })
          .select('id')
          .single()
        return error ? { ok: false, error: fmt(error) } : { ok: true, createdId: data.id }
      }
      case 'proposal_argument': {
        // components/proposals/TopicProposalCard.tsx
        const { data, error } = await c
          .from('ev_proposal_arguments')
          .insert({ proposal_id: a.proposalId, type: a.stance, text: a.text, author_id: me })
          .select('id')
          .single()
        return error ? { ok: false, error: fmt(error) } : { ok: true, createdId: data.id }
      }
      case 'improvement': {
        // components/proposals/ProposedImprovements.tsx
        const { data, error } = await c
          .from('ev_proposed_improvements')
          .insert({ proposal_id: a.proposalId, text: a.text, author_id: me })
          .select('id')
          .single()
        return error ? { ok: false, error: fmt(error) } : { ok: true, createdId: data.id }
      }
      case 'vote_proposal': {
        // app/api/vote/proposal/route.ts
        const { error } = await c
          .from('ev_proposal_votes')
          .upsert({ proposal_id: a.proposalId, user_id: me, vote: a.vote, is_proxy: false }, { onConflict: 'proposal_id,user_id' })
        if (error) return { ok: false, error: fmt(error) }
        const proxy = await applyProxyVotes({
          supabase: c,
          writeClient: this.admin,
          voterId: me,
          issueId: this.topicId,
          areaId: this.areaId,
          tableName: 'ev_proposal_votes',
          idField: 'proposal_id',
          idValue: a.proposalId,
          userField: 'user_id',
          voteField: 'vote',
          voteValue: a.vote,
        })
        return proxyOutcome(proxy)
      }
      case 'delegate': {
        // components/delegation/DelegationManager.tsx (scope "topic"). Changing
        // the delegate = revoke the old one, then add the new one.
        await c.from('delegation').delete().eq('from_member_id', me).eq('issue_id', this.topicId)
        const { error } = await c.from('delegation').insert({ from_member_id: me, to_member_id: a.toMemberId, issue_id: this.topicId })
        return error ? { ok: false, error: fmt(error) } : { ok: true }
      }
      case 'topic': {
        // app/proposals/new/NewProposalForm.tsx ("New Topic")
        const { data, error } = await c
          .from('issue')
          .insert({
            title: a.title,
            description: a.description,
            author_id: me,
            area_id: this.areaId,
            status: 'admission',
            duration: '3_months',
            closes_at: new Date(Date.now() + 90 * 24 * 3600 * 1000).toISOString(),
            platform_id: this.platformId,
          })
          .select('id')
          .single()
        if (error) return { ok: false, error: fmt(error) }
        await c.from('ev_topic_meta').insert({ issue_id: data.id, about: a.description, scope: a.description })
        return { ok: true, createdId: data.id }
      }
      case 'rate_argument': {
        // app/api/vote/argument/route.ts
        const { error } = await c
          .from('ev_argument_ratings')
          .upsert({ node_id: a.nodeId, user_id: me, rating: a.value, is_proxy: false }, { onConflict: 'node_id,user_id' })
        if (error) return { ok: false, error: fmt(error) }
        const proxy = await applyProxyVotes({
          supabase: c,
          writeClient: this.admin,
          voterId: me,
          issueId: this.topicId,
          areaId: this.areaId,
          tableName: 'ev_argument_ratings',
          idField: 'node_id',
          idValue: a.nodeId,
          userField: 'user_id',
          voteField: 'rating',
          voteValue: a.value,
        })
        return proxyOutcome(proxy)
      }
      case 'vote_improvement': {
        // components/proposals/ProposedImprovements.tsx
        const { error } = await c
          .from('ev_improvement_votes')
          .upsert({ improvement_id: a.improvementId, user_id: me, vote: a.vote }, { onConflict: 'improvement_id,user_id' })
        return error ? { ok: false, error: fmt(error) } : { ok: true }
      }
      case 'start_plan': {
        // components/execution/CreateWorkspaceButton.tsx + the sections the plan page creates on first load
        const { data: plan, error } = await c
          .from('ev_execution_plans')
          .insert({ issue_id: this.topicId, proposal_id: a.proposalId })
          .select('id')
          .single()
        if (error || !plan) return { ok: false, error: fmt(error) }
        await c.from('ev_execution_team').insert({ plan_id: plan.id, user_id: me, role: 'Team Lead', status: 'active', is_lead: true })
        const { error: secError } = await c.from('ev_execution_sections').upsert(
          SECTION_TEMPLATE.map((t) => ({ plan_id: plan.id, key: t.key, title: t.title, content: '', sort_order: t.sort_order })),
          { onConflict: 'plan_id,key', ignoreDuplicates: true }
        )
        return secError ? { ok: true, createdId: plan.id, detail: `Plan angelegt, Abschnitte fehlgeschlagen: ${fmt(secError)}` } : { ok: true, createdId: plan.id }
      }
      case 'plan_comment': {
        // components/execution/ExecutionComments.tsx
        const { error } = await c.from('ev_execution_comments').insert({ plan_id: a.planId, author_id: me, text: a.text })
        return error ? { ok: false, error: fmt(error) } : { ok: true }
      }
      case 'section_suggestion': {
        // components/execution/SectionEditor.tsx ("suggest an improvement")
        const { error } = await c.from('ev_section_improvements').insert({ section_id: a.sectionId, author_id: me, text: a.text })
        return error ? { ok: false, error: fmt(error) } : { ok: true }
      }
      case 'revoke_delegation': {
        const { data, error } = await c.from('delegation').delete().eq('from_member_id', me).eq('issue_id', this.topicId).select('id')
        if (error) return { ok: false, error: fmt(error) }
        return data && data.length > 0 ? { ok: true } : { ok: false, error: 'keine Delegation vorhanden' }
      }
    }
  }
}

function proxyOutcome(proxy: { proxied: number; error: string | null }): ActionOutcome {
  if (proxy.error) {
    return { ok: true, proxied: 0, detail: `Stimme gespeichert, aber Delegations-Stimmen fehlgeschlagen: ${proxy.error}` }
  }
  return { ok: true, proxied: proxy.proxied, detail: proxy.proxied ? `${proxy.proxied} Stimme(n) per Delegation übernommen` : undefined }
}
