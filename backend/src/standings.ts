import { createHash } from 'node:crypto'
import type { Request, Response } from 'express'
import { pool, transaction } from './db.js'
import { advance, personalPlace, type Attempt } from './quiz.js'

export async function finishCompetitions() {
  await transaction(async db => {
    const { rows } = await db.query(`SELECT id,closes_at,prize_places FROM competitions
      WHERE finalised_at IS NULL AND closes_at<=clock_timestamp()
      ORDER BY closes_at LIMIT 1 FOR UPDATE SKIP LOCKED`)
    const event = rows[0]
    if (!event) return
    const unfinished = await db.query<Attempt>(`SELECT id,mode,question_count,
      $2::timestamptz AS closes_at,NULL::timestamptz AS finalised_at
      FROM attempts WHERE competition_id=$1 AND finished_at IS NULL ORDER BY id FOR UPDATE`,
      [event.id,event.closes_at])
    for (const attempt of unfinished.rows) await advance(db,attempt)
    await db.query(`INSERT INTO final_standings
      (competition_id,attempt_id,university,board,place,peers,points)
      SELECT competition_id,attempt_id,university,board,place,peers,points
      FROM live_standings WHERE competition_id=$1`,[event.id])
    await db.query(`INSERT INTO winners(competition_id,attempt_id,place)
      SELECT competition_id,attempt_id,
        place + row_number() OVER (PARTITION BY board,place ORDER BY attempt_id) - 1
      FROM final_standings WHERE competition_id=$1 AND place + peers - 1 <= $2`,
      [event.id,event.prize_places])
    await db.query('UPDATE competitions SET finalised_at=clock_timestamp() WHERE id=$1',[event.id])
  })
}

export function personalSnapshot(token: string, event: string) {
  const hash = createHash('sha256').update(token).digest('hex')
  return transaction(async db => {
    const {rows} = await db.query(`SELECT id FROM attempts
      WHERE session_hash=$1 AND competition_id=$2 AND finished_at IS NOT NULL`,[hash,event])
    return rows[0] ? await personalPlace(db,rows[0].id) ?? null : null
  })
}

export async function standings(event: string | null) {
  const { rows } = await pool.query(`WITH event AS (
      SELECT id,name,ranking_mode AS mode,closes_at,finalised_at,is_demo AS demo
      FROM competitions WHERE opens_at<=now() AND ($1::uuid IS NULL OR id=$1)
      ORDER BY is_demo,(closes_at>now()) DESC,opens_at DESC LIMIT 1
    ), ranked AS (
      SELECT s.board,s.place,s.points,CASE WHEN NOT a.nickname_hidden THEN a.nickname END AS nickname,
        left(md5(s.competition_id::text || s.attempt_id::text),16) AS "avatarKey",
        count(*) OVER (PARTITION BY s.board)::int AS total,
        row_number() OVER (PARTITION BY s.board ORDER BY s.place,s.attempt_id) AS row_number
      FROM competition_standings s JOIN event e ON e.id=s.competition_id
      JOIN attempts a ON a.id=s.attempt_id
    ) SELECT id,name,mode,demo,closes_at AS "closesAt",
      CASE WHEN finalised_at IS NOT NULL THEN 'final'
           WHEN closes_at<=now() THEN 'closing' ELSE 'live' END AS state,
      (SELECT coalesce(json_agg(r ORDER BY r.board,r.row_number),'[]'::json)
       FROM (SELECT board,place,points,nickname,"avatarKey",total,row_number FROM ranked WHERE row_number<=10) r) AS entries
    FROM event`,[event])
  return rows[0] ?? null
}

type Listener = {response: Response, last: string | undefined}
const subscribers = new Map<string | null, Set<Listener>>()
let refreshing = false
function send(listener: Listener, value: string) {
  if (listener.last === value) return
  listener.last = value
  if (!listener.response.write('data: '+value+'\n\n')) listener.response.end()
}

export function subscribe(req: Request, response: Response, event: string | null) {
  if (!subscribers.has(event) && subscribers.size >= 24) {
    response.status(503).end()
    return
  }
  response.set({'Content-Type':'text/event-stream','X-Accel-Buffering':'no','Cache-Control':'no-cache, no-transform'})
  response.flushHeaders()
  response.write('retry: 2000\n\n')
  const listener: Listener = {response,last:undefined}
  let group = subscribers.get(event)
  if (!group) { group = new Set(); subscribers.set(event,group) }
  group.add(listener)
  const heartbeat = setInterval(() => {
    if (!response.write(': heartbeat\n\n')) response.end()
  },15000)
  response.on('close', () => {
    clearInterval(heartbeat)
    group.delete(listener)
    if (!group.size) subscribers.delete(event)
  })
}

export async function refreshStandings() {
  if (refreshing) return
  refreshing = true
  try {
    await Promise.all([...subscribers].map(async ([event,listeners]) => {
      try {
        const payload = JSON.stringify(await standings(event))
        for (const listener of listeners) send(listener,payload)
      } catch {
        for (const listener of listeners) listener.response.end()
      }
    }))
  } finally { refreshing = false }
}

export function closeStandings() {
  for (const listeners of subscribers.values()) for (const listener of listeners) listener.response.end()
}
