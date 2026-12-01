'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/browser'
import { Plus } from 'lucide-react'
import { useMeditation } from '@/components/meditation/MeditationProvider'
import dynamic from 'next/dynamic'
const CelebrationAnimation = dynamic(() => import('@/components/ui/CelebrationAnimation').then((m) => m.CelebrationAnimation), { ssr: false })

interface Props {
  topicId: string
}

export function AddTopicProposalForm({ topicId }: Props) {
  const router = useRouter()
  const { requestWrite } = useMeditation()
  const [text, setText] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [showAnimation, setShowAnimation] = useState(false)

  async function doSubmit() {
    setLoading(true)
    setError(null)

    const supabase = createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
      setError('You must be logged in.')
      setLoading(false)
      return
    }

    const { error: insertError } = await supabase.from('ev_topic_proposals').insert({
      issue_id: topicId,
      text: text.trim(),
      author_id: user.id,
    })

    if (insertError) {
      setError(insertError.message)
      setLoading(false)
      return
    }

    setText('')
    setLoading(false)
    setShowAnimation(true)
    router.refresh()
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!text.trim()) return
    requestWrite(() => doSubmit())
  }

  return (
    <>
    {showAnimation && <CelebrationAnimation size="large" onComplete={() => setShowAnimation(false)} />}
    <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-4">
      <h2 className="text-sm font-semibold text-gray-700 mb-3">Submit a Proposal</h2>
      <form onSubmit={handleSubmit} className="space-y-3">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Describe your concrete proposal…"
          rows={4}
          className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm resize-none focus:outline-none focus:ring-2 focus:ring-terra-500"
        />
        {error && <p className="text-xs text-red-500">{error}</p>}
        <button
          type="submit"
          disabled={loading || !text.trim()}
          className="flex items-center gap-1.5 bg-terra-600 hover:bg-terra-700 disabled:opacity-50 text-white text-sm font-medium px-4 py-2 rounded-lg transition-colors"
        >
          <Plus className="w-4 h-4" />
          {loading ? 'Saving…' : 'Submit Proposal'}
        </button>
      </form>
    </div>
    </>
  )
}
