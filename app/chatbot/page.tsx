import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { getCurrentPlatformId } from '@/lib/platform'
import { MungoPanel } from '@/components/chatbot/MungoPanel'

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
          <section className="w-full rounded-2xl border border-foreground/10 bg-white shadow-sm p-4 space-y-3">
            <p className="text-sm font-semibold text-foreground/70">Which topic do you want to talk about?</p>
            <div className="flex flex-col gap-2">
              {(issues ?? []).map((i) => (
                <Link
                  key={i.id}
                  href={`/chatbot/${i.id}`}
                  className="rounded-xl border border-foreground/10 px-4 py-3 hover:border-accent hover:bg-sand/30 transition-all"
                >
                  <span className="font-semibold text-foreground">{i.title}</span>
                  <span className="block text-xs text-foreground/50 mt-0.5">{i.status}</span>
                </Link>
              ))}
              {!issues?.length && <p className="text-sm text-foreground/60">No topics in this forum yet.</p>}
            </div>
          </section>
          <div className="w-full">
            <MungoPanel />
          </div>
        </div>
      </div>
    </div>
  )
}
