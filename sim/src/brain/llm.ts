import Groq from 'groq-sdk'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { SIM_DIR } from '../env'
import { z } from 'zod'
import { renderSystem, renderUser } from './prompt'
import type { Brain, BrainInput, Decision } from './types'

const DecisionSchema = z.object({
  thought: z.string().optional().default(''),
  actions: z.array(z.record(z.string(), z.unknown())).optional().default([]),
  position: z.number().min(-1).max(1).nullable().optional(),
  confusion: z.string().nullable().optional(),
})

/** Extract and validate the JSON object an LLM returned. */
export function parseDecision(text: string): { ok: true; decision: Decision } | { ok: false; error: string } {
  const cleaned = text.replace(/```(?:json)?/gi, '').trim()
  const start = cleaned.indexOf('{')
  const end = cleaned.lastIndexOf('}')
  if (start < 0 || end <= start) return { ok: false, error: 'no JSON object found' }
  let json: unknown
  try {
    json = JSON.parse(cleaned.slice(start, end + 1))
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }
  const result = DecisionSchema.safeParse(json)
  if (!result.success) return { ok: false, error: z.prettifyError(result.error) }
  const d = result.data
  return {
    ok: true,
    decision: {
      thought: d.thought,
      actions: d.actions,
      position: typeof d.position === 'number' ? d.position : null,
      confusion: d.confusion && d.confusion.trim() ? d.confusion.trim() : null,
    },
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * Daily token budget shared by all runs (file sim/runs/usage.json), so the
 * bots never eat the whole free Groq quota that the app needs too.
 */
export class TokenBudget {
  private file = path.join(SIM_DIR, 'runs', 'usage.json')
  constructor(readonly dailyTokens: number) {}

  private today() {
    return new Date().toISOString().slice(0, 10)
  }

  used(): number {
    try {
      const data = JSON.parse(readFileSync(this.file, 'utf8')) as Record<string, number>
      return data[this.today()] ?? 0
    } catch {
      return 0
    }
  }

  add(tokens: number) {
    mkdirSync(path.dirname(this.file), { recursive: true })
    let data: Record<string, number> = {}
    if (existsSync(this.file)) {
      try {
        data = JSON.parse(readFileSync(this.file, 'utf8'))
      } catch {
        data = {}
      }
    }
    data[this.today()] = (data[this.today()] ?? 0) + tokens
    writeFileSync(this.file, JSON.stringify(data, null, 2))
  }

  exhausted() {
    return this.dailyTokens > 0 && this.used() >= this.dailyTokens
  }
}

export class BudgetExhaustedError extends Error {}

/** gpt-oss thinking depth: low (cheap) · medium (better replies, ~2× tokens) · high */
const reasoning = (): 'low' | 'medium' | 'high' => (['low', 'medium', 'high'] as const).find((v) => v === process.env.SIM_REASONING) ?? 'low'

/** Persona brain backed by Groq (same provider the app already uses). */
export class GroqBrain implements Brain {
  readonly name: string
  private client: Groq
  private stats = { calls: 0, promptTokens: 0, completionTokens: 0 }

  constructor(apiKey: string, private model: string, private temperature = 0.9, private budget: TokenBudget | null = null) {
    this.client = new Groq({ apiKey, maxRetries: 0 })
    this.name = `groq:${model}`
  }

  usage() {
    return { ...this.stats }
  }

  async complete(messages: { role: 'system' | 'user' | 'assistant'; content: string }[], json = true): Promise<string> {
    if (this.budget?.exhausted()) {
      throw new BudgetExhaustedError(
        `Tageslimit erreicht (${this.budget.used().toLocaleString('de-DE')} von ${this.budget.dailyTokens.toLocaleString('de-DE')} Tokens). Morgen geht es weiter, oder SIM_DAILY_TOKENS erhöhen.`
      )
    }
    for (let attempt = 0; ; attempt++) {
      try {
        const res = await this.client.chat.completions.create({
          model: this.model,
          messages,
          temperature: this.temperature,
          max_tokens: 1500,
          // gpt-oss models think before answering; keep that short to save tokens
          ...(this.model.startsWith('openai/gpt-oss') ? { reasoning_effort: reasoning() } : {}),
          ...(json ? { response_format: { type: 'json_object' as const } } : {}),
        })
        this.stats.calls++
        this.stats.promptTokens += res.usage?.prompt_tokens ?? 0
        this.stats.completionTokens += res.usage?.completion_tokens ?? 0
        this.budget?.add(res.usage?.total_tokens ?? (res.usage?.prompt_tokens ?? 0) + (res.usage?.completion_tokens ?? 0))
        return res.choices[0]?.message?.content ?? ''
      } catch (e) {
        const err = e as { status?: number; headers?: Record<string, string>; message?: string }
        const retryable = err.status === 429 || (err.status ?? 0) >= 500
        if (!retryable || attempt >= 5) {
          if (err.status === 401) throw new Error('Groq lehnt den API-Key ab (401). Bitte GROQ_API_KEY prüfen.')
          if (err.status === 404 || err.status === 400) {
            throw new Error(`Groq-Fehler ${err.status}: ${err.message}. Stimmt SIM_MODEL ("${this.model}")?`)
          }
          throw e
        }
        const retryAfter = Number(err.headers?.['retry-after'])
        const wait = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 2000 * 2 ** attempt
        console.log(`   … Groq-Limit erreicht, warte ${Math.round(wait / 1000)}s`)
        await sleep(Math.min(wait, 60_000))
      }
    }
  }

  async decide(input: BrainInput): Promise<Decision> {
    const messages: { role: 'system' | 'user' | 'assistant'; content: string }[] = [
      { role: 'system', content: renderSystem(input) },
      { role: 'user', content: renderUser(input) },
    ]
    let lastError = ''
    for (let attempt = 0; attempt < 2; attempt++) {
      const text = await this.complete(messages)
      const parsed = parseDecision(text)
      if (parsed.ok) return parsed.decision
      lastError = parsed.error
      messages.push(
        { role: 'assistant', content: text },
        { role: 'user', content: `That was not valid JSON in the required format (${parsed.error}). Answer again with the JSON object only.` }
      )
    }
    return { thought: '', actions: [], position: null, confusion: null, error: `ungültige KI-Antwort: ${lastError}` }
  }
}
