import type { SimEvent } from './log'
import type { PersonaState } from './runner'
import { STATUS_LABEL, type Persona, type ProposalVote, type Scenario, type WorldSnapshot } from './types'

/** German Markdown report of one run. */
export function buildReport(input: {
  scenario: Scenario
  personas: Persona[]
  events: SimEvent[]
  states: Record<string, PersonaState>
  snapshot: WorldSnapshot
  memberIds: Record<string, string>
}): string {
  const { scenario, personas, events, states, snapshot: snap, memberIds } = input
  const start = events.find((e) => e.kind === 'run_start') as Extract<SimEvent, { kind: 'run_start' }> | undefined
  const end = events.find((e) => e.kind === 'run_end') as Extract<SimEvent, { kind: 'run_end' }> | undefined
  const actions = events.filter((e): e is Extract<SimEvent, { kind: 'action' }> => e.kind === 'action')
  const decisions = events.filter((e): e is Extract<SimEvent, { kind: 'decision' }> => e.kind === 'decision')
  const invalid = events.filter((e): e is Extract<SimEvent, { kind: 'invalid_action' }> => e.kind === 'invalid_action')
  const personaOfMember = new Map(Object.entries(memberIds).map(([p, m]) => [m, p]))
  const nameOf = (memberId: string) => {
    const pid = personaOfMember.get(memberId)
    const p = pid ? personas.find((x) => x.id === pid) : undefined
    return p?.label ?? snap.members.find((m) => m.id === memberId)?.name ?? 'Mensch/unbekannt'
  }
  const pname = (pid: string) => personas.find((p) => p.id === pid)?.label ?? pid
  const L: string[] = []

  L.push(`# Simulationsbericht: ${scenario.title}`)
  L.push('')
  L.push(`- **Datum:** ${start?.at.slice(0, 16).replace('T', ' ') ?? '—'} (UTC)`)
  L.push(`- **Welt:** ${start?.world ?? '—'}`)
  L.push(`- **Gehirn:** ${start?.brain ?? '—'}`)
  L.push(`- **Runden:** ${start?.rounds ?? '—'} · **Seed:** ${start?.seed ?? '—'} · **Personas:** ${personas.length}`)
  L.push(`- **Topic-ID:** \`${snap.topic.id}\` (Phase am Ende: ${STATUS_LABEL[snap.topic.status]})`)
  if (end && end.usage.calls > 0) {
    L.push(`- **KI-Aufrufe:** ${end.usage.calls} · Tokens: ${end.usage.promptTokens.toLocaleString('de-DE')} rein / ${end.usage.completionTokens.toLocaleString('de-DE')} raus`)
  }
  L.push('')
  L.push('> Das sind simulierte Menschen. Der Bericht zeigt, ob die Mechanik der Plattform hält und wo sie verwirrt.')
  L.push('> Er sagt **nicht** voraus, wie echte Menschen in Auroville entscheiden würden.')
  L.push('')

  // ── Problems first: that is what you want to fix
  const failed = actions.filter((a) => !a.outcome.ok)
  const proxyFails = actions.filter((a) => a.outcome.detail?.includes('fehlgeschlagen'))
  const brainErrors = decisions.filter((d) => d.error)
  L.push('## 1. Probleme, die die Personas gefunden haben')
  L.push('')
  if (failed.length + proxyFails.length + brainErrors.length === 0) {
    L.push('Keine Fehler der Plattform. Alle Aktionen wurden gespeichert. ✓')
  } else {
    const grouped = new Map<string, { count: number; example: string; who: Set<string> }>()
    for (const a of failed) {
      const key = `${a.action.type}: ${a.outcome.error}`
      const g = grouped.get(key) ?? { count: 0, example: a.summary, who: new Set<string>() }
      g.count++
      g.who.add(pname(a.persona))
      grouped.set(key, g)
    }
    for (const a of proxyFails) {
      const key = `${a.action.type}: ${a.outcome.detail}`
      const g = grouped.get(key) ?? { count: 0, example: a.summary, who: new Set<string>() }
      g.count++
      g.who.add(pname(a.persona))
      grouped.set(key, g)
    }
    L.push('| Anzahl | Fehler der Plattform | Beispiel | Wer |')
    L.push('|---:|---|---|---|')
    for (const [key, g] of Array.from(grouped.entries()).sort((a, b) => b[1].count - a[1].count)) {
      L.push(`| ${g.count} | \`${esc(key)}\` | ${esc(g.example)} | ${Array.from(g.who).join(', ')} |`)
    }
    if (brainErrors.length) {
      L.push('')
      L.push(`${brainErrors.length}× konnte die KI keine gültige Antwort geben (zählt als "nichts getan").`)
    }
  }
  L.push('')

  const confusions = decisions.filter((d) => d.confusion)
  L.push('## 2. Was die Personas verwirrt hat')
  L.push('')
  if (confusions.length === 0) {
    L.push('Niemand hat Verwirrung gemeldet.')
  } else {
    for (const d of confusions) L.push(`- **${pname(d.persona)}** (Runde ${d.round}): ${d.confusion}`)
  }
  if (invalid.length) {
    L.push('')
    L.push(`Dazu ${invalid.length} Aktion(en), die die Personas versucht haben, die aber so nicht gingen (Hinweis auf Missverständnisse):`)
    L.push('')
    const counts = new Map<string, number>()
    for (const i of invalid) counts.set(i.problem, (counts.get(i.problem) ?? 0) + 1)
    for (const [problem, n] of Array.from(counts.entries()).sort((a, b) => b[1] - a[1]).slice(0, 10)) L.push(`- ${n}× ${problem}`)
  }
  L.push('')

  // ── Participation
  L.push('## 3. Beteiligung')
  L.push('')
  L.push('| Persona | Rolle | da in Runden | Statements | Argumente | Bewertungen | Stimmen | Proposals | Delegationen |')
  L.push('|---|---|---:|---:|---:|---:|---:|---:|---:|')
  for (const p of personas) {
    const mine = actions.filter((a) => a.persona === p.id && a.outcome.ok)
    const n = (...types: string[]) => mine.filter((a) => types.includes(a.action.type)).length
    L.push(
      `| ${p.label} | ${esc(p.role)} | ${states[p.id]?.activeRounds ?? 0} | ${n('statement')} | ${n('argument', 'proposal_argument')} | ${n('rate')} | ${n('vote_statement', 'vote_proposal')} | ${n('proposal', 'improvement')} | ${n('delegate')} |`
    )
  }
  const writers = personas.filter((p) => actions.some((a) => a.persona === p.id && ['statement', 'argument', 'proposal'].includes(a.action.type)))
  L.push('')
  L.push(`${writers.length} von ${personas.length} Personas haben selbst etwas geschrieben.`)
  L.push('')

  // ── Discussion
  L.push('## 4. Diskussion')
  L.push('')
  const visible = snap.statements
  L.push(`${visible.length} Statements, ${snap.nodes.length} Argumente/Fragen.`)
  L.push('')
  const scored = visible
    .map((s) => {
      const r = s.ratings.filter((x) => x.rating !== null)
      return {
        s,
        avg: r.length ? r.reduce((sum, x) => sum + (x.rating ?? 0), 0) / r.length : null,
        n: r.length,
        args: snap.nodes.filter((x) => x.statementId === s.id).length,
        agree: s.ratings.filter((x) => x.vote === 'agree').length,
        disagree: s.ratings.filter((x) => x.vote === 'disagree').length,
      }
    })
  const top = scored.filter((x) => x.avg !== null).sort((a, b) => (b.avg ?? 0) - (a.avg ?? 0)).slice(0, 5)
  if (top.length) {
    L.push('**Am wichtigsten bewertet:**')
    L.push('')
    for (const t of top) L.push(`- ${t.avg!.toFixed(1)}/10 (${t.n}×) — "${esc(t.s.text)}" — ${nameOf(t.s.authorId)}`)
    L.push('')
  }
  const debated = [...scored].sort((a, b) => b.args - a.args).filter((x) => x.args > 0).slice(0, 5)
  if (debated.length) {
    L.push('**Am meisten diskutiert:**')
    L.push('')
    for (const t of debated) L.push(`- ${t.args} Antworten · ${t.agree} 👍 / ${t.disagree} 👎 — "${esc(t.s.text)}" — ${nameOf(t.s.authorId)}`)
    L.push('')
  }
  const split = scored.filter((x) => x.agree + x.disagree >= 3).sort((a, b) => Math.abs(a.agree - a.disagree) - Math.abs(b.agree - b.disagree)).slice(0, 3)
  if (split.length) {
    L.push('**Am meisten umstritten (Zustimmung ≈ Ablehnung):**')
    L.push('')
    for (const t of split) L.push(`- ${t.agree} 👍 / ${t.disagree} 👎 — "${esc(t.s.text)}"`)
    L.push('')
  }

  // ── Proposals
  L.push('## 5. Proposals und Abstimmung')
  L.push('')
  if (snap.proposals.length === 0) {
    L.push('Es wurden keine Proposals geschrieben.')
  } else {
    L.push('| Proposal | von | 👍 approve | abstain | 👎 disapprove | strong no | davon per Delegation |')
    L.push('|---|---|---:|---:|---:|---:|---:|')
    for (const p of snap.proposals) {
      const c = (v: ProposalVote) => p.votes.filter((x) => x.vote === v).length
      L.push(
        `| ${esc(short(p.text, 90))} | ${nameOf(p.authorId)} | ${c('approve')} | ${c('abstain')} | ${c('disapprove')} | ${c('strong_disapproval')} | ${p.votes.filter((x) => x.isProxy).length} |`
      )
    }
    const best = [...snap.proposals].sort(
      (a, b) =>
        b.votes.filter((v) => v.vote === 'approve').length - a.votes.filter((v) => v.vote === 'approve').length
    )[0]
    const strongNo = best.votes.filter((v) => v.vote === 'strong_disapproval').length
    L.push('')
    L.push(`Meiste Zustimmung: "${esc(short(best.text, 120))}"${strongNo ? ` — aber mit ${strongNo}× starkem Nein (Einwand ernst nehmen!)` : ''}.`)
  }
  L.push('')

  // ── Delegation
  L.push('## 6. Delegation')
  L.push('')
  const dels = snap.delegations.filter((d) => d.issueId === snap.topic.id || (!d.issueId && !d.areaId && !d.unitId))
  if (dels.length === 0) {
    L.push('Niemand hat delegiert.')
  } else {
    for (const d of dels) L.push(`- ${nameOf(d.from)} → ${nameOf(d.to)}${d.issueId ? '' : ' (global)'}`)
    // Follow chains (A → B → C): C carries A's and B's vote too
    const target = (from: string) =>
      dels.find((d) => d.from === from && d.issueId) ?? dels.find((d) => d.from === from)
    const weight = new Map<string, number>()
    for (const p of personas) {
      let cur = memberIds[p.id]
      const seen = new Set<string>([cur])
      for (let d = target(cur); d && !seen.has(d.to); d = target(cur)) {
        cur = d.to
        seen.add(cur)
      }
      weight.set(cur, (weight.get(cur) ?? 0) + 1)
    }
    const [topMember, topWeight] = Array.from(weight.entries()).sort((a, b) => b[1] - a[1])[0]
    const share = topWeight / personas.length
    L.push('')
    L.push(`Größtes Stimmgewicht: **${nameOf(topMember)}** trägt ${topWeight} Stimme(n) inkl. der eigenen und weitergereichter Delegationen (${(share * 100).toFixed(0)} % aller Personas).`)
    if (share >= 0.3) L.push(`⚠ Das ist viel Gewicht bei einer Person. Wollt ihr ein Limit (Profil-Einstellung "max incoming delegations")?`)
    const cycles = dels.filter((d) => dels.some((e) => e.from === d.to && e.to === d.from))
    if (cycles.length) L.push(`⚠ Ringdelegation entdeckt (A → B → A): ${cycles.map((d) => nameOf(d.from)).join(', ')}. Die Stimmen gehen dabei verloren, wenn keiner selbst abstimmt.`)
  }
  const proxied = actions.reduce((sum, a) => sum + (a.outcome.proxied ?? 0), 0)
  L.push('')
  L.push(`Per Delegation automatisch übernommene Stimmen insgesamt: ${proxied}.`)
  L.push('')

  // ── Opinion shift
  L.push('## 7. Meinungsänderungen')
  L.push('')
  L.push(`Frage: *${scenario.axis.question}* (−1 = ${scenario.axis.minus}, +1 = ${scenario.axis.plus})`)
  L.push('')
  L.push('| Persona | Start | Ende | Verlauf |')
  L.push('|---|---:|---:|---|')
  for (const p of personas) {
    const pos = states[p.id]?.positions ?? [0]
    const first = pos[0]
    const last = pos[pos.length - 1]
    const arrow = Math.abs(last - first) < 0.15 ? '→ gleich' : last > first ? '↗ mehr dafür' : '↘ mehr dagegen'
    L.push(`| ${p.label} | ${fmtPos(first)} | ${fmtPos(last)} | ${arrow} (${pos.map(fmtPos).join(' ')}) |`)
  }
  L.push('')

  // ── Timeline
  L.push('## 8. Verlauf Runde für Runde')
  L.push('')
  const rounds = Array.from(new Set(events.filter((e) => 'round' in e).map((e) => (e as { round: number }).round))).sort((a, b) => a - b)
  for (const r of rounds) {
    const phase = events.find((e) => e.kind === 'phase' && e.round === r) as Extract<SimEvent, { kind: 'phase' }> | undefined
    L.push(`### Runde ${r}${phase ? ` · ${phase.label}` : ''}`)
    for (const n of events.filter((e): e is Extract<SimEvent, { kind: 'news' }> => e.kind === 'news' && e.round === r)) {
      L.push(`📰 *${esc(n.text)}*`)
      L.push('')
    }
    const ds = decisions.filter((d) => d.round === r)
    if (ds.length === 0) L.push('Niemand war da.')
    for (const d of ds) {
      const as = actions.filter((a) => a.round === r && a.persona === d.persona)
      L.push(`- **${pname(d.persona)}**${d.thought ? ` 💭 _${esc(d.thought)}_` : ''}`)
      for (const a of as) L.push(`  - ${a.outcome.ok ? '✓' : '✗'} ${esc(a.summary)}${a.outcome.detail ? ` (${esc(a.outcome.detail)})` : ''}${a.outcome.error ? ` — **Fehler:** \`${esc(a.outcome.error)}\`` : ''}`)
      if (as.length === 0) L.push('  - (nur gelesen)')
    }
    L.push('')
  }

  L.push('---')
  L.push('Rohdaten: `events.jsonl` im selben Ordner. Einzelne Personas befragen: `npm run sim:interview -- <persona-id> "Deine Frage"`')
  return L.join('\n')
}

function fmtPos(n: number) {
  return (n >= 0 ? '+' : '') + n.toFixed(1)
}

function short(text: string, max: number) {
  return text.length > max ? text.slice(0, max - 1) + '…' : text
}

function esc(text: string) {
  return text.replace(/\|/g, '\\|').replace(/\n/g, ' ')
}
