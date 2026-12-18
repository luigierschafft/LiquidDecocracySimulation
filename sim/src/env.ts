import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

export const SIM_DIR = path.resolve(__dirname, '..')
export const REPO_DIR = path.resolve(SIM_DIR, '..')

/** Minimal .env parser (no dependency). Existing process.env values win. */
export function loadEnvFile(file: string): Record<string, string> {
  if (!existsSync(file)) return {}
  const values: Record<string, string> = {}
  for (const raw of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const eq = line.indexOf('=')
    if (eq <= 0) continue
    const key = line.slice(0, eq).trim()
    let value = line.slice(eq + 1).trim()
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1)
    }
    values[key] = value
  }
  return values
}

export interface SimConfig {
  supabaseUrl: string
  anonKey: string
  serviceRoleKey: string
  groqApiKey: string | null
  model: string
  platformSlug: string
  emailDomain: string
  titlePrefix: string
  allowSharedDb: boolean
  /** Max tokens per day for all bot runs together (0 = unlimited) */
  dailyTokens: number
  /** Bot password when accounts were created by SQL (no service key) */
  botPassword: string | null
}

export class ConfigError extends Error {}

let loaded = false
function ensureLoaded() {
  if (loaded) return
  loaded = true
  const simEnv = loadEnvFile(path.join(SIM_DIR, '.env.sim'))
  for (const [k, v] of Object.entries(simEnv)) {
    if (process.env[k] === undefined) process.env[k] = v
  }
  // Convenience: reuse the Groq key the app already uses
  if (!process.env.GROQ_API_KEY) {
    const appEnv = loadEnvFile(path.join(REPO_DIR, '.env.local'))
    if (appEnv.GROQ_API_KEY) process.env.GROQ_API_KEY = appEnv.GROQ_API_KEY
  }
}

export function loadConfig(need: { supabase: boolean; llm: boolean }): SimConfig {
  ensureLoaded()
  const env = process.env
  const missing: string[] = []
  if (need.supabase) {
    if (!env.SIM_SUPABASE_URL) missing.push('SIM_SUPABASE_URL')
    if (!env.SIM_SUPABASE_ANON_KEY) missing.push('SIM_SUPABASE_ANON_KEY')
    if (!env.SIM_SUPABASE_SERVICE_ROLE_KEY && !env.SIM_BOT_PASSWORD) missing.push('SIM_SUPABASE_SERVICE_ROLE_KEY (oder SIM_BOT_PASSWORD)')
  }
  if (need.llm && !env.GROQ_API_KEY) missing.push('GROQ_API_KEY')
  if (missing.length > 0) {
    throw new ConfigError(
      `Es fehlen Einstellungen: ${missing.join(', ')}\n` +
        `→ Lege die Datei sim/.env.sim an (Vorlage: sim/.env.sim.example oder sim/.env.sim.docker).\n` +
        `→ Ohne Datenbank und ohne KI ausprobieren: npm run sim:offline`
    )
  }
  return {
    supabaseUrl: (env.SIM_SUPABASE_URL ?? '').replace(/\/$/, ''),
    anonKey: env.SIM_SUPABASE_ANON_KEY ?? '',
    serviceRoleKey: env.SIM_SUPABASE_SERVICE_ROLE_KEY ?? '',
    groqApiKey: env.GROQ_API_KEY ?? null,
    model: env.SIM_MODEL || 'openai/gpt-oss-120b',
    platformSlug: env.SIM_PLATFORM_SLUG || 'test',
    emailDomain: env.SIM_EMAIL_DOMAIN || 'agora-sim.example.com',
    titlePrefix: env.SIM_TITLE_PREFIX ?? '[Sim] ',
    allowSharedDb: env.SIM_ALLOW_SHARED_DB === '1',
    dailyTokens: env.SIM_DAILY_TOKENS ? Number(env.SIM_DAILY_TOKENS) : 150000,
    botPassword: env.SIM_BOT_PASSWORD || null,
  }
}
