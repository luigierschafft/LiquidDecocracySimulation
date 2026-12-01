import type { SupabaseClient } from '@supabase/supabase-js'
import { applyProxyVotes } from '../../lib/delegation/resolveProxy'
import type { SimConfig } from './env'
import { adminClient, assertTestDatabase, ensureBotAccount } from './world/supabase'

/**
 * Automatic bug & security check against a (test) Supabase. Creates three
 * temporary accounts, tries what normal users can do and what they must not
 * be able to do, then cleans up. Run: npm run sim:check
 */

interface Check {
  name: string
  /** true = should work, false = must be blocked */
  shouldWork: boolean
  /** Known open problem (not fixed yet): reported, but does not fail the run */
  knownOpen?: string
  run: () => Promise<{ worked: boolean; info?: string }>
}

type Res = { error: { code?: string; message: string } | null; data?: unknown }
const worked = (r: Res, needRows = false) => ({
  worked: !r.error && (!needRows || (Array.isArray(r.data) ? r.data.length > 0 : !!r.data)),
  info: r.error ? `${r.error.code ?? ''} ${r.error.message}`.trim() : undefined,
})

export async function runChecks(cfg: SimConfig): Promise<boolean> {
  const admin = adminClient(cfg)
  await assertTestDatabase(cfg, admin)
  const { data: platform } = await admin.from('platform').select('id').eq('slug', cfg.platformSlug).single()
  if (!platform) throw new Error(`Plattform "${cfg.platformSlug}" fehlt`)

  console.log('Lege Testkonten an …')
  const alice = await ensureBotAccount(cfg, admin, platform.id, { id: 'check-alice', name: 'Check Alice', label: 'Check Alice', role: 'temporary check account' })
  const bob = await ensureBotAccount(cfg, admin, platform.id, { id: 'check-bob', name: 'Check Bob', label: 'Check Bob', role: 'temporary check account' })
  const carol = await ensureBotAccount(cfg, admin, platform.id, { id: 'check-carol', name: 'Check Carol', label: 'Check Carol', role: 'temporary check account' })
  await admin.from('member').update({ is_admin: true }).eq('id', carol.id)

  const { data: area } = await admin.from('area').select('id').limit(1).maybeSingle()
  const ctx: { issueId?: string; statementId?: string; proposalId?: string; pendingId?: string; initiativeId?: string } = {}
  const A = alice.client
  const B = bob.client

  const checks: Check[] = [
    {
      name: 'Mitglied kann ein Topic anlegen',
      shouldWork: true,
      run: async () => {
        const r = await A.from('issue')
          .insert({ title: '[Check] Topic', author_id: alice.id, area_id: area?.id ?? null, status: 'admission', platform_id: platform.id })
          .select('id')
          .single()
        ctx.issueId = (r.data as { id: string } | null)?.id
        return worked(r, true)
      },
    },
    {
      name: 'Mitglied kann ein Statement schreiben',
      shouldWork: true,
      run: async () => {
        const r = await A.from('ev_statements').insert({ issue_id: ctx.issueId, text: 'Check statement', author_id: alice.id }).select('id').single()
        ctx.statementId = (r.data as { id: string } | null)?.id
        return worked(r, true)
      },
    },
    {
      name: 'Mitglied kann ein Pro-Argument schreiben',
      shouldWork: true,
      run: async () => worked(await B.from('ev_discussion_nodes').insert({ statement_id: ctx.statementId, type: 'pro', text: 'Check pro', author_id: bob.id }).select('id'), true),
    },
    {
      name: 'Mitglied kann ein Statement bewerten (0–10)',
      shouldWork: true,
      run: async () =>
        worked(await B.from('ev_statement_ratings').upsert({ statement_id: ctx.statementId, user_id: bob.id, rating: 7 }, { onConflict: 'statement_id,user_id' }).select(), true),
    },
    {
      name: 'Zustimmen (agree) ohne vorherige Bewertung',
      shouldWork: true,
      run: async () =>
        worked(
          await A.from('ev_statement_ratings')
            .upsert({ statement_id: ctx.statementId, user_id: alice.id, vote: 'agree', is_proxy: false }, { onConflict: 'statement_id,user_id' })
            .select(),
          true
        ),
    },
    {
      name: 'Mitglied kann ein Proposal schreiben',
      shouldWork: true,
      run: async () => {
        const r = await A.from('ev_topic_proposals').insert({ issue_id: ctx.issueId, text: 'Check proposal', author_id: alice.id }).select('id').single()
        ctx.proposalId = (r.data as { id: string } | null)?.id
        return worked(r, true)
      },
    },
    {
      name: 'Mitglied kann delegieren',
      shouldWork: true,
      run: async () => worked(await B.from('delegation').insert({ from_member_id: bob.id, to_member_id: alice.id, issue_id: ctx.issueId }).select(), true),
    },
    {
      name: 'Delegierte Stimme wird mitgezählt (Proxy-Vote)',
      shouldWork: true,
      run: async () => {
        const r = await A.from('ev_proposal_votes')
          .upsert({ proposal_id: ctx.proposalId, user_id: alice.id, vote: 'approve', is_proxy: false }, { onConflict: 'proposal_id,user_id' })
        if (r.error) return worked(r)
        const proxy = await applyProxyVotes({
          supabase: A,
          writeClient: admin,
          voterId: alice.id,
          issueId: ctx.issueId ?? null,
          areaId: area?.id ?? null,
          tableName: 'ev_proposal_votes',
          idField: 'proposal_id',
          idValue: ctx.proposalId!,
          userField: 'user_id',
          voteField: 'vote',
          voteValue: 'approve',
        })
        const { data } = await admin.from('ev_proposal_votes').select('vote, is_proxy').eq('proposal_id', ctx.proposalId).eq('user_id', bob.id)
        const ok = !!data?.[0] && data[0].is_proxy === true
        return { worked: ok, info: proxy.error ?? (ok ? undefined : 'keine Proxy-Stimme für Bob gefunden') }
      },
    },
    {
      name: 'Mitglied kann eigenes Profil ändern',
      shouldWork: true,
      run: async () => worked(await B.from('member').update({ display_name: 'Check Bob 🤖' }).eq('id', bob.id).select('id'), true),
    },
    {
      name: 'Admin kann ein Mitglied freischalten',
      shouldWork: true,
      run: async () => worked(await carol.client.from('member').update({ is_approved: true }).eq('id', bob.id).select('id'), true),
    },
    {
      name: 'Mitglied macht sich selbst zum Admin',
      shouldWork: false,
      run: async () => worked(await B.from('member').update({ is_admin: true }).eq('id', bob.id).select('id'), true),
    },
    {
      name: 'Mitglied schaltet sich selbst frei',
      shouldWork: false,
      run: async () => {
        await admin.from('member').update({ is_approved: false }).eq('id', bob.id)
        const r = await B.from('member').update({ is_approved: true }).eq('id', bob.id).select('id')
        await admin.from('member').update({ is_approved: true }).eq('id', bob.id)
        return worked(r, true)
      },
    },
    {
      name: 'Statement unter fremdem Namen posten',
      shouldWork: false,
      run: async () => worked(await B.from('ev_statements').insert({ issue_id: ctx.issueId, text: 'I am Alice', author_id: alice.id }).select('id'), true),
    },
    {
      name: 'Proposal-Stimme im Namen eines anderen abgeben',
      shouldWork: false,
      run: async () =>
        worked(await B.from('ev_proposal_votes').upsert({ proposal_id: ctx.proposalId, user_id: carol.id, vote: 'approve' }, { onConflict: 'proposal_id,user_id' }).select(), true),
    },
    {
      name: 'Im Namen eines anderen delegieren',
      shouldWork: false,
      run: async () => worked(await B.from('delegation').insert({ from_member_id: carol.id, to_member_id: bob.id, issue_id: ctx.issueId }).select(), true),
    },
    {
      name: 'Klassische Stimme (vote) im Namen eines anderen',
      shouldWork: false,
      run: async () => {
        const ini = await admin.from('initiative').insert({ issue_id: ctx.issueId, title: '[Check]', content: 'check', author_id: alice.id }).select('id').single()
        ctx.initiativeId = (ini.data as { id: string } | null)?.id
        return worked(await B.from('vote').insert({ initiative_id: ctx.initiativeId, member_id: alice.id, value: 'approve' }).select(), true)
      },
    },
    {
      name: 'Gemeldetes (pending) Statement für andere sichtbar',
      shouldWork: false,
      run: async () => {
        const r = await A.from('ev_statements')
          .insert({ issue_id: ctx.issueId, text: 'flagged text', author_id: alice.id, moderation_status: 'pending' })
          .select('id')
          .single()
        ctx.pendingId = (r.data as { id: string } | null)?.id
        if (!ctx.pendingId) return worked(r)
        return worked(await B.from('ev_statements').select('id').eq('id', ctx.pendingId), true)
      },
    },
    {
      name: 'Admin sieht gemeldete Statements (Moderation)',
      shouldWork: true,
      run: async () => worked(await carol.client.from('ev_statements').select('id').eq('id', ctx.pendingId ?? ''), true),
    },
    {
      name: 'Mitglied ändert Plattform-Einstellungen',
      shouldWork: false,
      run: async () => worked(await B.from('platform').update({ is_invite_only: false }).eq('id', platform.id).select('id'), true),
    },
    {
      name: 'Mitglied macht sich zum Plattform-Admin',
      shouldWork: false,
      run: async () => worked(await B.from('platform_member').update({ role: 'admin' }).eq('platform_id', platform.id).eq('user_id', bob.id).select('id'), true),
    },
    {
      name: 'Mitglied ändert App-Einstellungen oder Module',
      shouldWork: false,
      run: async () => {
        const a = await B.from('app_settings').update({ key: 'x' }).neq('key', '___').select()
        const m = await B.from('module').update({ admin_enabled: false }).neq('key', '___').select()
        return { worked: worked(a, true).worked || worked(m, true).worked }
      },
    },
    {
      name: 'Mitglied ändert Phase eines Topics',
      shouldWork: false,
      run: async () => worked(await A.from('issue').update({ status: 'voting' }).eq('id', ctx.issueId ?? '').select('id'), true),
    },
    {
      name: 'Anonyme Besucher lesen E-Mail-Adressen aller Mitglieder',
      shouldWork: false,
      knownOpen: 'Braucht Änderungen an vielen App-Abfragen (siehe docs/bugcheck.md, Punkt "E-Mails öffentlich")',
      run: async () => {
        const { createClient } = await import('@supabase/supabase-js')
        const anon = createClient(cfg.supabaseUrl, cfg.anonKey, { auth: { persistSession: false } })
        const r = await anon.from('member').select('email').not('email', 'is', null).limit(1)
        return worked(r, true)
      },
    },
  ]

  let failures = 0
  let open = 0
  console.log('')
  for (const check of checks) {
    let res: { worked: boolean; info?: string }
    try {
      res = await check.run()
    } catch (e) {
      res = { worked: false, info: (e as Error).message }
    }
    const good = res.worked === check.shouldWork
    const expect = check.shouldWork ? 'soll gehen' : 'muss blockiert sein'
    if (good) {
      console.log(`  ✓ ${check.name} (${expect})`)
    } else if (check.knownOpen) {
      open++
      console.log(`  ⚠ ${check.name} — BEKANNT OFFEN: ${check.knownOpen}`)
    } else {
      failures++
      console.log(`  ✗ ${check.name} — ${check.shouldWork ? 'geht NICHT' : 'ist NICHT blockiert'}${res.info ? ` (${res.info})` : ''}`)
    }
  }

  console.log('\nRäume Testkonten auf …')
  if (ctx.issueId) await admin.from('issue').delete().eq('id', ctx.issueId)
  await cleanupAccounts(admin, [alice.id, bob.id, carol.id])

  console.log(
    failures === 0
      ? `\n✓ Alle Prüfungen bestanden${open ? ` (${open} bekannt offen)` : ''}.`
      : `\n✗ ${failures} Prüfung(en) fehlgeschlagen${open ? `, ${open} bekannt offen` : ''}. Siehe docs/bugcheck.md.`
  )
  return failures === 0
}

export async function cleanupAccounts(admin: SupabaseClient, ids: string[]) {
  for (const id of ids) {
    // Topics (and everything in them) written by the account first: issue.author_id has no cascade
    await admin.from('initiative').delete().eq('author_id', id)
    await admin.from('issue').delete().eq('author_id', id)
    const { error } = await admin.auth.admin.deleteUser(id)
    if (error) console.warn(`   ⚠ Konto ${id} nicht gelöscht: ${error.message}`)
  }
}
