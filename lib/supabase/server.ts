import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { cache } from 'react'

export function createClient() {
  const cookieStore = cookies()
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll()
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            )
          } catch {
            // Server component — cookies are read-only
          }
        },
      },
    }
  )
}

/**
 * The logged-in user, fetched once per request. Layouts, pages and helpers
 * used to call supabase.auth.getUser() separately (each one a network round
 * trip to Supabase Auth); React's cache() shares one result per request.
 */
export const getUser = cache(async () => createClient().auth.getUser())
