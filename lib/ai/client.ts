import Groq from 'groq-sdk'

// llama-3.3-70b-versatile and llama-3.1-8b-instant were retired by Groq.
export const AI_MODEL = 'openai/gpt-oss-120b'
export const AI_MODEL_FAST = 'openai/gpt-oss-20b'

// Fallback value so `next build` works without a key (e.g. local test setups).
// AI routes then fail at request time with an auth error instead of breaking the build.
const client = new Groq({ apiKey: process.env.GROQ_API_KEY || 'missing-groq-api-key' })

// gpt-oss models reason before answering, and that reasoning counts against
// max_tokens. Keep reasoning short and leave room for the actual answer, so
// routes written for the old models (max_tokens 100–400) keep working.
const create = client.chat.completions.create.bind(client.chat.completions)
client.chat.completions.create = ((body: Parameters<typeof create>[0], options?: Parameters<typeof create>[1]) => {
  if (typeof body.model === 'string' && body.model.startsWith('openai/gpt-oss')) {
    body = {
      ...body,
      reasoning_effort: body.reasoning_effort ?? 'low',
      max_tokens: Math.max(body.max_tokens ?? 0, 1024),
    }
  }
  return create(body, options)
}) as typeof create

// Shared Groq client for all AI module API routes
export const groq = client
