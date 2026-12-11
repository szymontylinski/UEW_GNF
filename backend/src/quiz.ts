import { createHash, randomInt } from 'node:crypto'
import type { PoolClient } from 'pg'
import { z } from 'zod'
import { transaction } from './db.js'
import { limit, points } from './scoring.js'

const token = z.uuid()
const session = { token, language: z.enum(['en','pl','nl']) }
export const quizSchema = z.discriminatedUnion('action', [
  z.object({ action:z.literal('config'), event:z.uuid().optional() }),
  z.object({ action:z.literal('practice'), ...session, count:z.int().min(20).max(30) }),
  z.object({ action:z.literal('competition'), ...session, event:z.uuid(), university:z.enum(['UEW','Saxion']),
    nickname:z.string().trim().min(2).max(24).regex(/^[\p{L}\p{M}\p{N}_ .-]+$/u),
    email:z.string().trim().toLowerCase().max(254).pipe(z.email()), accepted:z.literal(true) }),
  z.object({ action:z.literal('resume'), ...session }),
  z.object({ action:z.literal('review'), ...session }),
  z.object({ action:z.literal('answer'), ...session, position:z.int().min(1).max(30), choice:z.int().min(0).max(3) })
])
type Command = z.infer<typeof quizSchema>
type Start = Extract<Command,{action:'competition'|'practice'}>
export class QuizError extends Error {
  constructor(public status: number, key: string) { super(key) }
}
const hash = (s: string) => createHash('sha256').update(s).digest('hex')
function shuffle() {
  const options = [...'ABCD']
  for (let i=3; i>0; i--) {
    const j = randomInt(i+1)
    const first = options[i]
    options[i] = options[j]
    options[j] = first
  }
  return options.join('')
}

const timing = `closes_at - (question_count * 20 + 60) * interval '1 second'`
async function config(db: PoolClient,eventId?:string) {
  const practice = (await db.query(`SELECT count(*)::int AS size FROM questions WHERE bank_id =
    (SELECT id FROM question_banks WHERE kind='practice' ORDER BY id DESC LIMIT 1)`)).rows[0].size
  const event = (await db.query(`SELECT id, name, opens_at AS "opensAt", question_count AS total, closes_at AS "closesAt",
    time_zone AS zone, is_demo AS demo, ${timing} AS "lastStart",
    (finalised_at IS NULL AND opens_at<=now() AND clock_timestamp() <= ${timing}) AS eligible,
    CASE WHEN closes_at<=now() OR finalised_at IS NOT NULL THEN 'finished'
         WHEN opens_at>now() THEN 'scheduled' WHEN clock_timestamp()>${timing} THEN 'closed'
         ELSE 'open' END AS phase
    FROM competitions WHERE ($1::uuid IS NOT NULL AND id=$1)
      OR ($1::uuid IS NULL AND (NOT is_demo OR opens_at<=now()))
    ORDER BY (closes_at>now() AND finalised_at IS NULL) DESC, is_demo, (opens_at<=now()) DESC,
      CASE WHEN opens_at>now() THEN opens_at END ASC NULLS LAST, opens_at DESC LIMIT 1`,[eventId ?? null])).rows[0]
  return {practice, event:event || null}
}

async function openEvent(db: PoolClient, id: string) {
  const {rows:[event]} = await db.query(`SELECT bank_id,question_count,opens_at,${timing} AS cutoff,finalised_at
    FROM competitions WHERE id=$1 FOR SHARE`,[id])
  const now = await clock(db)
  if (!event || event.finalised_at || now < +event.opens_at || now > +event.cutoff) {
    throw new QuizError(409,'closed')
  }
  return event
}

async function clock(db: PoolClient): Promise<number> {
  return +(await db.query('SELECT clock_timestamp() AS t')).rows[0].t
}

async function start(db: PoolClient, cmd: Start, secret: string) {
  const ranked = cmd.action === 'competition'
  const entry = ranked ? await openEvent(db,cmd.event) : null
  const bank = ranked ? entry.bank_id : (await db.query(
    "SELECT id FROM question_banks WHERE kind='practice' ORDER BY id DESC LIMIT 1 FOR KEY SHARE")).rows[0]?.id
  const total = ranked ? entry.question_count : cmd.count
  const draw = (await db.query('SELECT code FROM questions WHERE bank_id=$1 ORDER BY random() LIMIT $2',
    [bank,total+1])).rows
  if (draw.length <= total) throw new QuizError(409,'short')
  draw.pop()
  const created = (await db.query(`INSERT INTO attempts
    (session_hash,mode,bank_id,question_count,language,competition_id,university,nickname,email)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT DO NOTHING RETURNING id`,
    [secret,cmd.action,bank,total,cmd.language,ranked ? cmd.event : null,ranked ? cmd.university : null,
      ranked ? cmd.nickname : null,ranked ? cmd.email : null])).rows[0]
  if (!created) throw new QuizError(409,'duplicateEntry')
  await db.query(`INSERT INTO attempt_questions(attempt_id,bank_id,question_code,position,option_order)
    SELECT $1,$2,code,position,options FROM unnest($3::text[],$4::text[]) WITH ORDINALITY AS draw(code,options,position)`,
    [created.id,bank,draw.map(r=>r.code),draw.map(shuffle)])
}

export async function personalPlace(db: PoolClient, id: string) {
  return (await db.query(`SELECT s.place AS rank,
    (SELECT count(*)::int FROM competition_standings b WHERE b.competition_id=s.competition_id AND b.board=s.board) AS players,
    s.board,a.nickname_hidden AS "hidden"
    FROM competition_standings s JOIN attempts a ON a.id=s.attempt_id WHERE s.attempt_id=$1`,[id])).rows[0]
}

const reviewSeconds = 90

async function result(db: PoolClient,id:string) {
  const {rows:[row]} = await db.query(`SELECT r.mode,r.points,r.correct,r.question_count AS total,r.nickname,r.university,
    r.competition_id AS event,c.finalised_at IS NOT NULL AS final,a.nickname_hidden AS hidden,
    CASE WHEN a.mode='competition' AND (c.finalised_at IS NULL OR c.closes_at>clock_timestamp()) THEN 'locked'
         WHEN a.review_started_at IS NULL THEN 'available'
         WHEN clock_timestamp()>=a.review_started_at+make_interval(secs=>$2) THEN 'expired'
         ELSE 'open' END AS "reviewState"
    FROM quiz_results r JOIN attempts a ON a.id=r.attempt_id
    LEFT JOIN competitions c ON c.id=r.competition_id WHERE r.attempt_id=$1`,[id,reviewSeconds])
  if (row.mode !== 'competition') return row
  const place = row.correct ? await personalPlace(db,id) : null
  return {...row,...place}
}

async function startReview(db:PoolClient,id:string,language:string) {
  const {rows:[window]} = await db.query(`UPDATE attempts a
    SET review_started_at=coalesce(a.review_started_at,clock_timestamp())
    WHERE a.id=$1 AND a.finished_at IS NOT NULL AND (
      a.mode='practice' OR EXISTS (SELECT 1 FROM competitions c
        WHERE c.id=a.competition_id AND c.closes_at<=clock_timestamp() AND c.finalised_at IS NOT NULL))
    RETURNING review_started_at+make_interval(secs=>$2) AS expires_at`,[id,reviewSeconds])
  if (!window) throw new QuizError(409,'reviewLocked')
  const expiry = +window.expires_at
  if (expiry<=await clock(db)) throw new QuizError(410,'reviewExpired')
  const {rows:items} = await db.query(`SELECT q.translations -> $2::text ->> 'prompt' AS prompt,
    (q.translations -> $2::text -> 'options') ->> (ascii(q.correct_option)-65) AS correct,
    CASE WHEN a.selected_option IS NOT NULL
      THEN (q.translations -> $2::text -> 'options') ->> (ascii(a.selected_option)-65) END AS selected,
    q.translations -> $2::text ->> 'explanation' AS explanation
    FROM attempt_questions a JOIN questions q ON (q.bank_id,q.code)=(a.bank_id,a.question_code)
    WHERE a.attempt_id=$1 ORDER BY a.position`,[id,language])
  const remainingMs = expiry-await clock(db)
  if (remainingMs<=0) throw new QuizError(410,'reviewExpired')
  return {items,remainingMs}
}

export function quiz(cmd: Command) {
  return transaction(async db => {
    if (cmd.action === 'config') return config(db,cmd.event)
    const secret = hash(cmd.token)
    // Serialize duplicate starts for the same session token.
    await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[secret])
    if (cmd.action === 'practice' || cmd.action === 'competition') {
      const existing = await db.query('SELECT id FROM attempts WHERE session_hash=$1',[secret])
      if (!existing.rowCount) await start(db,cmd,secret)
    }
    const a = (await db.query(`SELECT a.id,a.mode,a.question_count,a.finished_at,a.language,c.closes_at,c.finalised_at
      FROM attempts a LEFT JOIN competitions c ON c.id=a.competition_id
      WHERE a.session_hash=$1 FOR UPDATE OF a`,[secret])).rows[0]
    if (!a) throw new QuizError(404,'expired')
    if (cmd.action==='review') return startReview(db,a.id,cmd.language)
    if (a.language!==cmd.language) {
      await db.query('UPDATE attempts SET language=$2 WHERE id=$1',[a.id,cmd.language])
    }
    if (a.finished_at) return result(db,a.id)
    return advance(db,a,cmd)
  })
}

export type Attempt = {id:string, mode:string, question_count:number, closes_at:Date|null, finalised_at:Date|null}
type Play = Exclude<Command,{action:'config'|'review'}>

// Browser requests and disconnected attempts use exactly the same deadline logic.
export async function advance(db: PoolClient, a: Attempt, cmd?: Play) {
  const now = await clock(db)
  const stop = a.closes_at ? Math.min(+a.closes_at, a.finalised_at ? +a.finalised_at : Infinity) : Infinity
  const queue = (await db.query(`SELECT position,issued_at,option_order FROM attempt_questions
    WHERE attempt_id=$1 AND answered_at IS NULL ORDER BY position`,[a.id])).rows
  // If the browser slept, advance from the previous deadline, never from reload time.
  let issued = queue[0]?.issued_at ? +queue[0].issued_at : now
  for (const q of queue) {
    const deadline = Math.min(issued + limit,stop)
    const expired = now >= deadline
    const selected = !expired && cmd?.action === 'answer' && cmd.position === q.position && q.issued_at
      ? q.option_order[cmd.choice] : null
    if (!expired && !selected) {
      if (!q.issued_at) await db.query(`UPDATE attempt_questions SET issued_at=$3
        WHERE attempt_id=$1 AND position=$2`,[a.id,q.position,new Date(issued)])
      if (!cmd) return
      const { content } = (await db.query(`SELECT q.translations -> $3::text AS content
        FROM attempt_questions aq JOIN questions q ON (aq.bank_id,aq.question_code)=(q.bank_id,q.code)
        WHERE aq.attempt_id=$1 AND aq.position=$2`,[a.id,q.position,cmd.language])).rows[0]
      return { mode:a.mode,total:a.question_count,position:q.position,prompt:content.prompt,
        options:[...q.option_order].map(k => content.options['ABCD'.indexOf(k)]),
        remainingMs:Math.max(0,deadline - await clock(db)) }
    }
    const ended = expired ? deadline : now
    const elapsed = Math.max(0,ended-issued)
    const correct = selected && (await db.query(`SELECT q.correct_option=$3 AS ok
      FROM attempt_questions aq JOIN questions q ON (aq.bank_id,aq.question_code)=(q.bank_id,q.code)
      WHERE aq.attempt_id=$1 AND aq.position=$2`,[a.id,q.position,selected])).rows[0].ok
    await db.query(`UPDATE attempt_questions SET issued_at=$3,answered_at=$4,selected_option=$5,points=$6,elapsed_ms=$7
      WHERE attempt_id=$1 AND position=$2 AND answered_at IS NULL`,
      [a.id,q.position,new Date(Math.min(issued,ended)),new Date(ended),selected,points(!!correct,elapsed),elapsed])
    issued = ended
  }
  await db.query('UPDATE attempts SET finished_at=$2 WHERE id=$1',[a.id,new Date(issued)])
  if (cmd) return result(db,a.id)
}

// Only process runs whose remaining questions have all expired. A reconnect
// before that point advances to the live question through the same function.
export async function finishExpired() {
  await transaction(async db => {
    const due = await db.query<Attempt>(`SELECT a.id,a.mode,a.question_count,c.closes_at,c.finalised_at
      FROM attempts a JOIN attempt_questions q ON q.attempt_id=a.id
      LEFT JOIN competitions c ON c.id=a.competition_id
      WHERE a.session_hash IS NOT NULL AND a.finished_at IS NULL
        AND q.issued_at IS NOT NULL AND q.answered_at IS NULL
        AND (q.issued_at + (a.question_count - q.position + 1) * interval '20 seconds' <= now()
          OR c.closes_at <= now() OR c.finalised_at IS NOT NULL)
      ORDER BY q.issued_at LIMIT 20 FOR UPDATE OF a SKIP LOCKED`)
    for (const a of due.rows) await advance(db,a)
  })
}
