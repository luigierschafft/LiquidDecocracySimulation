import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { chatComplete, chatProviderInfo, type ChatMessage } from '@/lib/ai/chat-provider'
import { ARGUMENT_CARDS_HINT, SUMMARY_HINT, buildSystemPrompt, loadTopicContext, wantsArguments } from '@/lib/ai/topic-guide'
import { MUNGO_DAILY_LIMIT, overDailyLimit } from '@/lib/ai/rate-limit'
import { formatKnowledge, searchAurovilleKnowledge } from '@/lib/ai/auroville-knowledge'

export const dynamic = 'force-dynamic'

const KNOWLEDGE_NOTE =
  'Checked background facts about Auroville from the Auroville knowledge base follow. Use them only if the person asks about Auroville in general, mark them as "From the Auroville knowledge base" (not from this discussion) and mention the source briefly.'

const MAX_HISTORY = 12
const MAX_MESSAGE_CHARS = 1500

export async function POST(request: Request) {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Please sign in first.' }, { status: 401 })

  let body: { topicId?: string; messages?: ChatMessage[]; mode?: string }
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

  if (overDailyLimit(user.id)) {
    return NextResponse.json({ error: `Daily limit of ${MUNGO_DAILY_LIMIT} questions reached. Please come back tomorrow.` }, { status: 429 })
  }

  // The server loads the discussion itself, so the browser cannot slip in fake context.
  const ctx = await loadTopicContext(supabase, topicId)
  if (!ctx) return NextResponse.json({ error: 'Topic not found' }, { status: 404 })

  // Asking about pro/contra opens the argument cards (same as Playful → Statement) inside the chat
  // A written summary (button under the cards) is asked for explicitly with mode 'summary'
  const summary = body.mode === 'summary'
  const showCards = !summary && ctx.statements.length > 0 && wantsArguments(messages[messages.length - 1].content)
  const facts = summary || showCards ? [] : searchAurovilleKnowledge(messages[messages.length - 1].content, 3)
  const system =
    buildSystemPrompt(ctx.text) +
    (facts.length ? `\n\n${KNOWLEDGE_NOTE}\n<auroville_knowledge>\n${formatKnowledge(facts)}\n</auroville_knowledge>` : '') +
    (summary ? `\n\n${SUMMARY_HINT}` : showCards ? `\n\n${ARGUMENT_CARDS_HINT}` : '')

  try {
    const answer = await chatComplete({ system, messages, maxTokens: summary ? 900 : 700 })
    return NextResponse.json({
      answer: answer || 'Sorry, I could not answer that.',
      widget: showCards ? 'statements' : null,
      model: chatProviderInfo().label,
    })
  } catch (err) {
    console.error('[topic-guide]', err)
    return NextResponse.json({ error: 'Mungo cannot answer right now. Please try again in a moment.' }, { status: 502 })
  }
}
