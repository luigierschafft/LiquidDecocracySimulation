import { createClient } from '@/lib/supabase/server'
import { createAdminClientIfConfigured } from '@/lib/supabase/admin'
import { NextResponse } from 'next/server'

export async function POST(request: Request) {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { platformId } = await request.json()
  if (!platformId) {
    return NextResponse.json({ error: 'platformId required' }, { status: 400 })
  }

  const { data: platform } = await supabase
    .from('platform')
    .select('id, is_invite_only')
    .eq('id', platformId)
    .maybeSingle()
  if (!platform) {
    return NextResponse.json({ error: 'Platform not found' }, { status: 404 })
  }

  // Row-level security only lets members insert themselves as 'pending'.
  // Open platforms approve immediately, so that insert runs server-side
  // (after the checks above). Invite-only platforms stay 'pending'.
  const admin = platform.is_invite_only ? null : createAdminClientIfConfigured()
  const status = platform.is_invite_only || !admin ? 'pending' : 'approved'

  const { error } = await (admin ?? supabase).from('platform_member').insert({
    platform_id: platformId,
    user_id: user.id,
    role: 'member',
    status,
  })

  if (error && error.code !== '23505') {
    // 23505 = unique violation (already requested)
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  return NextResponse.json({ ok: true, status })
}
