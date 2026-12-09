import { createClient } from '@/lib/supabase/server'
import { TopicSectionTabs } from '@/components/play/TopicSectionTabs'

// Same cutoff the topic overview uses to decide whether AI features are on.
const CUTOFF = '2026-04-30'

export default async function PlayTopicLayout({
  children,
  params,
}: {
  children: React.ReactNode
  params: { topicId: string }
}) {
  const supabase = createClient()
  const { data: issue } = await supabase
    .from('issue')
    .select('created_at')
    .eq('id', params.topicId)
    .maybeSingle()

  const aiEnabled = !!issue && issue.created_at >= CUTOFF

  return (
    <>
      <TopicSectionTabs topicId={params.topicId} aiEnabled={aiEnabled} />
      {children}
    </>
  )
}
