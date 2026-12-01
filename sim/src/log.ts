import { appendFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import type { ActionOutcome, ResolvedAction } from './types'

export type SimEvent =
  | { kind: 'run_start'; at: string; scenario: string; world: string; brain: string; personas: string[]; rounds: number; seed: number; topicId: string }
  | { kind: 'phase'; round: number; status: string; label: string }
  | { kind: 'news'; round: number; text: string }
  | { kind: 'absent'; round: number; persona: string }
  | {
      kind: 'decision'
      round: number
      persona: string
      thought: string
      position: number | null
      confusion: string | null
      error?: string
      rawActions: number
      topic?: string
    }
  | { kind: 'invalid_action'; round: number; persona: string; problem: string; raw: unknown }
  | { kind: 'action'; round: number; persona: string; action: ResolvedAction; summary: string; outcome: ActionOutcome; note?: string; topic?: string }
  | { kind: 'round_end'; round: number; active: number; actions: number }
  | { kind: 'run_end'; at: string; usage: { calls: number; promptTokens: number; completionTokens: number } }

export class RunLog {
  readonly events: SimEvent[] = []
  readonly file: string | null

  constructor(readonly dir: string | null, private quiet = false) {
    if (dir) {
      mkdirSync(dir, { recursive: true })
      this.file = path.join(dir, 'events.jsonl')
    } else {
      this.file = null
    }
  }

  emit(event: SimEvent, console_line?: string) {
    this.events.push(event)
    if (this.file) appendFileSync(this.file, JSON.stringify(event) + '\n')
    if (console_line && !this.quiet) console.log(console_line)
  }
}
