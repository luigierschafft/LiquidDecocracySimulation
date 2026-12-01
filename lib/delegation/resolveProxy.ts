import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * Liquid-democracy proxy votes.
 *
 * When a member votes directly, everyone whose delegation chain ends at that
 * member gets a proxy vote (is_proxy = true) with the same value — unless they
 * voted directly themselves.
 *
 * Rules (same precedence as lib/delegation/resolve.ts):
 *   - A member's *effective* delegation for a topic is the most specific one:
 *     issue > area > unit > global. A global delegation to A does not apply
 *     when the member also has an issue delegation to X for this topic.
 *   - Chains are followed transitively (C → B → A), but stop at members who
 *     voted directly: if B voted, C follows B, not A.
 *   - Cycles are ignored safely.
 */

export interface DelegationEdge {
  from_member_id: string
  to_member_id: string
  issue_id: string | null
  area_id: string | null
  unit_id: string | null
}

export interface DelegationContext {
  issueId: string | null
  areaId: string | null
  unitId: string | null
}

function isGlobal(d: DelegationEdge) {
  return !d.issue_id && !d.area_id && !d.unit_id
}

/** The member this member effectively delegates to for the context, or null. */
export function effectiveDelegationTarget(
  edges: DelegationEdge[],
  memberId: string,
  ctx: DelegationContext
): string | null {
  const own = edges.filter((d) => d.from_member_id === memberId)
  const pick =
    (ctx.issueId ? own.find((d) => d.issue_id === ctx.issueId) : undefined) ??
    (ctx.areaId ? own.find((d) => d.area_id === ctx.areaId) : undefined) ??
    (ctx.unitId ? own.find((d) => d.unit_id === ctx.unitId) : undefined) ??
    own.find(isGlobal)
  return pick?.to_member_id ?? null
}

/**
 * All members whose vote should follow `voterId` for this context.
 * `directVoters` are members who already voted themselves on this item.
 */
export function findProxyDelegators(
  edges: DelegationEdge[],
  voterId: string,
  ctx: DelegationContext,
  directVoters: Set<string> = new Set()
): string[] {
  // effective delegate per member → reverse adjacency (delegate → delegators)
  const reverse = new Map<string, string[]>()
  const members = Array.from(new Set(edges.map((d) => d.from_member_id)))
  for (const m of members) {
    const target = effectiveDelegationTarget(edges, m, ctx)
    if (!target) continue
    const list = reverse.get(target) ?? []
    list.push(m)
    reverse.set(target, list)
  }

  const result: string[] = []
  const visited = new Set<string>([voterId])
  const queue = [voterId]
  while (queue.length > 0) {
    const current = queue.shift()!
    for (const delegator of reverse.get(current) ?? []) {
      if (visited.has(delegator)) continue
      visited.add(delegator)
      // A direct voter keeps their own vote, and their delegators follow them.
      if (directVoters.has(delegator)) continue
      result.push(delegator)
      queue.push(delegator)
    }
  }
  return result
}

async function loadContext(
  supabase: SupabaseClient,
  issueId: string | null,
  areaId: string | null,
  unitId?: string | null
): Promise<DelegationContext> {
  let resolvedUnit = unitId ?? null
  if (resolvedUnit === null && areaId) {
    const { data } = await supabase.from('area').select('unit_id').eq('id', areaId).maybeSingle()
    resolvedUnit = (data as { unit_id?: string | null } | null)?.unit_id ?? null
  }
  return { issueId, areaId, unitId: resolvedUnit }
}

async function loadRelevantEdges(
  supabase: SupabaseClient,
  ctx: DelegationContext
): Promise<DelegationEdge[]> {
  const filters = ['and(issue_id.is.null,area_id.is.null,unit_id.is.null)']
  if (ctx.issueId) filters.push(`issue_id.eq.${ctx.issueId}`)
  if (ctx.areaId) filters.push(`area_id.eq.${ctx.areaId}`)
  if (ctx.unitId) filters.push(`unit_id.eq.${ctx.unitId}`)

  const { data, error } = await supabase
    .from('delegation')
    .select('from_member_id, to_member_id, issue_id, area_id, unit_id')
    .or(filters.join(','))
  if (error) throw new Error(`delegation lookup failed: ${error.message}`)
  return (data ?? []) as DelegationEdge[]
}

/**
 * Returns all member IDs that transitively delegated to `voterId`
 * for the given issue / area context (kept for backwards compatibility).
 */
export async function getTransitiveDelegators(
  voterId: string,
  issueId: string | null,
  areaId: string | null,
  supabase: SupabaseClient
): Promise<string[]> {
  const ctx = await loadContext(supabase, issueId, areaId)
  const edges = await loadRelevantEdges(supabase, ctx)
  return findProxyDelegators(edges, voterId, ctx)
}

/**
 * After a direct vote is cast, upsert proxy votes for all delegating members
 * who haven't voted directly.
 *
 * tableName: 'vote' | 'ev_statement_ratings' | 'ev_proposal_votes' | 'ev_argument_ratings'
 * idField:   FK column (e.g. 'initiative_id', 'statement_id', 'proposal_id', 'node_id')
 * userField: user column (e.g. 'member_id', 'user_id')
 * voteField: vote column (e.g. 'value', 'vote', 'rating')
 *
 * writeClient: client used to write the proxy rows. Proxy rows belong to
 * *other* members, so row-level security blocks them for the voter's own
 * session — pass the service-role client from a server route (after checking
 * the voter). Falls back to `supabase`.
 */
export async function applyProxyVotes(opts: {
  supabase: SupabaseClient
  writeClient?: SupabaseClient | null
  voterId: string
  issueId: string | null
  areaId: string | null
  unitId?: string | null
  tableName: string
  idField: string
  idValue: string
  userField: string
  voteField: string
  voteValue: string | number
}): Promise<{ proxied: number; error: string | null }> {
  const { supabase, voterId, tableName, idField, idValue, userField, voteField, voteValue } = opts
  const writer = opts.writeClient ?? supabase

  try {
    const ctx = await loadContext(supabase, opts.issueId, opts.areaId, opts.unitId)
    const edges = await loadRelevantEdges(supabase, ctx)
    if (edges.length === 0) return { proxied: 0, error: null }

    const { data: direct, error: directError } = await supabase
      .from(tableName)
      .select(userField)
      .eq(idField, idValue)
      .eq('is_proxy', false)
    if (directError) return { proxied: 0, error: directError.message }

    const directVoters = new Set(
      ((direct ?? []) as unknown as Record<string, string>[]).map((r) => r[userField])
    )
    directVoters.add(voterId)

    const proxyTargets = findProxyDelegators(edges, voterId, ctx, directVoters)
    if (proxyTargets.length === 0) return { proxied: 0, error: null }

    const { error } = await writer.from(tableName).upsert(
      proxyTargets.map((memberId) => ({
        [idField]: idValue,
        [userField]: memberId,
        [voteField]: voteValue,
        is_proxy: true,
      })),
      { onConflict: `${idField},${userField}` }
    )
    if (error) {
      console.error(`[applyProxyVotes] ${tableName}: ${error.message}`)
      return { proxied: 0, error: error.message }
    }
    return { proxied: proxyTargets.length, error: null }
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    console.error(`[applyProxyVotes] ${tableName}: ${message}`)
    return { proxied: 0, error: message }
  }
}
