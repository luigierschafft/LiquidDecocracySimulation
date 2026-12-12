import Link from 'next/link'
import { notFound } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { loadStatementList, loadTopicContext, TOPIC_GUIDE_RULES } from '@/lib/ai/topic-guide'
import { TopicGuideChat } from '@/components/chatbot/TopicGuideChat'
import { MungoPanel } from '@/components/chatbot/MungoPanel'

export const dynamic = 'force-dynamic'

export default async function ChatbotTopicPage({
  params,
  searchParams,
}: {
  params: { topicId: string }
  searchParams?: { q?: string }
}) {
  const supabase = createClient()
  const [ctx, { data: { user } }] = await Promise.all([
    loadTopicContext(supabase, params.topicId),
    supabase.auth.getUser(),
  ])
  if (!ctx) notFound()
  const listStatements = await loadStatementList(supabase, params.topicId, user?.id ?? null)

  return (
    <div className="min-h-screen bg-gradient-to-b from-sand/40 to-background px-4 py-12">
      <div className="max-w-5xl mx-auto space-y-4">
        <Link href="/chatbot" className="text-sm text-foreground/50 hover:text-accent">← All topics</Link>

        <div>
          <h1 className="text-2xl font-bold text-foreground leading-tight">{ctx.issue.title}</h1>
          <p className="text-xs text-foreground/50 mt-1">
            {ctx.issue.status} · {ctx.stats.statements} statements · {ctx.stats.arguments} arguments · {ctx.stats.proposals} proposals
          </p>
        </div>

        <div className="flex flex-col-reverse lg:grid lg:grid-cols-[1fr_280px] gap-6 items-start">
          <div className="w-full space-y-4">
            <TopicGuideChat
              topicId={ctx.issue.id}
              topicTitle={ctx.issue.title}
              statements={ctx.statements}
              nodes={ctx.nodes}
              initialQuestion={searchParams?.q?.slice(0, 500)}
              listStatements={listStatements}
              userId={user?.id ?? null}
            />
            <details className="text-xs text-foreground/60 bg-white/60 rounded-xl border border-foreground/10 p-3">
              <summary className="cursor-pointer font-semibold">How Mungo works (the rules it follows)</summary>
              <pre className="whitespace-pre-wrap font-sans mt-2 leading-relaxed">{TOPIC_GUIDE_RULES}</pre>
            </details>
          </div>

          <div className="w-full">
            <MungoPanel>
              <div className="flex lg:flex-col gap-3 lg:gap-1.5 text-sm pt-1 flex-wrap">
                <Link href={`/topics/${ctx.issue.id}`} className="text-accent underline underline-offset-4">Open the full discussion</Link>
                <Link href={`/playful/${ctx.issue.id}`} className="text-foreground/50 underline underline-offset-4">Open in Playful</Link>
              </div>
            </MungoPanel>
          </div>
        </div>
      </div>
    </div>
  )
}
