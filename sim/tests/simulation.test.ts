import { test } from 'node:test'
import assert from 'node:assert/strict'
import { OfflineBrain } from '../src/brain/offline'
import { parseDecision } from '../src/brain/llm'
import { renderSystem, renderUser } from '../src/brain/prompt'
import { loadPersonas, loadScenario, selectPersonas } from '../src/load'
import { RunLog } from '../src/log'
import { buildReport } from '../src/report'
import { Rng } from '../src/rng'
import { runSimulation } from '../src/runner'
import { buildView, resolveAction } from '../src/view'
import { MemoryWorld } from '../src/world/memory'

const personas = loadPersonas()
const scenario = loadScenario('wasser', personas)

test('all persona and scenario files are valid', () => {
  assert.ok(personas.length >= 10)
  assert.doesNotThrow(() => loadScenario('mobilitaet', personas))
})

test('full offline run works and produces a report', async () => {
  const log = new RunLog(null, true)
  const result = await runSimulation({
    world: new MemoryWorld(),
    brain: new OfflineBrain(1),
    personas,
    scenario,
    rounds: scenario.rounds,
    seed: 1,
    log,
  })
  const actions = log.events.filter((e) => e.kind === 'action')
  assert.ok(actions.length > 30, `expected many actions, got ${actions.length}`)
  assert.ok(actions.every((a) => a.kind === 'action' && a.outcome.ok), 'memory world should accept all actions')
  assert.equal(result.finalSnapshot.topic.status, 'voting')
  const report = buildReport({ scenario, personas, events: log.events, states: result.states, snapshot: result.finalSnapshot, memberIds: result.memberIds })
  assert.match(report, /# Simulationsbericht/)
  assert.match(report, /## 6\. Delegation/)
})

test('same seed → same offline run', async () => {
  const run = async () => {
    const log = new RunLog(null, true)
    await runSimulation({ world: new MemoryWorld(), brain: new OfflineBrain(5), personas, scenario, rounds: 4, seed: 5, log })
    return log.events.filter((e) => e.kind === 'action').map((e) => (e.kind === 'action' ? e.summary : ''))
  }
  assert.deepEqual(await run(), await run())
})

test('delegated proposal votes are counted in the memory world', async () => {
  const world = new MemoryWorld()
  const two = selectPersonas(personas, scenario, ['sam', 'joost'])
  const prepared = await world.prepare(two, scenario)
  await world.setStatus('discussion')
  const p = await world.act('karthik', { type: 'proposal', text: 'Pilot meters in two settlements' })
  await world.act('sam', { type: 'delegate', toMemberId: prepared.memberIds.joost })
  const vote = await world.act('joost', { type: 'vote_proposal', proposalId: p.createdId!, vote: 'approve' })
  assert.equal(vote.proxied, 1)
  const snap = await world.snapshot()
  assert.deepEqual(
    snap.proposals[0].votes.map((v) => [v.userId === prepared.memberIds.sam, v.isProxy]).sort(),
    [[false, false], [true, true]]
  )
})

test('persona view hides flagged posts of others and limits attention', async () => {
  const world = new MemoryWorld()
  const prepared = await world.prepare(personas, scenario)
  for (let i = 0; i < 12; i++) await world.act('lena', { type: 'statement', text: `Statement ${i}` })
  const snap = await world.snapshot()
  snap.statements[0].moderationStatus = 'pending'
  const nandini = personas.find((p) => p.id === 'nandini')!
  const view = buildView(snap, nandini, prepared.memberIds.nandini, 1, new Rng(1))
  assert.ok(view.statements.length <= nandini.attention)
  assert.equal(view.totalStatements, 11)
  assert.ok(!view.statements.some((s) => s.id === snap.statements[0].id))
})

test('invalid actions from the AI are rejected with a clear reason', async () => {
  const world = new MemoryWorld()
  const prepared = await world.prepare(personas, scenario)
  await world.act('lena', { type: 'statement', text: 'Meters now!' })
  const snap = await world.snapshot()
  const me = prepared.memberIds.marco
  const view = buildView(snap, personas.find((p) => p.id === 'marco')!, me, 1, new Rng(1))
  assert.ok('problem' in resolveAction({ type: 'vote_proposal', target: 'P1', vote: 'approve' }, view, me))
  assert.ok('problem' in resolveAction({ type: 'argument', target: 'S99', stance: 'pro', text: 'x' }, view, me))
  assert.ok('problem' in resolveAction({ type: 'rate', target: 'S1', value: 42 }, view, me))
  const ok = resolveAction({ type: 'argument', target: 's1', stance: 'contra', text: 'Mamma mia ' + 'x'.repeat(400) }, view, me)
  assert.ok('action' in ok && ok.action.type === 'argument' && ok.action.text.length <= 300)
})

test('LLM answers are parsed robustly', () => {
  const good = parseDecision('```json\n{"thought":"hm","actions":[{"type":"rate","target":"S1","value":7}],"position":0.4,"confusion":""}\n```')
  assert.ok(good.ok && good.decision.actions.length === 1 && good.decision.position === 0.4 && good.decision.confusion === null)
  assert.ok(!parseDecision('I think I will vote yes').ok)
  assert.ok(!parseDecision('{"actions":"none"}').ok)
})

test('prompts contain persona card and screen', async () => {
  const world = new MemoryWorld()
  const prepared = await world.prepare(personas, scenario)
  const persona = personas.find((p) => p.id === 'marco')!
  const view = buildView(await world.snapshot(), persona, prepared.memberIds.marco, 1, new Rng(1))
  const input = { persona, personaNames: { gopal: 'Business owner', lena: 'Newcomer', joost: 'Process enthusiast' }, axis: scenario.axis, view, memory: [], position: -0.9, news: [] }
  assert.match(renderSystem(input), /Marco, 50/)
  assert.match(renderSystem(input), /provoking/)
  assert.match(renderUser(input), /strongly against/)
  assert.match(renderUser(input), /no statements yet/)
})

test('lab mode: bots open at most one topic per round and visit human topics', async () => {
  const { runLab } = await import('../src/lab')
  const world = new MemoryWorld()
  const log = new RunLog(null, true)
  await runLab({ world, brain: new OfflineBrain(3), personas, rounds: 6, seed: 3, log })
  const opened = log.events.filter((e) => e.kind === 'action' && e.action.type === 'topic' && e.outcome.ok)
  assert.ok(opened.length >= 1, 'at least one topic should be opened')
  const perRound = new Map<number, number>()
  for (const e of opened) if (e.kind === 'action') perRound.set(e.round, (perRound.get(e.round) ?? 0) + 1)
  assert.ok(Array.from(perRound.values()).every((n) => n === 1), 'max one new topic per round')
  const snap = await world.snapshot()
  assert.ok(snap.members.every((m) => m.name.endsWith('🤖') && !personas.some((p) => m.name.includes(p.name))), 'bots show their role, not their name')
})

test('new actions: rate arguments, vote on improvements, plans', async () => {
  const world = new MemoryWorld()
  const prepared = await world.prepare(personas, scenario)
  await world.setStatus('voting')
  const st = await world.act('lena', { type: 'statement', text: 'Fix leaks first' })
  const arg = await world.act('karthik', { type: 'argument', statementId: st.createdId!, parentId: null, stance: 'pro', text: 'Leaks waste a lot' })
  const p = await world.act('joost', { type: 'proposal', text: 'Pilot meters in two communities' })
  await world.act('gopal', { type: 'improvement', proposalId: p.createdId!, text: 'Add a cost cap' })
  const snap = await world.snapshot()
  const me = prepared.memberIds.claire
  const view = buildView(snap, personas.find((x) => x.id === 'claire')!, me, 1, new Rng(1))
  for (const raw of [
    { type: 'rate_argument', target: 'A1', value: 8 },
    { type: 'vote_improvement', target: 'I1', vote: 'approve' },
    { type: 'start_plan', target: 'P1' },
  ]) {
    const r = resolveAction(raw, view, me)
    assert.ok('action' in r, JSON.stringify(r))
    assert.ok((await world.act('claire', r.action)).ok)
  }
  const after = await world.snapshot()
  assert.equal(after.nodes.find((n) => n.id === arg.createdId)!.ratings[0].rating, 8)
  assert.equal(after.proposals[0].improvements[0].votes[0].vote, 'approve')
  assert.ok(after.proposals[0].plan)
  const view2 = buildView(after, personas.find((x) => x.id === 'joost')!, prepared.memberIds.joost, 2, new Rng(1))
  const c = resolveAction({ type: 'section_suggestion', target: 'D1', text: 'Start with the two communities that volunteer' }, view2, prepared.memberIds.joost)
  assert.ok('action' in c && (await world.act('joost', c.action)).ok)
  assert.ok('problem' in resolveAction({ type: 'start_plan', target: 'P1' }, view2, prepared.memberIds.joost))
})

test('lab mode: memory survives between runs, more bots show up with a boost, repeats are skipped', async () => {
  const { runLab } = await import('../src/lab')
  const { mkdtempSync, readFileSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const path = await import('node:path')
  const memoryFile = path.join(mkdtempSync(path.join(tmpdir(), 'simmem-')), 'memory.json')
  const world = new MemoryWorld()
  const log1 = new RunLog(null, true)
  await runLab({ world, brain: new OfflineBrain(5), personas, rounds: 1, seed: 5, log: log1, memoryFile, activityBoost: 1 })
  const present = log1.events.filter((e) => e.kind === 'absent').length
  assert.equal(present, 0, 'with boost 1 every bot visits')
  const saved = JSON.parse(readFileSync(memoryFile, 'utf8')) as Record<string, string[]>
  assert.ok(Object.values(saved).some((m) => m.length > 0), 'memory is written to the file')
  const log2 = new RunLog(null, true)
  await runLab({ world, brain: new OfflineBrain(5), personas, rounds: 1, seed: 5, log: log2, memoryFile, activityBoost: 1 })
  const repeats = log2.events.filter((e) => e.kind === 'invalid_action' && e.problem.startsWith('Wiederholung'))
  const saved2 = JSON.parse(readFileSync(memoryFile, 'utf8')) as Record<string, string[]>
  assert.ok(Object.keys(saved2).every((k) => saved2[k].length >= saved[k].length), 'memory grows across runs')
  assert.ok(repeats.length > 0, 'offline bots reuse their talking points; those repeats must be skipped')
})
