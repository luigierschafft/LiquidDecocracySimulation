import { createClient, getUser } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import { getAppSetting } from '@/lib/data/settings'
import { NewProposalForm } from './NewProposalForm'
import { getCurrentPlatformId } from '@/lib/platform'

export const dynamic = 'force-dynamic'

export default async function NewProposalPage({ searchParams }: { searchParams?: { title?: string; description?: string } }) {
  const supabase = createClient()
  const { data: { user } } = await getUser()
  if (!user) redirect('/auth/login')

  const topicCreation = await getAppSetting('topic_creation') ?? 'all_members'

  if (topicCreation === 'admin_only') {
    const { data: member } = await supabase
      .from('member')
      .select('is_admin')
      .eq('id', user.id)
      .single()

    if (!member?.is_admin) redirect('/')
  }

  const platformId = await getCurrentPlatformId()
  // Prefill from the Talk chatbot (Mungo drafts title and description)
  return (
    <NewProposalForm
      platformId={platformId}
      initialTitle={searchParams?.title?.slice(0, 200)}
      initialDescription={searchParams?.description?.slice(0, 3000)}
    />
  )
}
