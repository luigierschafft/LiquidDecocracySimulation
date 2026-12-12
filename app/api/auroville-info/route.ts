import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { chatComplete, type ChatMessage } from '@/lib/ai/chat-provider'
import { AUROVILLE_INFO_RULES, formatKnowledge, searchAurovilleKnowledge } from '@/lib/ai/auroville-knowledge'
import { MUNGO_DAILY_LIMIT, overDailyLimit } from '@/lib/ai/rate-limit'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Please sign in first.' }, { status: 401 })

  let body: { messages?: ChatMessage[] }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }
  const messages = (body.messages ?? [])
    .filter((m) => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .slice(-8)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 1000) }))
  while (messages.length && messages[0].role !== 'user') messages.shift()
  if (!messages.length || messages[messages.length - 1].role !== 'user') {
    return NextResponse.json({ error: 'Missing question' }, { status: 400 })
  }
  if (overDailyLimit(user.id)) {
    return NextResponse.json({ error: `Daily limit of ${MUNGO_DAILY_LIMIT} questions reached. Please come back tomorrow.` }, { status: 429 })
  }

  // Search with the last two questions so follow-ups ("and when was that?") still find the right facts
  const userTurns = messages.filter((m) => m.role === 'user').slice(-2).map((m) => m.content).join(' ')
  const chunks = searchAurovilleKnowledge(userTurns, 5)
  const system = `${AUROVILLE_INFO_RULES}\n\n<auroville_knowledge>\n${chunks.length ? formatKnowledge(chunks) : '(nothing found for this question)'}\n</auroville_knowledge>`

  try {
    const answer = await chatComplete({ system, messages, maxTokens: 500 })
    return NextResponse.json({ answer: answer || 'Sorry, I could not answer that.', sources: chunks.map((c) => c.title) })
  } catch (err) {
    console.error('[auroville-info]', err)
    return NextResponse.json({ error: 'Mungo cannot answer right now. Please try again in a moment.' }, { status: 502 })
  }
}
