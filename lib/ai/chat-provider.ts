/**
 * Swappable chat model for the Chatbot mode (Mungo).
 *
 * Pick the provider with CHATBOT_PROVIDER and (optionally) the model with CHATBOT_MODEL.
 * Each provider reads its own API key; set it in Vercel → Project → Settings → Environment Variables.
 *
 *   CHATBOT_PROVIDER   key variable          default model          free tier?
 *   gemini             GEMINI_API_KEY        gemini-3.8-flash       yes (Google AI Studio)
 *   groq               CHATBOT_GROQ_API_KEY  openai/gpt-oss-120b    yes (200k tokens/day per account)
 *                      (falls back to GROQ_API_KEY, which the persona bots already use)
 *   openrouter         OPENROUTER_API_KEY    openai/gpt-oss-120b:free  yes (50 req/day, 1000 after $10 top-up)
 *   mistral            MISTRAL_API_KEY       mistral-small-latest   no (pay as you go)
 *   xai (Grok)         XAI_API_KEY           grok-4.3               no (paid)
 *   anthropic (Claude) ANTHROPIC_API_KEY     claude-haiku-5-5       no (very cheap)
 *
 * CHATBOT_BASE_URL overrides the endpoint of an OpenAI-compatible provider (e.g. a self-hosted model).
 * All providers except Anthropic speak the OpenAI "chat completions" format, so one fetch call covers them.
 */

export type ChatMessage = { role: 'user' | 'assistant'; content: string }

type ProviderConfig = {
  label: string
  baseUrl: string
  keyEnv: string[]
  defaultModel: string
}

const OPENAI_COMPATIBLE: Record<string, ProviderConfig> = {
  gemini: {
    label: 'Google Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    keyEnv: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'],
    defaultModel: 'gemini-3.8-flash',
  },
  groq: {
    label: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    keyEnv: ['CHATBOT_GROQ_API_KEY', 'GROQ_API_KEY'],
    defaultModel: 'openai/gpt-oss-120b',
  },
  openrouter: {
    label: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    keyEnv: ['OPENROUTER_API_KEY'],
    defaultModel: 'openai/gpt-oss-120b:free',
  },
  mistral: {
    label: 'Mistral',
    baseUrl: 'https://api.mistral.ai/v1',
    keyEnv: ['MISTRAL_API_KEY'],
    defaultModel: 'mistral-small-latest',
  },
  xai: {
    label: 'xAI Grok',
    baseUrl: 'https://api.x.ai/v1',
    keyEnv: ['XAI_API_KEY'],
    defaultModel: 'grok-4.3',
  },
}

const ANTHROPIC_DEFAULT_MODEL = 'claude-haiku-5-5'

export function chatProviderInfo() {
  const provider = (process.env.CHATBOT_PROVIDER || 'groq').toLowerCase().replace('grok', 'xai').replace('claude', 'anthropic')
  if (provider === 'anthropic') {
    return { provider, label: 'Anthropic Claude', model: process.env.CHATBOT_MODEL || ANTHROPIC_DEFAULT_MODEL }
  }
  const cfg = OPENAI_COMPATIBLE[provider]
  if (!cfg) throw new Error(`Unknown CHATBOT_PROVIDER "${provider}"`)
  return { provider, label: cfg.label, model: process.env.CHATBOT_MODEL || cfg.defaultModel }
}

function readKey(names: string[]): string {
  for (const n of names) {
    const v = process.env[n]
    if (v) return v
  }
  throw new Error(`Missing API key: set ${names[0]} in the environment`)
}

export async function chatComplete(opts: {
  system: string
  messages: ChatMessage[]
  maxTokens?: number
}): Promise<string> {
  const { provider, model } = chatProviderInfo()
  const maxTokens = opts.maxTokens ?? 700

  if (provider === 'anthropic') {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': readKey(['ANTHROPIC_API_KEY']),
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({ model, max_tokens: maxTokens, system: opts.system, messages: opts.messages }),
    })
    if (!res.ok) throw new Error(`Anthropic ${res.status}: ${(await res.text()).slice(0, 300)}`)
    const data = await res.json()
    return (data.content ?? []).filter((b: any) => b.type === 'text').map((b: any) => b.text).join('').trim()
  }

  const cfg = OPENAI_COMPATIBLE[provider]
  const body: Record<string, unknown> = {
    model,
    max_tokens: maxTokens,
    messages: [{ role: 'system', content: opts.system }, ...opts.messages],
  }
  // gpt-oss models think before answering; keep that short and leave room for the answer.
  if (model.includes('gpt-oss')) {
    body.reasoning_effort = 'low'
    body.max_tokens = Math.max(maxTokens, 1500)
  }
  const baseUrl = process.env.CHATBOT_BASE_URL || cfg.baseUrl
  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${readKey(cfg.keyEnv)}`,
    },
    body: JSON.stringify(body),
  })
  if (!res.ok) throw new Error(`${cfg.label} ${res.status}: ${(await res.text()).slice(0, 300)}`)
  const data = await res.json()
  return String(data.choices?.[0]?.message?.content ?? '').trim()
}
