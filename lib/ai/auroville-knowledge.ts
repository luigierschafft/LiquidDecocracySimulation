import fs from 'node:fs'
import path from 'node:path'

/**
 * Auroville knowledge base: Markdown files in knowledge/auroville/.
 * Every "## Heading" is one chunk. A simple keyword search picks the chunks that fit a question,
 * so Mungo answers general questions about Auroville from checked facts instead of guessing.
 */

export type KnowledgeChunk = { file: string; title: string; keywords: string; text: string }

const DIR = path.join(process.cwd(), 'knowledge', 'auroville')
let cache: KnowledgeChunk[] | null = null

function loadChunks(): KnowledgeChunk[] {
  if (cache) return cache
  const chunks: KnowledgeChunk[] = []
  let files: string[] = []
  try {
    files = fs.readdirSync(DIR).filter((f) => f.endsWith('.md') && f.toLowerCase() !== 'readme.md')
  } catch {
    files = []
  }
  for (const file of files) {
    const raw = fs.readFileSync(path.join(DIR, file), 'utf8')
    for (const part of raw.split(/\n(?=## )/)) {
      const m = part.match(/^## (.+)\n([\s\S]*)$/)
      if (!m || !m[2].trim()) continue
      // Optional "Keywords: ..." line: extra search words (synonyms, German terms), not shown to the model
      const kw = m[2].match(/^Keywords:\s*(.+)$/m)?.[1] ?? ''
      const text = m[2].replace(/^Keywords:.*$/m, '').trim()
      chunks.push({ file, title: m[1].trim(), keywords: kw, text })
    }
  }
  cache = chunks
  return chunks
}

const STOP = new Set(
  'the and for are was were what who how why when where which does did with that this from have has about into your you can could would should there their them they auroville aurovilles der die das und ist sind wie was wer wann warum über ueber eine einer ein den dem des mit von für fuer auf aus bei kann können'.split(' ')
)

function words(text: string) {
  return text
    .toLowerCase()
    
    .replace(/[^a-z0-9äöüßàâçéèêëîïôûùüÿñæœ\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOP.has(w))
}

/** Best matching chunks for a question (empty if nothing fits). */
export function searchAurovilleKnowledge(query: string, limit = 4): KnowledgeChunk[] {
  const q = Array.from(new Set(words(query)))
  if (!q.length) return []
  const scored = loadChunks().map((c) => {
    const title = words(`${c.title} ${c.keywords}`)
    const body = words(c.text)
    let score = 0
    for (const w of q) {
      // prefix match so "trees" finds "tree", "governing" finds "governance"
      const hit = (x: string) => x === w || (w.length > 4 && (x.startsWith(w.slice(0, 5)) || w.startsWith(x.slice(0, 5))) && x.length > 4)
      score += title.filter(hit).length * 3 + Math.min(body.filter(hit).length, 3)
    }
    return { c, score }
  })
  return scored
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((s) => s.c)
}

export function formatKnowledge(chunks: KnowledgeChunk[]) {
  return chunks.map((c) => `### ${c.title}\n${c.text}`).join('\n\n')
}

export const AUROVILLE_INFO_RULES = `You are Mungo, a friendly guide for Auroville's participatory governance platform "Autopoietic Agora".
Here you answer general questions about Auroville (its history, places, organisation, governance, numbers).

Rules:
- Answer ONLY from the facts inside <auroville_knowledge>. If the answer is not there, say: "I don't have that in my Auroville knowledge base yet." and, if useful, suggest where the person could ask (for example the Residents' Assembly service or the Auroville website). Never guess or fill in from memory.
- Only answer questions about Auroville. Politely decline anything else.
- Mention the source at the end in one short line, e.g. "Source: Auroville Foundation Act 1988". Mention the date if the fact can change (numbers, rulings).
- On contested questions (governance conflicts, court cases) state the facts neutrally and do not take sides.
- Answer in the language the person writes in. Short and simple: usually under 100 words.`
