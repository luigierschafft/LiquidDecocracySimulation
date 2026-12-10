import { createClient } from '@/lib/supabase/server'
import { notFound } from 'next/navigation'
import Image from 'next/image'
import Link from 'next/link'

export const dynamic = 'force-dynamic'

const CUTOFF = '2026-04-30'

export default async function PlayTopicPage({ params }: { params: { topicId: string } }) {
  const supabase = createClient()
  const { data: issue } = await supabase
    .from('issue')
    .select('id, title, status, created_at, description')
    .eq('id', params.topicId)
    .single()

  if (!issue) notFound()

  const isNew = issue.created_at >= CUTOFF

  const btnClass = 'bg-gradient-to-r from-amber-400 to-orange-400 rounded-[2rem] px-6 py-5 h-full flex flex-col items-center justify-center text-center text-base md:text-lg font-bold text-gray-900 shadow-md hover:shadow-lg active:scale-95 transition-transform'
  const btnGrayClass = 'bg-gradient-to-r from-gray-300 to-gray-400 rounded-[2rem] px-6 py-5 h-full flex flex-col items-center justify-center text-center text-base md:text-lg font-bold text-white/70 shadow-sm cursor-not-allowed'

  return (
    <div className="min-h-screen flex flex-col items-center px-2 sm:px-4 pt-6 md:pt-12 pb-12">

      {/* Mongoose — fixed bottom right on large screens (inline at the end on phones) */}
      <div className="pointer-events-none fixed bottom-4 right-24 z-0 hidden lg:block">
        <Image
          src="/mongoose-ball.png"
          alt="Mongoose"
          width={260}
          height={260}
          placeholder="empty"
          style={{ background: 'transparent' }}
          className="drop-shadow-lg opacity-90"
        />
      </div>

      <div className="w-full max-w-xs md:max-w-2xl relative mb-4 md:mb-8 text-center">
        <h1 className="text-xl md:text-3xl font-black text-gray-900 leading-tight">{issue.title}</h1>
        {(issue as any).description && (
          <p className="text-xs md:text-sm text-gray-400 mt-1 md:mt-2 leading-relaxed">{(issue as any).description}</p>
        )}
        {!isNew && (
          <span className="text-xs text-gray-400 font-medium">Demo topic</span>
        )}
      </div>

      <div className="w-full max-w-xs md:max-w-2xl grid grid-cols-1 md:grid-cols-2 gap-4 relative z-10">

        {/* 1. Summary */}
        {isNew ? (
          <Link href={`/playful/${issue.id}/summary`} className="block h-full">
            <div className={btnClass}>
              Get a summary about<br />the current discussion
            </div>
          </Link>
        ) : (
          <div className={btnGrayClass}>
            Get a summary about<br />the current discussion
          </div>
        )}

        {/* 2. Discussion */}
        <Link href={`/playful/${issue.id}/discussion`} className="block h-full">
          <div className={btnClass}>
            Discussion<br />
            <span className="text-sm font-medium">Add &amp; rate statements</span>
          </div>
        </Link>

        {/* 3. Proposals */}
        <Link href={`/playful/${issue.id}/proposals`} className="block h-full">
          <div className={btnClass}>
            Proposals
          </div>
        </Link>

        {/* 4. Plan */}
        <Link href={`/playful/${issue.id}/plan`} className="block h-full">
          <div className={btnClass}>
            Plans
          </div>
        </Link>

        {/* 5. Statements */}
        <Link href={`/playful/${issue.id}/statement`} className="block h-full">
          <div className={btnClass}>
            See the different statements<br />and pros and cons
          </div>
        </Link>

        {/* 6. Learn */}
        {isNew ? (
          <Link href={`/playful/${issue.id}/learn`} className="block h-full">
            <div className={btnClass}>
              Learn more about the topic<br />with a specialized AI
            </div>
          </Link>
        ) : (
          <div className={btnGrayClass}>
            Learn more about the topic<br />with a specialized AI
          </div>
        )}

      </div>

      {!isNew && (
        <p className="mt-4 text-xs text-gray-400 text-center max-w-[200px]">
          AI features are only available for new topics
        </p>
      )}

      <Link href="/playful/topics" className="block w-full max-w-xs md:max-w-sm mt-4 md:mt-8 relative z-10">
        <div className="bg-gradient-to-r from-amber-400 to-orange-400 rounded-[2rem] px-6 py-5 text-center text-base font-bold text-gray-900 shadow-md active:scale-95 transition-transform">
          ← Back to topics
        </div>
      </Link>

      {/* Mongoose — inline on phones and tablets so it never covers a button */}
      <div className="pointer-events-none mt-6 lg:hidden">
        <Image
          src="/mongoose-ball.png"
          alt=""
          width={160}
          height={160}
          placeholder="empty"
          style={{ background: 'transparent' }}
          className="drop-shadow-lg opacity-90"
        />
      </div>
    </div>
  )
}
