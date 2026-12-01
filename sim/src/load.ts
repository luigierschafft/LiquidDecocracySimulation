import { readdirSync, readFileSync, existsSync } from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import { SIM_DIR } from './env'
import { PersonaSchema, ScenarioSchema, type Persona, type Scenario } from './types'

function parseFile<T>(file: string, schema: z.ZodType<T>): T {
  let json: unknown
  try {
    json = JSON.parse(readFileSync(file, 'utf8'))
  } catch (e) {
    throw new Error(`${path.relative(process.cwd(), file)}: kein gültiges JSON (${(e as Error).message})`)
  }
  const result = schema.safeParse(json)
  if (!result.success) {
    throw new Error(`${path.relative(process.cwd(), file)}:\n${z.prettifyError(result.error)}`)
  }
  return result.data
}

export function loadPersonas(dir = path.join(SIM_DIR, 'personas')): Persona[] {
  const files = readdirSync(dir).filter((f) => f.endsWith('.json')).sort()
  const personas = files.map((f) => parseFile(path.join(dir, f), PersonaSchema))
  const ids = new Set<string>()
  for (const p of personas) {
    if (ids.has(p.id)) throw new Error(`Persona-ID doppelt: ${p.id}`)
    ids.add(p.id)
  }
  for (const p of personas) {
    for (const t of [...p.trusts, ...p.distrusts]) {
      if (!ids.has(t)) throw new Error(`Persona ${p.id}: unbekannte Persona "${t}" in trusts/distrusts`)
    }
  }
  return personas
}

export function scenarioPath(name: string): string {
  if (name.endsWith('.json') && existsSync(name)) return name
  return path.join(SIM_DIR, 'scenarios', `${name}.json`)
}

export function listScenarios(): string[] {
  return readdirSync(path.join(SIM_DIR, 'scenarios'))
    .filter((f) => f.endsWith('.json'))
    .map((f) => f.replace(/\.json$/, ''))
}

export function loadScenario(name: string, personas: Persona[]): Scenario {
  const file = scenarioPath(name)
  if (!existsSync(file)) {
    throw new Error(`Szenario "${name}" nicht gefunden. Vorhanden: ${listScenarios().join(', ')}`)
  }
  const scenario = parseFile(file, ScenarioSchema)
  const ids = new Set(personas.map((p) => p.id))
  if (!ids.has(scenario.initiator)) {
    throw new Error(`Szenario ${scenario.id}: initiator "${scenario.initiator}" ist keine Persona`)
  }
  for (const id of [...Object.keys(scenario.initialPositions), ...(scenario.personas ?? [])]) {
    if (!ids.has(id)) throw new Error(`Szenario ${scenario.id}: unbekannte Persona "${id}"`)
  }
  return scenario
}

/** Personas taking part: scenario subset ∩ --personas filter (initiator always included) */
export function selectPersonas(all: Persona[], scenario: Scenario, filter?: string[]): Persona[] {
  let selected = scenario.personas ? all.filter((p) => scenario.personas!.includes(p.id)) : all
  if (filter && filter.length > 0) {
    const unknown = filter.filter((id) => !all.some((p) => p.id === id))
    if (unknown.length) throw new Error(`Unbekannte Persona(s): ${unknown.join(', ')}`)
    selected = selected.filter((p) => filter.includes(p.id) || p.id === scenario.initiator)
  }
  return selected
}
