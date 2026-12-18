import Link from 'next/link'
import { ChevronDown } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'

function preview(text: string, max = 220) {
  const t = text.replace(/[#*_>`]/g, '').replace(/\s+/g, ' ').trim()
  return t.length > max ? t.slice(0, max).trimEnd() + '…' : t
}

export default async function PlanPage({ params }: { params: { topicId: string } }) {
  const supabase = createClient()

  const { data: proposals } = await supabase
    .from('ev_topic_proposals')
    .select('id, text, created_at')
    .eq('issue_id', params.topicId)
    .order('created_at', { ascending: true })

  const proposalIds = (proposals ?? []).map((p) => p.id)
  const { data: plans } = proposalIds.length > 0
    ? await supabase
        .from('ev_execution_plans')
        .select('id, proposal_id, goal, costs, duration, sections:ev_execution_sections(key, title, content, sort_order), tasks:ev_execution_tasks(id, status), team:ev_execution_team(id)')
        .in('proposal_id', proposalIds)
    : { data: [] as any[] }

  const planByProposal = new Map<string, any>((plans ?? []).map((p: any) => [p.proposal_id, p]))
  const list = proposals ?? []

  return (
    <div className="space-y-3">
      <div className="flex items-baseline justify-between">
        <h2 className="text-sm font-semibold text-gray-700">Project plans</h2>
        {list.length > 0 && (
          <span className="text-xs text-gray-500">
            {planByProposal.size} of {list.length} proposals have a plan
          </span>
        )}
      </div>

      {list.length === 0 && (
        <div className="text-center py-12 text-gray-500">
          <p className="text-sm">No proposals yet. Go to Proposals to add one first.</p>
        </div>
      )}

      {list.map((proposal, i) => {
        const plan = planByProposal.get(proposal.id)
        const sections = [...(plan?.sections ?? [])]
          .filter((s: any) => s.content && s.content.trim())
          .sort((a: any, b: any) => a.sort_order - b.sort_order)
        const tasks = plan?.tasks ?? []
        const done = tasks.filter((t: any) => t.status === 'done').length
        return (
          <details
            key={proposal.id}
            open={i === 0}
            className="group bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden"
          >
            <summary className="flex items-start gap-3 p-4 cursor-pointer list-none [&::-webkit-details-marker]:hidden hover:bg-gray-50">
              <span className="mt-0.5 text-xs font-bold text-terra-700 bg-terra-50 rounded-md px-2 py-0.5 shrink-0">
                Plan {i + 1}
              </span>
              <div className="flex-1 min-w-0">
                <p className="text-sm text-gray-900 font-medium leading-snug line-clamp-2 group-open:line-clamp-none">
                  {proposal.text}
                </p>
                <p className="text-xs text-gray-500 mt-1">
                  {plan
                    ? `${sections.length} sections written · ${tasks.length} tasks${tasks.length ? ` (${done} done)` : ''} · ${(plan.team ?? []).length} in team`
                    : 'No project plan yet'}
                </p>
              </div>
              <ChevronDown className="w-4 h-4 text-gray-400 shrink-0 mt-0.5 transition-transform group-open:rotate-180" />
            </summary>

            <div className="px-4 pb-4 pt-1 space-y-3 border-t border-gray-100">
              {plan ? (
                <>
                  {(plan.goal || plan.costs || plan.duration) && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2">
                      {plan.goal && (
                        <div className="text-xs"><span className="font-semibold text-gray-700">Goal: </span><span className="text-gray-600">{plan.goal}</span></div>
                      )}
                      {plan.costs && (
                        <div className="text-xs"><span className="font-semibold text-gray-700">Costs: </span><span className="text-gray-600">{plan.costs}</span></div>
                      )}
                      {plan.duration && (
                        <div className="text-xs"><span className="font-semibold text-gray-700">Duration: </span><span className="text-gray-600">{plan.duration}</span></div>
                      )}
                    </div>
                  )}
                  {sections.length > 0 ? (
                    <div className="space-y-2 pt-1">
                      {sections.slice(0, 4).map((s: any) => (
                        <div key={s.key}>
                          <p className="text-xs font-semibold text-gray-700">{s.title}</p>
                          <p className="text-xs text-gray-600 leading-relaxed">{preview(s.content)}</p>
                        </div>
                      ))}
                      {sections.length > 4 && (
                        <p className="text-xs text-gray-400">+ {sections.length - 4} more sections</p>
                      )}
                    </div>
                  ) : (
                    <p className="text-xs text-gray-500 pt-2">The plan has no written sections yet.</p>
                  )}
                </>
              ) : (
                <p className="text-xs text-gray-500 pt-2">Nobody has started a plan for this proposal yet.</p>
              )}
              <Link
                href={`/topics/${params.topicId}/plan/${proposal.id}`}
                className="btn-primary inline-flex items-center justify-center px-4 py-2 text-sm"
              >
                {plan ? 'Open full plan' : 'Start a plan'}
              </Link>
            </div>
          </details>
        )
      })}
    </div>
  )
}
