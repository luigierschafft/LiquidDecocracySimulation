import { test } from 'node:test'
import assert from 'node:assert/strict'
import { effectiveDelegationTarget, findProxyDelegators, type DelegationEdge } from '../../lib/delegation/resolveProxy'

const ctx = { issueId: 'issue-1', areaId: 'area-1', unitId: 'unit-1' }
const d = (from: string, to: string, scope: Partial<DelegationEdge> = {}): DelegationEdge => ({
  from_member_id: from,
  to_member_id: to,
  issue_id: null,
  area_id: null,
  unit_id: null,
  ...scope,
})

test('simple delegation: B → A, A votes → B gets a proxy vote', () => {
  assert.deepEqual(findProxyDelegators([d('B', 'A', { issue_id: 'issue-1' })], 'A', ctx), ['B'])
})

test('chains are followed: C → B → A', () => {
  const edges = [d('B', 'A'), d('C', 'B')]
  assert.deepEqual(findProxyDelegators(edges, 'A', ctx).sort(), ['B', 'C'])
})

test('chain stops at a direct voter: if B voted, C follows B, not A', () => {
  const edges = [d('B', 'A'), d('C', 'B')]
  assert.deepEqual(findProxyDelegators(edges, 'A', ctx, new Set(['A', 'B'])), [])
  assert.deepEqual(findProxyDelegators(edges, 'B', ctx, new Set(['A', 'B'])), ['C'])
})

test('most specific delegation wins: issue beats global', () => {
  const edges = [d('C', 'A'), d('C', 'X', { issue_id: 'issue-1' })]
  assert.equal(effectiveDelegationTarget(edges, 'C', ctx), 'X')
  assert.deepEqual(findProxyDelegators(edges, 'A', ctx), [])
  assert.deepEqual(findProxyDelegators(edges, 'X', ctx), ['C'])
})

test('precedence: issue > area > unit > global', () => {
  const edges = [d('C', 'G'), d('C', 'U', { unit_id: 'unit-1' }), d('C', 'R', { area_id: 'area-1' })]
  assert.equal(effectiveDelegationTarget(edges, 'C', ctx), 'R')
  assert.equal(effectiveDelegationTarget(edges.slice(0, 2), 'C', ctx), 'U')
  assert.equal(effectiveDelegationTarget(edges.slice(0, 1), 'C', ctx), 'G')
})

test('unit delegation is NOT treated as global (old bug)', () => {
  const edges = [d('C', 'A', { unit_id: 'other-unit' })]
  assert.equal(effectiveDelegationTarget(edges, 'C', ctx), null)
  assert.deepEqual(findProxyDelegators(edges, 'A', ctx), [])
})

test('delegations for other topics do not apply', () => {
  assert.deepEqual(findProxyDelegators([d('B', 'A', { issue_id: 'issue-2' })], 'A', ctx), [])
})

test('cycles do not loop forever', () => {
  const edges = [d('A', 'B'), d('B', 'A'), d('C', 'A')]
  assert.deepEqual(findProxyDelegators(edges, 'A', ctx).sort(), ['B', 'C'])
})
