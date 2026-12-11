import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { Router, json } from 'express'
import { z } from 'zod'
import { pool, transaction } from './db.js'
import { hasPendingDelivery, notifyWinner, winnerMailEnabled } from './mail.js'
import { bankKinds, readBank, readDraft, saveBank } from './question-bank.js'

export const organiser = Router()
const sessions = new Map<string,number>()
const hash = (value: string) => createHash('sha256').update(value).digest()
const secret = process.env.ORGANISER_SECRET
let failures = 0
let windowEnds = 0
const uuid = z.uuid()
const board = z.enum(['combined','UEW','Saxion'])

organiser.post('/login', json({limit:'4kb'}), (req,res) => {
  if (!secret) {
    res.status(503).json({error:'Set ORGANISER_SECRET in .env and restart the API.'})
    return
  }
  const now = Date.now()
  if (now >= windowEnds) { failures = 0; windowEnds = now + 60_000 }
  if (failures >= 10) { res.status(429).json({error:'Try again in one minute.'}); return }
  if (typeof req.body?.secret !== 'string' || !timingSafeEqual(hash(secret),hash(req.body.secret))) {
    failures++
    res.status(401).json({error:'The organiser key is incorrect.'})
    return
  }
  for (const [id,expiry] of sessions) if (expiry <= now) sessions.delete(id)
  if (sessions.size >= 100) sessions.delete(sessions.keys().next().value!)
  const id = randomBytes(32).toString('hex')
  sessions.set(id,now + 8*60*60*1000)
  res.json({token:id})
})

organiser.use((req,res,next) => {
  const token = req.get('authorization')?.replace(/^Bearer /,'') ?? ''
  if ((sessions.get(token) ?? 0) <= Date.now()) {
    sessions.delete(token)
    res.status(401).json({error:'Sign in again.'})
    return
  }
  next()
})
organiser.post('/logout',(req,res) => {
  sessions.delete(req.get('authorization')!.replace(/^Bearer /,''))
  res.sendStatus(204)
})
organiser.use(json({limit:'768kb'}))

organiser.get('/dashboard', async (_req,res) => {
  const events = await pool.query(`SELECT c.id,c.name,c.bank_id,c.question_count,c.ranking_mode,c.prize_places,
    c.opens_at,c.closes_at,c.time_zone,c.finalised_at,c.is_demo, c.opens_at<=now() AS locked,
    (SELECT count(*)::int FROM attempts a WHERE a.competition_id=c.id AND a.finished_at IS NULL) AS in_progress,
    (SELECT count(*)::int FROM competition_standings s WHERE s.competition_id=c.id) AS ranked
    FROM competitions c ORDER BY c.opens_at DESC`)
  const banks = await pool.query(`SELECT b.id,b.kind,b.is_demo,count(q.code)::int AS size FROM question_banks b
    LEFT JOIN questions q ON q.bank_id=b.id GROUP BY b.id ORDER BY b.id DESC`)
  res.json({events:events.rows,banks:banks.rows,winnerMailEnabled})
})

const settings = z.object({
  id:uuid.optional(), name:z.string().trim().min(1).max(100), bank:z.int().positive(),
  count:z.int().min(20).max(30), prizes:z.int().min(1).max(100),
  mode:z.enum(['combined','university']), zone:z.string().trim().min(1).max(65),
  start:z.iso.datetime({offset:true}), end:z.iso.datetime({offset:true})
})
organiser.post('/settings', async (req,res) => {
  const parsed = settings.safeParse(req.body)
  if (!parsed.success) { res.status(400).json({error:'Check the bank, numbers and dates. Dates need an explicit UTC offset.'}); return }
  const c = parsed.data
  try { new Intl.DateTimeFormat('en',{timeZone:c.zone}) } catch {
    res.status(400).json({error:'Use an IANA time zone such as Europe/Warsaw.'}); return
  }
  if (Date.parse(c.end)-Date.parse(c.start) <= (c.count*20+60)*1000) {
    res.status(400).json({error:'Allow more than 20 seconds per question plus one minute between opening and closing.'}); return
  }
  const id = await transaction(async db => {
    await db.query('SELECT pg_advisory_xact_lock(17012029)')
    const {rows:[bank]} = await db.query(`SELECT count(q.code)::int AS size FROM question_banks b
      LEFT JOIN questions q ON q.bank_id=b.id WHERE b.id=$1 AND b.kind='competition' AND NOT b.is_demo GROUP BY b.id`,[c.bank])
    if (!bank || bank.size <= c.count) return null
    if (Date.parse(c.start)<=+(await db.query('SELECT clock_timestamp() AS t')).rows[0].t) return null
    const overlapping = await db.query(`SELECT 1 FROM competitions WHERE NOT is_demo AND id IS DISTINCT FROM $1::uuid
      AND opens_at<$3 AND closes_at>$2 LIMIT 1`,[c.id,c.start,c.end])
    if (overlapping.rowCount) return null
    const values = [c.name,c.bank,c.count,c.mode,c.prizes,c.start,c.end,c.zone]
    if (!c.id) return (await db.query(`INSERT INTO competitions
      (name,bank_id,question_count,ranking_mode,prize_places,opens_at,closes_at,time_zone)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,values)).rows[0].id
    const updated = await db.query(`UPDATE competitions SET name=$1,bank_id=$2,question_count=$3,ranking_mode=$4,
      prize_places=$5,opens_at=$6,closes_at=$7,time_zone=$8
      WHERE id=$9 AND opens_at>clock_timestamp() AND finalised_at IS NULL AND NOT is_demo RETURNING id`,[...values,c.id])
    return updated.rows[0]?.id
  })
  if (!id) { res.status(409).json({error:'Use a future, non-overlapping window and an official bank with more questions than the draw. Settings lock at opening.'}); return }
  res.json({id})
})

organiser.post('/import', async (req,res) => {
  const parsed = z.object({bank:bankKinds,csv:z.string().min(1).max(500_000),commit:z.boolean()}).safeParse(req.body)
  if (!parsed.success) { res.status(400).json({error:'Select a UTF-8 CSV and a bank type.'}); return }
  const {bank,csv,commit} = parsed.data
  let questions
  try { questions = readBank(csv,bank) } catch (error) {
    res.status(400).json({error:(error as Error).message.slice(0,6000)}); return
  }
  const output = commit ? await saveBank(bank,questions) : null
  res.json({size:questions.length,...output})
})

organiser.get('/banks/:id', async (req,res) => {
  const id = Number(req.params.id)
  if (!Number.isSafeInteger(id) || id<1) { res.sendStatus(400); return }
  // Fetch metadata with the rows in a single snapshot.
  const {rows:[data]} = await pool.query(`SELECT b.id,b.kind,b.is_demo,
    (SELECT coalesce(json_agg(record ORDER BY record.code),'[]'::json) FROM (
      SELECT code,topic,translations,correct_option AS correct FROM questions WHERE bank_id=b.id
    ) record) AS questions
    FROM question_banks b WHERE b.id=$1`,[id])
  if (!data) { res.status(404).json({error:'This bank no longer exists.'}); return }
  res.json(data)
})

organiser.post('/banks/:id', async (req,res) => {
  const id = Number(req.params.id)
  if (!Number.isSafeInteger(id) || id<1) { res.sendStatus(400); return }
  const {rows:[bank]} = await pool.query('SELECT kind,is_demo FROM question_banks WHERE id=$1',[id])
  if (!bank) { res.status(404).json({error:'This bank no longer exists.'}); return }
  let questions
  try { questions = readDraft(req.body?.questions,bank.kind) } catch (error) {
    res.status(400).json({error:(error as Error).message}); return
  }
  const result = await saveBank(bank.kind,questions,bank.is_demo)
  res.json({...result,size:questions.length})
})

organiser.get('/results/:id', async (req,res) => {
  if (!uuid.safeParse(req.params.id).success) { res.sendStatus(400); return }
  const {rows} = await pool.query(`SELECT s.attempt_id,s.place,s.peers,s.points,s.board,s.university,
    a.nickname,a.nickname_hidden AS hidden,w.place AS prize,p.note AS draw_note,
    CASE WHEN w.notified_at IS NOT NULL THEN 'accepted'
      WHEN m.status='sending' AND m.updated_at<=now()-interval '1 minute' THEN 'uncertain'
      ELSE m.status END AS mail_status,
    m.provider_request,m.provider_email,
    (c.finalised_at IS NOT NULL AND s.place<=c.prize_places AND s.place+s.peers-1>c.prize_places
      AND p.resolved_at IS NULL) AS pending, least(c.prize_places-s.place+1,
      count(*) OVER (PARTITION BY s.board,s.place))::int AS slots
    FROM competition_standings s JOIN competitions c ON c.id=s.competition_id
    JOIN attempts a ON a.id=s.attempt_id
    LEFT JOIN winners w ON w.competition_id=s.competition_id AND w.attempt_id=s.attempt_id
    LEFT JOIN winner_mail m ON m.competition_id=w.competition_id AND m.attempt_id=w.attempt_id
    LEFT JOIN prize_draws p ON p.competition_id=s.competition_id AND p.board=s.board AND p.place=s.place
    WHERE s.competition_id=$1 ORDER BY s.board,s.place,s.attempt_id`,[req.params.id])
  res.json(rows)
})

organiser.get('/participants/:id', async (req,res) => {
  if (!uuid.safeParse(req.params.id).success) { res.sendStatus(400); return }
  const {rows} = await pool.query(`SELECT id,nickname,university,finished_at FROM attempts
    WHERE competition_id=$1 ORDER BY started_at DESC`,[req.params.id])
  res.json(rows)
})

organiser.post('/nickname',async (req,res) => {
  const parsed = z.object({attempt:uuid,hidden:z.boolean()}).safeParse(req.body)
  if (!parsed.success) { res.sendStatus(400); return }
  const {attempt,hidden} = parsed.data
  const change = await pool.query("UPDATE attempts SET nickname_hidden=$2 WHERE id=$1 AND mode='competition'",[attempt,hidden])
  res.sendStatus(change.rowCount ? 204 : 404)
})

organiser.post('/draw',async (req,res) => {
  const parsed = z.object({event:uuid,board,place:z.int().positive(),winners:z.array(uuid).min(1).max(100),
    note:z.string().trim().min(8).max(1000)}).safeParse(req.body)
  if (!parsed.success) { res.status(400).json({error:'Select the winners in draw order and document the draw.'}); return }
  const d = parsed.data
  const saved = await transaction(async db => {
    const {rows:[event]} = await db.query('SELECT prize_places FROM competitions WHERE id=$1 AND finalised_at IS NOT NULL FOR UPDATE',[d.event])
    if (!event) return false
    const {rows} = await db.query(`SELECT attempt_id,peers FROM final_standings WHERE competition_id=$1 AND board=$2 AND place=$3`,
      [d.event,d.board,d.place])
    const remaining = event.prize_places-d.place+1
    const slots = Math.min(remaining,rows.length)
    if (slots<1 || rows[0].peers<=remaining || new Set(d.winners).size!==slots || d.winners.length!==slots ||
      d.winners.some(id=>!rows.some(r=>r.attempt_id===id))) return false
    const draw = await db.query(`INSERT INTO prize_draws(competition_id,board,place,note)
      VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING competition_id`,[d.event,d.board,d.place,d.note])
    if (!draw.rowCount) return false
    await db.query(`INSERT INTO winners(competition_id,attempt_id,place)
      SELECT $1,id,$3+seq-1 FROM unnest($2::uuid[]) WITH ORDINALITY AS picked(id,seq)`,[d.event,d.winners,d.place])
    return true
  })
  if (!saved) { res.status(409).json({error:'The selection does not match the outstanding prize places, or this draw is already recorded.'}); return }
  res.sendStatus(204)
})

organiser.post('/winner-mail',async (req,res) => {
  const match = z.object({event:uuid,attempt:uuid}).safeParse(req.body)
  if (!match.success) { res.sendStatus(400); return }
  if (!winnerMailEnabled) { res.status(503).json({error:'Configure the mail service first.'}); return }
  const status = await notifyWinner(match.data.event,match.data.attempt)
  if (!status) {
    res.status(409).json({error:'Message unavailable. Only confirmed winners of closed competitions can be notified once.'})
    return
  }
  res.json({status})
})

const removal = z.discriminatedUnion('type',[
  z.object({type:z.literal('bank'),id:z.int().positive()}),
  z.object({type:z.enum(['competition','attempt']),id:uuid})
])
organiser.post('/remove',async (req,res) => {
  const match = removal.safeParse(req.body)
  if (!match.success) { res.sendStatus(400); return }
  const target = match.data
  const outcome = await transaction(async db => {
    if (target.type==='bank') {
      const bank = await db.query('SELECT id FROM question_banks WHERE id=$1 FOR UPDATE',[target.id])
      if (!bank.rowCount) return 'missing'
      const active = await db.query(`SELECT 1 FROM competitions WHERE bank_id=$1
        UNION ALL SELECT 1 FROM attempts WHERE bank_id=$1 LIMIT 1`,[target.id])
      if (active.rowCount) return 'referenced'
      await db.query('DELETE FROM questions WHERE bank_id=$1',[target.id])
      await db.query('DELETE FROM question_banks WHERE id=$1',[target.id])
      return 'done'
    }
    const event = target.type==='competition' ? target.id : (await db.query(
      'SELECT competition_id FROM attempts WHERE id=$1',[target.id])).rows[0]?.competition_id
    if (!event) return 'missing'
    const competition = await db.query('SELECT id FROM competitions WHERE id=$1 FOR UPDATE',[event])
    if (!competition.rowCount) return 'missing'
    const sending = await hasPendingDelivery(db,event,target.type==='attempt' ? target.id : undefined)
    if (sending) return 'sending'
    if (target.type==='attempt') {
      const removed = await db.query('DELETE FROM attempts WHERE id=$1 AND competition_id=$2',[target.id,event])
      return removed.rowCount ? 'done' : 'missing'
    }
    await db.query('DELETE FROM attempts WHERE competition_id=$1',[event])
    await db.query('DELETE FROM prize_draws WHERE competition_id=$1',[event])
    await db.query('DELETE FROM competitions WHERE id=$1',[event])
    return 'done'
  })
  if (outcome==='missing') { res.status(404).json({error:'This item no longer exists.'}); return }
  if (outcome==='referenced') { res.status(409).json({error:'This bank is linked to a competition or an attempt.'}); return }
  if (outcome==='sending') { res.status(409).json({error:'A winner notification is being sent. Try again shortly.'}); return }
  res.sendStatus(204)
})
