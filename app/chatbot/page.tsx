import Image from 'next/image'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { getCurrentPlatformId } from '@/lib/platform'

export const dynamic = 'force-dynamic'

export default async function ChatbotHomePage() {
  const platformId = await getCurrentPlatformId()
  if (!platformId) redirect('/platform-select?next=/chatbot')

  const supabase = createClient()
  const { data: issues } = await supabase
    .from('issue')
    .select('id, title, status')
    .eq('platform_id', platformId)
    .neq('status', 'draft')
    .order('created_at', { ascending: false })

  return (
    <div className="min-h-screen bg-gradient-to-b from-sand/40 to-background px-4 py-16">
      <div className="max-w-md mx-auto space-y-6">
        <div className="flex items-center gap-4">
          <Image src="/mongoose.png" alt="Mungo" width={72} height={84} className="shrink-0" />
          <div>
            <h1 className="text-2xl font-bold text-foreground">Talk it through with Mungo</h1>
            <p className="text-sm text-foreground/60 mt-1">
              Pick a topic. Mungo explains it and shows the arguments for and against from the real discussion.
              Mungo never tells you how to vote.
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-2">
          {(issues ?? []).map((i) => (
            <Link
              key={i.id}
              href={`/chatbot/${i.id}`}
              className="rounded-xl border border-foreground/10 bg-white px-4 py-3 hover:border-accent hover:shadow-sm transition-all"
            >
              <span className="font-semibold text-foreground">{i.title}</span>
              <span className="block text-xs text-foreground/50 mt-0.5">{i.status}</span>
            </Link>
          ))}
          {!issues?.length && <p className="text-sm text-foreground/60">No topics in this forum yet.</p>}
        </div>

        <Link href="/" className="inline-block text-sm text-foreground/50 hover:text-accent underline underline-offset-4">
          ← Back to start
        </Link>
      </div>
    </div>
  )
}
