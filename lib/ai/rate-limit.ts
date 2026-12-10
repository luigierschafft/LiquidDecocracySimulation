const DAILY_LIMIT = 40

// Best-effort per-user limit shared by Mungo's routes. It lives in the server instance's
// memory, so it resets on redeploys and is per instance; a real limit needs a table (stage 2).
const usage = new Map<string, { day: string; count: number }>()

export const MUNGO_DAILY_LIMIT = DAILY_LIMIT

export function overDailyLimit(userId: string) {
  const day = new Date().toISOString().slice(0, 10)
  const u = usage.get(userId)
  if (!u || u.day !== day) {
    usage.set(userId, { day, count: 1 })
    return false
  }
  u.count++
  return u.count > DAILY_LIMIT
}
