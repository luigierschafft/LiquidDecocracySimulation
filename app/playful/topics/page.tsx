import { createClient } from '@/lib/supabase/server'
import Image from 'next/image'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getCurrentPlatformId } from '@/lib/platform'

export const dynamic = 'force-dynamic'

const CUTOFF = '2026-04-30'

function isNew(createdAt: string) {
  return createdAt >= CUTOFF
}

function TopicButton({ issue }: { issue: { id: string; title: string; created_at: string } }) {
  const fresh = isNew(issue.created_at)
  return (
    <Link href={`/playful/${issue.id}`} className="block h-full">
      <div className={`h-full flex items-center justify-center rounded-[1.5rem] px-5 py-4 md:py-6 text-center font-bold shadow-md hover:shadow-lg active:scale-95 transition-transform text-sm md:text-base ${
        fresh
          ? 'bg-gradient-to-r from-violet-400 via-blue-400 to-teal-400 text-white'
          : 'bg-gradient-to-r from-gray-300 via-gray-400 to-gray-400 text-white/80'
      }`}>
        {issue.title}
      </div>
    </Link>
  )
}

export default async function PlayTopicsPage() {
  const supabase = createClient()
  const platformId = await getCurrentPlatformId()
  if (!platformId) redirect('/platform-select?next=/playful/topics')
  let issueQuery = supabase
    .from('issue')
    .select('id, title, status, created_at')
    .neq('status', 'draft')
    .order('created_at', { ascending: false })
  if (platformId) issueQuery = issueQuery.eq('platform_id', platformId)
  const { data: issues } = await issueQuery

  const list = issues ?? []

  return (
    <div className="min-h-screen flex flex-col items-center px-2 sm:px-4 pt-6 md:pt-12 pb-12">

      {/* Header */}
      <div className="w-full max-w-xs md:max-w-2xl lg:max-w-3xl relative mb-6">
        <h1 className="text-2xl md:text-4xl font-black text-gray-900 text-center">Topics</h1>

        {/* Handstand mongoose – top left */}
        <div className="absolute -left-3 top-8 md:left-4 md:-top-4 w-[60px] md:w-[90px] pointer-events-none">
          <Image
            src="/mongoose-handstand.png"
            alt="Mongoose"
            width={90}
            height={110}
            placeholder="empty"
            style={{ background: 'transparent' }}
            className="w-full h-auto"
          />
        </div>
      </div>

      {/* Description */}
      <p className="text-sm md:text-base text-gray-600 text-center max-w-[200px] md:max-w-md mb-6 pl-6 md:pl-0 md:mb-10 leading-relaxed">
        Here are all the different topics you can discuss. Sense and feel into them and learn from them. Just select one
      </p>

      {/* Topic list */}
      <div className="w-full max-w-xs md:max-w-2xl lg:max-w-3xl grid grid-cols-1 md:grid-cols-2 gap-3 md:gap-4">
        {list.slice(0, 4).map((issue) => (
          <TopicButton key={issue.id} issue={issue} />
        ))}

        {/* Create new topic — always at position 5 */}
        <Link href="/proposals/new" className="block h-full">
          <div className="bg-gradient-to-r from-pink-400 via-rose-400 to-orange-400 h-full flex items-center justify-center rounded-[1.5rem] px-5 py-4 md:py-6 text-center font-bold text-white shadow-md hover:shadow-lg active:scale-95 transition-transform text-sm md:text-base">
            + Create a new topic
          </div>
        </Link>

        {list.slice(4).map((issue) => (
          <TopicButton key={issue.id} issue={issue} />
        ))}

        {list.length === 0 && (
          <p className="text-center text-gray-400 text-sm mt-2 md:col-span-2">No topics yet.</p>
        )}
      </div>

      {/* Back */}
      <Link href="/playful" className="mt-8 text-xs text-gray-400 underline">
        ← Back
      </Link>
    </div>
  )
}
