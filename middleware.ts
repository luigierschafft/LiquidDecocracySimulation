import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import { PUBLIC_ROUTES, ADMIN_ROUTES } from './lib/config/routes'

const PLATFORM_EXEMPT = ['/auth', '/platform-select', '/api', '/_next']

export async function middleware(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          supabaseResponse = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  const { data: { user } } = await supabase.auth.getUser()

  const path = request.nextUrl.pathname
  const isPublic = PUBLIC_ROUTES.some((r) => path.startsWith(r))
  const isAdmin = ADMIN_ROUTES.some((r) => path.startsWith(r))
  const isPlatformExempt = PLATFORM_EXEMPT.some((r) => path.startsWith(r))

  // 1. Auth guard: the login is the first screen. Without a session every
  //    page (including / and /topics) redirects to the login.
  if (!isPublic && !user) {
    const url = request.nextUrl.clone()
    url.pathname = '/auth/login'
    url.search = ''
    if (path !== '/') url.searchParams.set('next', path + request.nextUrl.search)
    return NextResponse.redirect(url)
  }

  // Already signed in: the login page leads on to the forum choice
  if (user && path.startsWith('/auth/login')) {
    return NextResponse.redirect(new URL('/platform-select', request.url))
  }

  // 2. Admin guard
  if (isAdmin && user) {
    const { data: member } = await supabase
      .from('member')
      .select('is_admin')
      .eq('id', user.id)
      .single()

    if (!member?.is_admin) {
      return NextResponse.redirect(new URL('/', request.url))
    }
  }

  // 3. Forum guard: signed-in users who have not chosen a forum (platform) go to the forum choice
  if (user && !isPlatformExempt) {
    const platformCookie = request.cookies.get('x-platform')?.value
    if (!platformCookie) {
      return NextResponse.redirect(
        new URL(`/platform-select?next=${encodeURIComponent(path)}`, request.url)
      )
    }
  }

  return supabaseResponse
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
}
