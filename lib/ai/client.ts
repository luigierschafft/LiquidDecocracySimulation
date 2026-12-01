import Groq from 'groq-sdk'

// Shared Groq client for all AI module API routes
// Fallback value so `next build` works without a key (e.g. local test setups).
// AI routes then fail at request time with an auth error instead of breaking the build.
export const groq = new Groq({ apiKey: process.env.GROQ_API_KEY || 'missing-groq-api-key' })

export const AI_MODEL = 'llama-3.3-70b-versatile'
