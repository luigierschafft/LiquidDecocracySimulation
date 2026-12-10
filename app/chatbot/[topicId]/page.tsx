import Image from 'next/image'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { loadTopicContext, TOPIC_GUIDE_RULES } from '@/lib/ai/topic-guide'
import { TopicGuideChat } from '@/components/chatbot/TopicGuideChat'

export const dynamic = 'force-dynamic'

export default async function ChatbotTopicPage({ params }: { params: { topicId: string } }) {
  const supabase = createClient()
  const ctx = await loadTopicContext(supabase, params.topicId)
  if (!ctx) notFound()

  return (
    <div className="min-h-screen bg-gradient-to-b from-sand/40 to-background px-4 py-12">
      <div className="max-w-2xl mx-auto space-y-4">
        <Link href="/chatbot" className="text-sm text-foreground/50 hover:text-accent">← All topics</Link>

        <div className="flex items-center gap-3">
          <Image src="/mongoose.png" alt="Mungo" width={52} height={60} className="shrink-0" />
          <div className="min-w-0">
            <h1 className="text-xl font-bold text-foreground leading-tight">{ctx.issue.title}</h1>
            <p className="text-xs text-foreground/50 mt-0.5">
              {ctx.issue.status} · {ctx.stats.statements} statements · {ctx.stats.arguments} arguments · {ctx.stats.proposals} proposals
            </p>
          </div>
        </div>

        <TopicGuideChat topicId={ctx.issue.id} topicTitle={ctx.issue.title} />

        <div className="flex flex-wrap gap-4 text-sm">
          <Link href={`/topics/${ctx.issue.id}`} className="text-accent underline underline-offset-4">Open the full discussion</Link>
          <Link href={`/playful/${ctx.issue.id}`} className="text-foreground/50 underline underline-offset-4">Open in Playful</Link>
        </div>

        <details className="text-xs text-foreground/60 bg-white/60 rounded-xl border border-foreground/10 p-3">
          <summary className="cursor-pointer font-semibold">How Mungo works (the rules it follows)</summary>
          <pre className="whitespace-pre-wrap font-sans mt-2 leading-relaxed">{TOPIC_GUIDE_RULES}</pre>
        </details>
      </div>
    </div>
  )
}
