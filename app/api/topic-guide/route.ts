import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { chatComplete, chatProviderInfo, type ChatMessage } from '@/lib/ai/chat-provider'
import { buildSystemPrompt, loadTopicContext } from '@/lib/ai/topic-guide'

export const dynamic = 'force-dynamic'

const MAX_HISTORY = 12
const MAX_MESSAGE_CHARS = 1500
const DAILY_LIMIT = 40

// Best-effort per-user limit. It lives in the server instance's memory, so it resets on
// redeploys and is per instance; a real limit needs a table (stage 2).
const usage = new Map<string, { day: string; count: number }>()
function overLimit(userId: string) {
  const day = new Date().toISOString().slice(0, 10)
  const u = usage.get(userId)
  if (!u || u.day !== day) {
    usage.set(userId, { day, count: 1 })
    return false
  }
  u.count++
  return u.count > DAILY_LIMIT
}

export async function POST(request: Request) {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Please sign in first.' }, { status: 401 })

  let body: { topicId?: string; messages?: ChatMessage[] }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  const topicId = body.topicId
  const messages = (body.messages ?? [])
    .filter((m) => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .slice(-MAX_HISTORY)
    .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_MESSAGE_CHARS) }))
  if (!topicId || !messages.length || messages[messages.length - 1].role !== 'user') {
    return NextResponse.json({ error: 'Missing topic or question' }, { status: 400 })
  }
  // Anthropic needs the conversation to start with the user
  while (messages.length && messages[0].role !== 'user') messages.shift()

  if (overLimit(user.id)) {
    return NextResponse.json({ error: `Daily limit of ${DAILY_LIMIT} questions reached. Please come back tomorrow.` }, { status: 429 })
  }

  // The server loads the discussion itself, so the browser cannot slip in fake context.
  const ctx = await loadTopicContext(supabase, topicId)
  if (!ctx) return NextResponse.json({ error: 'Topic not found' }, { status: 404 })

  try {
    const answer = await chatComplete({ system: buildSystemPrompt(ctx.text), messages })
    return NextResponse.json({ answer: answer || 'Sorry, I could not answer that.', model: chatProviderInfo().label })
  } catch (err) {
    console.error('[topic-guide]', err)
    return NextResponse.json({ error: 'Mungo cannot answer right now. Please try again in a moment.' }, { status: 502 })
  }
}
