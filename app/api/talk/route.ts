import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { getCurrentPlatformId } from '@/lib/platform'
import { chatComplete, type ChatMessage } from '@/lib/ai/chat-provider'
import { buildTalkPrompt, loadTopicList, parseTalkAnswer } from '@/lib/ai/talk'
import { MUNGO_DAILY_LIMIT, overDailyLimit } from '@/lib/ai/rate-limit'
import { formatKnowledge, searchAurovilleKnowledge } from '@/lib/ai/auroville-knowledge'

export const dynamic = 'force-dynamic'

const MAX_HISTORY = 12
const MAX_MESSAGE_CHARS = 1500

export async function POST(request: Request) {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Please sign in first.' }, { status: 401 })

  const platformId = await getCurrentPlatformId()
  if (!platformId) return NextResponse.json({ error: 'Please choose a forum first.' }, { status: 400 })

  let body: { messages?: ChatMessage[] }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }
  const messages = (body.messages ?? [])
    .filter((m) => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .slice(-MAX_HISTORY)
    .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_MESSAGE_CHARS) }))
  while (messages.length && messages[0].role !== 'user') messages.shift()
  if (!messages.length || messages[messages.length - 1].role !== 'user') {
    return NextResponse.json({ error: 'Missing question' }, { status: 400 })
  }

  if (overDailyLimit(user.id)) {
    return NextResponse.json({ error: `Daily limit of ${MUNGO_DAILY_LIMIT} questions reached. Please come back tomorrow.` }, { status: 429 })
  }

  const topics = await loadTopicList(supabase, platformId)
  try {
    const facts = searchAurovilleKnowledge(messages[messages.length - 1].content, 3)
    const system =
      buildTalkPrompt(topics) +
      (facts.length
        ? `\n\nIf the person asks a general question about Auroville, answer it briefly from these checked facts only and name the source; then offer a fitting topic.\n<auroville_knowledge>\n${formatKnowledge(facts)}\n</auroville_knowledge>`
        : '')
    const raw = await chatComplete({ system, messages, maxTokens: 600 })
    const parsed = parseTalkAnswer(raw, topics)
    return NextResponse.json({ answer: parsed.text || 'Sorry, I could not answer that.', topics: parsed.topics, draft: parsed.draft })
  } catch (err) {
    console.error('[talk]', err)
    return NextResponse.json({ error: 'Mungo cannot answer right now. Please try again in a moment.' }, { status: 502 })
  }
}
