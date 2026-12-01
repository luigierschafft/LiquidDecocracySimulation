import type { Persona, Scenario } from '../types'
import type { PersonaView, RawAction } from '../view'

export interface BrainInput {
  persona: Persona
  personaNames: Record<string, string>
  scenario: Scenario
  view: PersonaView
  /** Short lines about what this persona did before */
  memory: string[]
  /** Position on the scenario axis, -1 … +1 */
  position: number
  /** Things the persona heard since the last visit */
  news: string[]
}

export interface Decision {
  thought: string
  actions: RawAction[]
  position: number | null
  confusion: string | null
  /** Set when the brain could not produce a usable answer */
  error?: string
}

export interface Brain {
  readonly name: string
  decide(input: BrainInput): Promise<Decision>
  usage(): { calls: number; promptTokens: number; completionTokens: number }
}
