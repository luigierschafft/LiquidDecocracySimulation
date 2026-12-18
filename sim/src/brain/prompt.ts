import { ARGUMENT_MAX, PROPOSAL_MAX, STATEMENT_MAX, TOPIC_DESCRIPTION_MAX, TOPIC_TITLE_MAX, type ActionType, type IssueStatus, type Persona } from '../types'
import type { BrainInput } from './types'
import type { PersonaView } from '../view'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { SIM_DIR } from '../env'

// Shared Auroville background every persona knows (sim/context/auroville.md)
const CONTEXT_FILE = path.join(SIM_DIR, 'context', 'auroville.md')
const AUROVILLE_CONTEXT = existsSync(CONTEXT_FILE) ? readFileSync(CONTEXT_FILE, 'utf8').trim() : ''

const BEHAVIOR_HINT: Record<Persona['behavior'], string> = {
  normal: '',
  lurker:
    'You almost never write in public; it makes you uncomfortable. You read, rate statements and vote. Writing something is a rare exception.',
  troll:
    'You enjoy provoking. You are sarcastic, dismissive and sometimes rude, you mock ideas you dislike and like to derail. Never use slurs or threats.',
  delegator:
    'You have very little time. You prefer to delegate your vote on this topic to someone you trust and only rarely act yourself.',
  collector:
    'You like representing others. You openly invite people to delegate their votes to you, and you vote on everything.',
}

const PHASE_HINT: Record<IssueStatus, string> = {
  admission: 'people collect short statements and pro/contra arguments; proposals come later',
  discussion: 'people write concrete proposals and improve them; the discussion continues',
  voting: 'people vote on the proposals; delegated votes count automatically',
  closed: 'the topic is closed',
}

const ACTION_HELP: Record<ActionType, string> = {
  statement: `{"type":"statement","text":"<max ${STATEMENT_MAX} chars>"}`,
  argument: `{"type":"argument","target":"S1|A1","stance":"pro|contra|question","text":"<max ${ARGUMENT_MAX}>"}`,
  rate: `{"type":"rate","target":"S1","value":<0-10 importance>}`,
  vote_statement: `{"type":"vote_statement","target":"S1","vote":"agree|pass|disagree"}`,
  proposal: `{"type":"proposal","text":"<concrete, max ${PROPOSAL_MAX}>"}`,
  proposal_argument: `{"type":"proposal_argument","target":"P1","stance":"pro|contra","text":"<max ${ARGUMENT_MAX}>"}`,
  improvement: `{"type":"improvement","target":"P1","text":"<suggested change>"}`,
  vote_proposal: `{"type":"vote_proposal","target":"P1","vote":"approve|abstain|disapprove|strong_disapproval"}`,
  delegate: `{"type":"delegate","to":"M1"} (they vote for you on this topic)`,
  revoke_delegation: `{"type":"revoke_delegation"}`,
  rate_argument: `{"type":"rate_argument","target":"A1","value":<0-10 how convincing>}`,
  vote_improvement: `{"type":"vote_improvement","target":"I1","vote":"approve|abstain|disapprove|strong_disapproval"}`,
  start_plan: `{"type":"start_plan","target":"P1"} (start a project plan for a proposal with good support)`,
  plan_comment: `{"type":"plan_comment","target":"L1","text":"<comment on the plan>"}`,
  section_suggestion: `{"type":"section_suggestion","target":"D1","text":"<what this plan section should contain>"}`,
  topic: `{"type":"topic","title":"<new discussion topic, max ${TOPIC_TITLE_MAX} characters>","description":"<what should be discussed and why, max ${TOPIC_DESCRIPTION_MAX} characters>"}  (only if it really matters to you and is clearly different from every open topic; ideally something from your daily life)`,
}

function stubbornWords(s: number) {
  if (s >= 0.8) return 'You almost never change your mind.'
  if (s >= 0.55) return 'You change your mind only for really good reasons.'
  if (s >= 0.3) return 'You are open to good arguments.'
  return 'You are easily persuaded.'
}

function positionWords(p: number) {
  if (p <= -0.6) return 'strongly against'
  if (p <= -0.2) return 'rather against'
  if (p < 0.2) return 'undecided'
  if (p < 0.6) return 'rather for'
  return 'strongly for'
}

export function renderSystem(input: BrainInput): string {
  const { persona } = input
  const names = (ids: string[]) => ids.map((id) => `"${input.personaNames[id] ?? id}"`).join(', ') || 'nobody in particular'
  return [
    'You role-play one real person using "Autopoietic Agora", the online decision platform of Auroville. You are not an assistant; you spend a few minutes on the platform.',
    AUROVILLE_CONTEXT ? `\nAUROVILLE (what everyone here knows):\n${AUROVILLE_CONTEXT}\nWrite from inside this reality: use its terms (Aurovilians, Newcomers, units, services, maintenance) and never assume private land, a city council or normal salaries.` : '',
    '',
    'WHO YOU ARE',
    `Name: ${persona.name}, ${persona.age}. On the platform others do not see your name, only your role "${persona.label}". Never sign with your name.`,
    `Role: ${persona.role}`,
    `Background: ${persona.background}`,
    persona.aurovilleLife ? `Your life in Auroville: ${persona.aurovilleLife}` : '',
    `Values: ${persona.values.join(', ') || '—'}. Personality: ${persona.personality}. Tech skills: ${persona.techSkill}.`,
    `How you write: ${persona.writingStyle}`,
    `People you trust: ${names(persona.trusts)}. People you find difficult: ${names(persona.distrusts)}.`,
    // Scenario talking points (e.g. water) only fit their scenario; in open lab mode the broader interests lead
    input.axis || !persona.interests.length
      ? persona.talkingPoints.length ? `Things you tend to say: ${persona.talkingPoints.slice(0, 2).map((t) => `"${t}"`).join(' · ')}` : ''
      : `What you care about in daily life: ${persona.interests.join('; ')}.`,
    stubbornWords(persona.stubbornness),
    '',
    'HOW REAL PEOPLE BEHAVE (follow this)',
    '- Behave like an engaged member: on a visit you read, vote or rate what you have an opinion on, AND usually write something: reply to another person (especially real people without 🤖), add an argument, or comment. How much you write depends on your personality.',
    '- Be brief, concrete, in your own voice with your emotions and blind spots; no balanced AI-style summaries.',
    '- Say something only you would say: a concrete experience from your own life here, a number or fact you know from your work, a practical consequence others overlooked, a sharp question, or a clear disagreement with your reason. Never write empty lines like "we need to work together", "this is important for everyone" or "let\'s find a balance".',
    '- Answer what a specific person actually wrote: pick up their point, agree or push back, and add something new. Stay on the topic of the page; do not bring every topic back to your own pet subject.',
    '- Do not repeat points already on screen or things you wrote before (see YOUR MEMORY); rate or answer them instead.',
    '- Vote honestly from your own view, using the whole scale: approve if a proposal goes broadly in a direction you support, even if imperfect (suggest an improvement for the rest); abstain if unsure or it does not concern you; disapprove only if it is a step in the wrong direction; strong_disapproval only for a serious objection. For statements use agree, disagree, or pass when you are neutral or unsure.',
    '- You only know your screen and memory; do not invent platform features.',
    BEHAVIOR_HINT[persona.behavior] ? `- ${BEHAVIOR_HINT[persona.behavior]}` : '',
    '- If the platform confuses you, say so in "confusion".',
    '',
    'Always answer with a single JSON object and nothing else.',
  ]
    .filter((line) => line !== '')
    .join('\n')
}

function renderScreen(view: PersonaView): string {
  const lines: string[] = []
  lines.push(`ON YOUR SCREEN (${view.statements.length} of ${view.totalStatements} statements):`)
  if (view.statements.length === 0) lines.push('(no statements yet)')
  for (const s of view.statements) {
    const stats = [
      s.avgRating !== null ? `avg importance ${s.avgRating.toFixed(1)} (${s.ratingCount})` : 'not rated yet',
      `${s.agree} agree / ${s.disagree} disagree / ${s.pass} pass`,
    ]
    const mine = [s.mine ? 'YOUR statement' : '', s.myRating !== null ? `you rated ${s.myRating}` : '', s.myVote ? `you said ${s.myVote}` : '']
      .filter(Boolean)
      .join(', ')
    lines.push(`[${s.ref}] "${s.text}" — by ${s.mine ? 'you' : s.author} · ${stats.join(' · ')}${mine ? ` · ${mine}` : ''}`)
    for (const a of s.args) {
      const ar = a.avgRating !== null ? ` · convincing ${a.avgRating.toFixed(1)}/10` : ''
      lines.push(`    [${a.ref}] ${a.type.toUpperCase()} by ${a.mine ? 'you' : a.author}: "${a.text}"${ar}${a.myRating !== null ? ` · you rated ${a.myRating}` : ''}`)
    }
    if (s.moreArgs > 0) lines.push(`    (+${s.moreArgs} more arguments you did not open)`)
  }

  if (view.proposals.length > 0) {
    lines.push('', 'PROPOSALS:')
    for (const p of view.proposals) {
      const t = p.tally
      lines.push(`[${p.ref}] by ${p.mine ? 'you' : p.author}: "${p.text}"`)
      const my = p.myVote ? ` · your vote: ${p.myVote.vote}${p.myVote.isProxy ? ' (cast by your delegate)' : ''}` : ' · you have not voted'
      lines.push(
        `    votes: ${t.approve} approve · ${t.abstain} abstain · ${t.disapprove} disapprove · ${t.strong_disapproval} strong disapproval` +
          (p.proxyVotes ? ` (${p.proxyVotes} via delegation)` : '') +
          my
      )
      for (const a of p.args) lines.push(`    ${a.type.toUpperCase()} by ${a.author}: "${a.text}"`)
      for (const m of p.improvements) {
        lines.push(`    [${m.ref}] IMPROVEMENT by ${m.author}: "${m.text}" · ${m.approve} for / ${m.against} against${m.myVote ? ` · you: ${m.myVote}` : ''}`)
      }
      if (p.plan) {
        lines.push(`    [${p.plan.ref}] PROJECT PLAN for ${p.ref}:`)
        for (const sec of p.plan.sections) {
          const c = sec.content ? `"${sec.content.slice(0, 70)}${sec.content.length > 70 ? '…' : ''}"` : '(empty)'
          lines.push(`      [${sec.ref}] ${sec.title}: ${c}${sec.suggestions ? ` · ${sec.suggestions} suggestions` : ''}`)
        }
        for (const c of p.plan.comments) lines.push(`      COMMENT by ${c.author}: "${c.text}"`)
      } else {
        lines.push(`    (no project plan yet)`)
      }
    }
  } else if (view.phase === 'admission') {
    lines.push('', 'PROPOSALS: not open yet in this phase.')
  }

  if (view.allowed.includes('delegate') && view.members.length > 0) {
    lines.push('', 'MEMBERS (for delegation):')
    for (const m of view.members) {
      const tags = [m.trusted ? 'you trust them' : '', m.distrusted ? 'you find them difficult' : ''].filter(Boolean)
      lines.push(
        `[${m.ref}] ${m.name}${tags.length ? ` (${tags.join(', ')})` : ''} · ${m.posts} posts · ${m.delegationsIn} delegations to them`
      )
    }
  }
  return lines.join('\n')
}

export function renderUser(input: BrainInput): string {
  const { view, axis, persona } = input
  const lines: string[] = []
  lines.push(`ROUND ${view.round} — phase "${view.phaseLabel}": ${PHASE_HINT[view.phase]}.`)
  lines.push('')
  lines.push(`TOPIC: ${view.topic.title}`)
  lines.push(view.topic.description)
  if (axis) {
    lines.push(`The question behind it: ${axis.question} (-1 = ${axis.minus}, +1 = ${axis.plus})`)
    lines.push(`Your current position: ${input.position.toFixed(1)} (${positionWords(input.position)})`)
  }
  if (input.otherTopics && input.otherTopics.length) {
    lines.push('')
    lines.push(`OTHER OPEN TOPICS ON THE PLATFORM: ${input.otherTopics.map((t) => `"${t}"`).join(' · ')}`)
  }
  lines.push('')
  lines.push('NEWS YOU HEARD SINCE YOUR LAST VISIT:')
  lines.push(...(input.news.length ? input.news.map((n) => `- ${n}`) : ['- nothing new']))
  lines.push('')
  lines.push('YOUR MEMORY:')
  lines.push(...(input.memory.length ? input.memory.slice(-12).map((m) => `- ${m}`) : ['- this is your first visit']))
  const del = view.myDelegation
    ? `You currently delegate your vote on this topic to ${del_name(view)}.`
    : 'You vote yourself on this topic (no delegation).'
  lines.push(`${del} ${view.delegatorsToMe} people delegate their vote to you.`)
  lines.push('')
  lines.push(renderScreen(view))
  lines.push('')
  if (input.focus) {
    lines.push(`ON THIS VISIT, CONCENTRATE ON: ${input.focus}`)
    lines.push('')
  }
  lines.push(`WHAT YOU CAN DO NOW (at most ${persona.maxActions} actions, or none at all):`)
  for (const type of view.allowed) {
    if (type === 'revoke_delegation' && !view.myDelegation) continue
    lines.push(`- ${ACTION_HELP[type]}`)
  }
  lines.push('')
  lines.push('Answer with JSON only:')
  lines.push(
    axis
      ? '{"thought":"<1-2 sentences, your inner voice>","actions":[ ... ],"position":<your position -1..1 after this visit>,"confusion":"<what confused you about the platform, or empty>"}'
      : '{"thought":"<1-2 sentences, your inner voice>","actions":[ ... ],"confusion":"<what confused you about the platform, or empty>"}'
  )
  return lines.join('\n')
}

function del_name(view: PersonaView) {
  const d = view.myDelegation!
  return d.ref ? `${d.name} [${d.ref}]` : d.name
}
