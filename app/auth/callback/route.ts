import { createClient } from '@/lib/supabase/server'
import { NextResponse } from 'next/server'
import { safeNext } from '@/lib/config/routes'

const SUPERADMIN_EMAIL = 'lukasweick@gmail.com'

export async function GET(request: Request) {
  const url = new URL(request.url)
  const code = url.searchParams.get('code')
  const next = safeNext(url.searchParams.get('next'))

  if (code) {
    const supabase = createClient()
    const { error } = await supabase.auth.exchangeCodeForSession(code)

    if (!error) {
      const { data: { user } } = await supabase.auth.getUser()

      if (user) {
        // Ensure superadmin is approved admin on all platforms
        if (user.email === SUPERADMIN_EMAIL) {
          const { data: platforms } = await supabase.from('platform').select('id')
          for (const platform of platforms ?? []) {
            await supabase.from('platform_member').upsert(
              { platform_id: platform.id, user_id: user.id, role: 'admin', status: 'approved' },
              { onConflict: 'platform_id,user_id' }
            )
          }
        }

        // Always let the user choose the forum right after login
        return NextResponse.redirect(
          new URL(`/platform-select?next=${encodeURIComponent(next)}`, request.url)
        )
      }

      return NextResponse.redirect(new URL(next, request.url))
    }
  }

  return NextResponse.redirect(new URL('/auth/login?error=auth_failed', request.url))
}
