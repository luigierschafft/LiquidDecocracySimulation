import type { Persona, Scenario } from '../types'
import type { PersonaView, RawAction } from '../view'

export interface BrainInput {
  persona: Persona
  personaNames: Record<string, string>
  /** The question behind the topic (scenario mode); null in lab mode */
  axis: Scenario['axis'] | null
  view: PersonaView
  /** Titles of other open topics (lab mode), so nobody opens a duplicate */
  otherTopics?: string[]
  /** Optional instruction what to concentrate on during this visit */
  focus?: string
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
