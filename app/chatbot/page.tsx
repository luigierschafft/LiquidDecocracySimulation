import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { getCurrentPlatformId } from '@/lib/platform'
import { MungoPanel } from '@/components/chatbot/MungoPanel'
import { TalkChat } from '@/components/chatbot/TalkChat'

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
      <div className="max-w-5xl mx-auto">
        <h1 className="text-3xl font-bold text-foreground mb-6">Talk</h1>
        <div className="flex flex-col-reverse lg:grid lg:grid-cols-[1fr_280px] gap-6 items-start">
          <div className="w-full space-y-4">
            <TalkChat />

            <details className="rounded-xl border border-foreground/10 bg-white/60 p-3">
              <summary className="cursor-pointer text-sm font-semibold text-foreground/60">Or pick a topic from the list ({issues?.length ?? 0})</summary>
              <div className="flex flex-col gap-2 mt-3">
                {(issues ?? []).map((i) => (
                  <Link
                    key={i.id}
                    href={`/chatbot/${i.id}`}
                    className="rounded-xl border border-foreground/10 bg-white px-4 py-2.5 hover:border-accent hover:bg-sand/30 transition-all"
                  >
                    <span className="font-semibold text-foreground text-sm">{i.title}</span>
                    <span className="block text-xs text-foreground/50">{i.status}</span>
                  </Link>
                ))}
                {!issues?.length && <p className="text-sm text-foreground/60">No topics in this forum yet.</p>}
              </div>
            </details>
          </div>
          <div className="w-full">
            <MungoPanel />
          </div>
        </div>
      </div>
    </div>
  )
}
