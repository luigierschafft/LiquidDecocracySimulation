import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { BudgetExhaustedError, GroqBrain, TokenBudget } from './brain/llm'
import { OfflineBrain } from './brain/offline'
import type { Brain } from './brain/types'
import { cleanupAccounts, runChecks } from './checks'
import { ConfigError, SIM_DIR, loadConfig } from './env'
import { listScenarios, loadPersonas, loadScenario, selectPersonas } from './load'
import { RunLog, type SimEvent } from './log'
import { buildReport } from './report'
import { runLab, writeLabReport } from './lab'
import { seedFromString } from './rng'
import { runSimulation } from './runner'
import { MemoryWorld } from './world/memory'
import { SupabaseWorld, adminClient, isBotEmail } from './world/supabase'

const HELP = `
Agora Persona-Simulation

  npm run sim:offline                 Ausprobieren ohne Datenbank und ohne KI
  npm run sim:check                   Bug- & Sicherheits-Check gegen deine Test-Datenbank
  npm run sim:run                     Personas spielen ein Szenario durch (ein Thema, feste Phasen)
  npm run sim:lab                     Bots leben auf der Plattform "Persona Lab" (mehrere Themen)
  npm run sim:lab -- --live 30        …und machen alle 30 Minuten weiter, bis Strg+C
  npm run sim:interview -- <id> "…"   Eine Persona zum letzten Lauf befragen
  npm run sim:cleanup                 Alle Bot-Konten und ihre Topics löschen

Optionen für sim:run / sim:offline (nach "--"):
  --scenario <name>     Szenario aus sim/scenarios (Standard: wasser)
  --rounds <n>          Anzahl Runden (Standard: aus dem Szenario)
  --personas a,b,c      nur diese Personas
  --seed <zahl>         gleicher Seed = gleicher Ablauf (bei KI nur ähnlich)
  --delay <ms>          Pause nach jeder Aktion, um im Browser zuzuschauen
  --topic <id>          bestehendes Topic weiterführen statt neues anlegen
  --no-llm              echte Datenbank, aber Regel-Gehirn statt KI (kostenlos)

Beispiel: npm run sim:run -- --rounds 6 --delay 2000
`

function parseArgs(argv: string[]) {
  const flags: Record<string, string | boolean> = {}
  const positional: string[] = []
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a.startsWith('--')) {
      const key = a.slice(2)
      const next = argv[i + 1]
      if (next !== undefined && !next.startsWith('--')) {
        flags[key] = next
        i++
      } else flags[key] = true
    } else positional.push(a)
  }
  return { flags, positional }
}

function runDirName(scenario: string) {
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')
  return path.join(SIM_DIR, 'runs', `${stamp}_${scenario}`)
}

function latestRunDir(): string | null {
  const runs = path.join(SIM_DIR, 'runs')
  if (!existsSync(runs)) return null
  const dirs = readdirSync(runs).filter((d) => existsSync(path.join(runs, d, 'events.jsonl'))).sort()
  return dirs.length ? path.join(runs, dirs[dirs.length - 1]) : null
}

async function cmdRun(flags: Record<string, string | boolean>, offline: boolean) {
  const noLlm = offline || flags['no-llm'] === true
  const cfg = offline ? null : loadConfig({ supabase: true, llm: !noLlm })
  const allPersonas = loadPersonas()
  const scenario = loadScenario(String(flags.scenario ?? 'wasser'), allPersonas)
  const filter = typeof flags.personas === 'string' ? flags.personas.split(',').map((s) => s.trim()) : undefined
  const personas = selectPersonas(allPersonas, scenario, filter)
  const rounds = flags.rounds ? Number(flags.rounds) : scenario.rounds
  const seed = flags.seed ? Number(flags.seed) : seedFromString(new Date().toISOString())
  if (!Number.isFinite(rounds) || rounds < 1) throw new Error('--rounds muss eine Zahl ≥ 1 sein')

  const brain: Brain = noLlm ? new OfflineBrain(seed) : new GroqBrain(cfg!.groqApiKey!, cfg!.model, 0.9, new TokenBudget(cfg!.dailyTokens))
  const world = offline
    ? new MemoryWorld()
    : new SupabaseWorld(cfg!, { topicId: typeof flags.topic === 'string' ? flags.topic : undefined })
  const dir = runDirName(scenario.id + (offline ? '_offline' : ''))
  const log = new RunLog(dir)

  const result = await runSimulation({
    world,
    brain,
    personas,
    scenario,
    rounds,
    seed,
    log,
    delayMs: flags.delay ? Number(flags.delay) : 0,
  })
  const report = buildReport({
    scenario,
    personas,
    events: log.events,
    states: result.states,
    snapshot: result.finalSnapshot,
    memberIds: result.memberIds,
  })
  writeFileSync(path.join(dir, 'bericht.md'), report)
  writeFileSync(
    path.join(dir, 'meta.json'),
    JSON.stringify({ scenario: scenario.id, personas: personas.map((p) => p.id), memberIds: result.memberIds, topicId: result.topicId, states: result.states }, null, 2)
  )

  const rel = path.relative(process.cwd(), dir)
  console.log(`\n✓ Fertig. Bericht: ${rel}/bericht.md`)
  if (!offline) {
    console.log(`  In der App ansehen: Plattform "${cfg!.platformSlug}" wählen → Topic "${cfg!.titlePrefix}${scenario.title}"`)
    console.log(`  (Topic-ID ${result.topicId}, Seite /topics/${result.topicId}/discussion)`)
  }
}

async function cmdLab(flags: Record<string, string | boolean>, offline: boolean) {
  const noLlm = offline || flags['no-llm'] === true
  const cfg = offline ? null : loadConfig({ supabase: true, llm: !noLlm })
  if (cfg && !process.env.SIM_PLATFORM_SLUG) cfg.platformSlug = 'lab'
  const all = loadPersonas()
  const filter = typeof flags.personas === 'string' ? flags.personas.split(',').map((s) => s.trim()) : undefined
  const personas = filter ? all.filter((p) => filter.includes(p.id)) : all
  const liveMinutes = flags.live === true ? 30 : flags.live ? Number(flags.live) : 0
  const rounds = flags.rounds ? Number(flags.rounds) : liveMinutes ? Number.POSITIVE_INFINITY : 5
  const seed = flags.seed ? Number(flags.seed) : seedFromString(new Date().toISOString())
  const brain: Brain = noLlm ? new OfflineBrain(seed) : new GroqBrain(cfg!.groqApiKey!, cfg!.model, 0.9, new TokenBudget(cfg!.dailyTokens))
  const world = offline ? new MemoryWorld() : new SupabaseWorld(cfg!)
  const dir = runDirName(offline ? 'lab_offline' : 'lab')
  const log = new RunLog(dir)
  await runLab({
    world,
    brain,
    personas,
    rounds,
    seed,
    log,
    delayMs: flags.delay ? Number(flags.delay) : 0,
    liveIntervalMs: liveMinutes ? liveMinutes * 60_000 : undefined,
    allPhases: flags['all-phases'] === true || typeof flags.focus === 'string',
    focus:
      flags.focus === 'human'
        ? 'behaving like a real, engaged member: read, vote where you have an opinion (proposals, improvements, agree/disagree/pass, rate arguments), and write: reply to others with arguments or comments, especially to real people (names without 🤖). Help with project plans when a proposal has support. Unless you are a lurker or delegator, write at least one thing in your own words on every visit (an argument, a reply, a statement or an improvement), not only votes. Open a new topic only if something from your own daily life is missing on the platform.'
        : flags.focus === 'vote'
        ? 'taking part: vote on proposals and on suggested improvements, say agree/disagree/pass to statements, rate how convincing arguments are, write pro or contra arguments, suggest improvements, and help with project plans (start one for a well-supported proposal, suggest content for its sections, comment). Write a new proposal only if no existing one reflects your view. Do not open new topics.'
        : typeof flags.focus === 'string'
          ? flags.focus
          : undefined,
    onRound: () => writeLabReport(dir, personas, log.events),
    // Single scheduled rounds (--rounds 1 every few hours) keep memory and the topic limit between runs
    memoryFile: offline ? undefined : path.join(SIM_DIR, 'runs', `memory_${cfg!.platformSlug}.json`),
    activityBoost: flags.boost !== undefined ? Number(flags.boost) : Number(process.env.SIM_ACTIVITY_BOOST ?? 0.3),
    topicsPerDay: flags['topics-per-day'] !== undefined ? Number(flags['topics-per-day']) : 1,
  })
  console.log(`\n✓ Fertig. Bericht: ${path.relative(process.cwd(), dir)}/bericht.md`)
  if (cfg) console.log(`  In der App: Plattform "${cfg.platformSlug}" wählen.`)
}

async function cmdInterview(positional: string[]) {
  const [personaId, ...rest] = positional
  const question = rest.join(' ').trim()
  if (!personaId || !question) throw new Error('Benutzung: npm run sim:interview -- <persona-id> "Deine Frage"')
  const cfg = loadConfig({ supabase: false, llm: true })
  const persona = loadPersonas().find((p) => p.id === personaId)
  if (!persona) throw new Error(`Persona "${personaId}" gibt es nicht`)
  const dir = latestRunDir()
  if (!dir) throw new Error('Noch kein Simulationslauf vorhanden (sim/runs ist leer)')
  const events = readFileSync(path.join(dir, 'events.jsonl'), 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as SimEvent)
  const story: string[] = []
  for (const e of events) {
    if (e.kind === 'news') story.push(`Round ${e.round} news: ${e.text}`)
    if ('persona' in e && e.persona === personaId) {
      if (e.kind === 'decision' && e.thought) story.push(`Round ${e.round} you thought: ${e.thought}`)
      if (e.kind === 'decision' && e.confusion) story.push(`Round ${e.round} you were confused: ${e.confusion}`)
      if (e.kind === 'action') story.push(`Round ${e.round}: ${e.summary}${e.outcome.ok ? '' : ` (failed: ${e.outcome.error})`}`)
      if (e.kind === 'absent') story.push(`Round ${e.round}: you did not open the platform`)
    }
  }
  const brain = new GroqBrain(cfg.groqApiKey!, cfg.model, 0.8)
  const answer = await brain.complete(
    [
      {
        role: 'system',
        content: `You are ${persona.name}, ${persona.age}, ${persona.role}. ${persona.background} Personality: ${persona.personality}. You talk like this: ${persona.writingStyle}. You took part in an online community discussion; here is what you did and thought (the action log is in German, you remember it as your own experience):\n${story.join('\n')}\n\nAn interviewer from the platform team asks you questions afterwards. Answer honestly in character, in the language of the question, in a few sentences. If you do not remember something, say so.`,
      },
      { role: 'user', content: question },
    ],
    false
  )
  console.log(`\n${persona.name}: ${answer.trim()}\n`)
}

async function cmdCleanup(flags: Record<string, string | boolean>) {
  const cfg = loadConfig({ supabase: true, llm: false })
  const admin = adminClient(cfg)
  const { data: members, error } = await admin.from('member').select('id, email, display_name')
  if (error) throw new Error(error.message)
  const bots = (members ?? []).filter((m) => isBotEmail(cfg, m.email as string))
  if (bots.length === 0) {
    console.log('Keine Bot-Konten gefunden.')
    return
  }
  if (flags.yes !== true) {
    console.log(`${bots.length} Bot-Konten (${bots.map((b) => b.display_name).join(', ')}) und alle ihre Topics werden gelöscht.`)
    console.log('Zum Bestätigen: npm run sim:cleanup -- --yes')
    return
  }
  await cleanupAccounts(admin, bots.map((b) => b.id as string))
  console.log(`✓ ${bots.length} Bot-Konten gelöscht.`)
}

async function main() {
  const [command, ...rest] = process.argv.slice(2)
  const { flags, positional } = parseArgs(rest)
  switch (command) {
    case 'run':
      return cmdRun(flags, false)
    case 'offline':
      return cmdRun(flags, true)
    case 'lab':
      return cmdLab(flags, flags.offline === true)
    case 'check': {
      const ok = await runChecks(loadConfig({ supabase: true, llm: false }))
      if (!ok) process.exitCode = 1
      return
    }
    case 'interview':
      return cmdInterview(positional)
    case 'cleanup':
      return cmdCleanup(flags)
    case 'scenarios':
      console.log(listScenarios().join('\n'))
      return
    default:
      console.log(HELP)
  }
}

main().catch((e) => {
  if (e instanceof BudgetExhaustedError) console.error(`\n⏸ ${e.message}\n`)
  else if (e instanceof ConfigError) console.error(`\n${e.message}\n`)
  else console.error(`\n✗ ${e instanceof Error ? e.message : String(e)}\n`)
  process.exitCode = 1
})
