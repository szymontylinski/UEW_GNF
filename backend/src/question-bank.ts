import { createHash } from 'node:crypto'
import { parse } from 'csv-parse/sync'
import { z } from 'zod'
import { transaction } from './db.js'

const languages = ['en', 'pl', 'nl'] as const
const keys = ['a', 'b', 'c', 'd']
const headers = ['id', 'bank', 'topic', 'correct_option',
  ...languages.flatMap(lang => ['question', ...keys].map(key => key + '_' + lang))]
const explanations = languages.map(lang=>'explanation_'+lang)
const normalise = (s: string) => s.trim().normalize('NFC').replace(/\s+/g, ' ').toLowerCase()

export const bankKinds = z.enum(['test','practice','competition'])
export type BankKind = z.infer<typeof bankKinds>

export function readBank(csv: string, kind: BankKind) {
  const rows: Record<string, string>[] = parse(csv, {
    bom: true, skip_empty_lines: true,
    columns: (names: string[]) => {
      if (new Set(names).size!==names.length || headers.some(key=>!names.includes(key)) ||
          names.some(key=>!headers.includes(key) && !explanations.includes(key))) {
        throw new Error('Expected CSV columns: ' + headers.join(','))
      }
      return names
    }
  })
  if (!rows.length) throw new Error('The file contains no questions.')
  const seen = new Set<string>()
  const errors: string[] = []
  const questions:Question[] = rows.map((row, index) => {
    const warn = (s: string) => errors.push('Row ' + (index + 2) + ': ' + s)
    for (const key of headers) {
      row[key] = row[key].trim().normalize('NFC')
      if (!row[key]) warn('missing ' + key)
    }
    if (row.bank !== kind) warn('bank must be ' + kind)
    if (kind !== 'test' && /^T\d+$/i.test(row.id)) warn('test ID reserved')
    if (!z.enum(['A','B','C','D']).safeParse(row.correct_option).success) warn('invalid correct_option')
    for (const key of ['id', ...languages.map(l => 'question_' + l)]) {
      const value = key + ':' + normalise(row[key])
      if (seen.has(value)) warn('duplicate ' + key)
      seen.add(value)
    }
    const translations = Object.fromEntries(languages.map(lang => {
      const options = keys.map(k => row[k + '_' + lang])
      if (new Set(options.map(normalise)).size !== 4) warn('duplicate options in ' + lang)
      const note = row['explanation_'+lang]?.trim().normalize('NFC')
      if (note && note.length>500) warn('explanation exceeds 500 characters in '+lang)
      return [lang, { prompt: row['question_' + lang], options, ...(note ? {explanation:note}:{}) }]
    }))
    return { code: row.id, topic: row.topic, translations:translations as Question['translations'], correct: row.correct_option }
  })
  if (errors.length) throw new Error(errors.join('\n'))
  return questions
}

const trimmed = (max:number)=>z.string().trim().min(1).max(max).transform(value=>value.normalize('NFC'))
const translation = z.object({
  prompt:trimmed(1000), options:z.array(trimmed(300)).length(4),
  explanation:z.string().trim().max(500).transform(value=>value.normalize('NFC') || undefined).optional()
})
const question = z.object({
  code:trimmed(80), topic:trimmed(100),
  translations:z.object({en:translation,pl:translation,nl:translation}),
  correct:z.enum(['A','B','C','D'])
})
export type Question = Omit<z.infer<typeof question>,'correct'> & {correct:string}

export function readDraft(input:unknown,kind:BankKind):Question[] {
  const match = z.array(question).min(1).max(500).safeParse(input)
  if (!match.success) {
    const issue=match.error.issues[0]
    const path=issue.path.map((part,index)=>index===0 && typeof part==='number' ? 'Question '+(part+1) : String(part))
    throw new Error(path.length ? path.join(' / ')+' · '+issue.message : 'Use a bank of 1–500 complete questions.')
  }
  const seen = new Set<string>()
  const check = (scope:string,value:string,index:number)=>{
    const key = scope+':'+normalise(value)
    if (seen.has(key)) throw new Error('Question '+(index+1)+' · Duplicate '+scope+'.')
    seen.add(key)
  }
  for (const [index,row] of match.data.entries()) {
    if (kind!=='test' && /^T\d+$/i.test(row.code)) throw new Error('Question '+(index+1)+' · Test ID is reserved.')
    check('ID',row.code,index)
    for (const lang of languages) {
      const t = row.translations[lang]
      check(lang+' question',t.prompt,index)
      if (new Set(t.options.map(normalise)).size!==4) {
        throw new Error('Question '+(index+1)+' · Give four distinct '+lang.toUpperCase()+' answers.')
      }
    }
  }
  return match.data
}

export async function saveBank(kind:BankKind,questions:Question[],demo=false) {
  questions.sort((a,b) => a.code < b.code ? -1 : a.code > b.code ? 1 : 0)
  // The old CSV checksum remains valid and demo versions stay separate.
  const hash = createHash('sha256').update(demo ? 'demo:' : '').update(JSON.stringify(questions)).digest('hex')
  return transaction(async db => {
    const bank = await db.query(
      'INSERT INTO question_banks(kind,checksum,is_demo) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING id',
      [kind,hash,demo])
    if (!bank.rowCount) {
      const row = (await db.query('SELECT id FROM question_banks WHERE kind=$1 AND checksum=$2',[kind,hash])).rows[0]
      return {id:row.id,existing:true}
    }
    const id = bank.rows[0].id
    await db.query(`INSERT INTO questions(bank_id,code,topic,translations,correct_option)
      SELECT $1, code, topic, translations, correct FROM json_to_recordset($2::json)
      AS q(code text, topic text, translations jsonb, correct text)`, [id,JSON.stringify(questions)])
    return {id,existing:false}
  })
}
