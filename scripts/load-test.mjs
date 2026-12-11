import { randomInt, randomUUID } from 'node:crypto'
import { performance } from 'node:perf_hooks'
import { setTimeout as sleep } from 'node:timers/promises'
import pg from 'pg'

const base = new URL(process.env.GNF_LOAD_URL || 'http://127.0.0.1:3001')
const database = new URL(process.env.DATABASE_URL || 'postgresql://gnf:gnf_local@127.0.0.1:55432/gnf')
const local = new Set(['localhost', '127.0.0.1', '[::1]'])
if (!local.has(base.hostname) || !local.has(database.hostname)) {
  throw new Error('Use a local app and an isolated local demo database.')
}
const players = Number(process.env.GNF_LOAD_PLAYERS || 100)
const seconds = Number(process.env.GNF_LOAD_SECONDS || 600)
const viewers = Number(process.env.GNF_LOAD_VIEWERS || 12)
if (!Number.isInteger(players) || players<1 || players>100 ||
  !Number.isInteger(seconds) || seconds<10 || seconds>600 ||
  !Number.isInteger(viewers) || viewers<1 || viewers>24) {
  throw new Error('Use 1–100 players, 10–600 seconds and 1–24 viewers.')
}
const pool = new pg.Pool({connectionString:database.href,max:1})
const prefix = 'load'+randomUUID().slice(0,8)
const times = []
let requestErrors = 0
let serverErrors = 0
let completed = 0
let lastToken
const streams = []
const jsonHeaders = {'Content-Type':'application/json'}

async function request(path,data,{measure=false}={}) {
  const started = performance.now()
  try {
    const response = await fetch(new URL(path,base),{
      method:data ? 'POST' : 'GET',headers:jsonHeaders,body:data ? JSON.stringify(data) : undefined,
      signal:AbortSignal.timeout(6000)
    })
    if (!response.ok) {
      if (measure && response.status>=500) serverErrors++
      throw new Error(path+' returned '+response.status)
    }
    return await response.json()
  } catch (error) {
    if (measure) requestErrors++
    if (requestErrors<5) console.error(error.message)
    throw error
  } finally { if (measure) times.push(performance.now()-started) }
}

function listen(event) {
  const controller = new AbortController()
  const arrivals = []
  let latest
  let fault
  const stop = setTimeout(()=>controller.abort(),(seconds+35)*1000)
  async function read() {
    try {
      const response = await fetch(new URL('/api/standings/stream?event='+event,base),{signal:controller.signal})
      if (!response.ok || !response.body) throw new Error('SSE HTTP '+response.status)
      let buffer = ''
      for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
        buffer += chunk
        let split
        while ((split=buffer.indexOf('\n\n'))!==-1) {
          const message = buffer.slice(0,split)
          buffer = buffer.slice(split+2)
          const line = message.split('\n').find(entry=>entry.startsWith('data: '))
          if (!line) continue
          latest = JSON.parse(line.slice(6))
          const total = latest?.entries[0]?.total ?? 0
          const time = Date.now()
          for (let count=arrivals.length;count<=total;count++) arrivals[count]=time
        }
      }
      if (!controller.signal.aborted) fault = 'SSE ended unexpectedly'
    } catch (error) {
      if (!controller.signal.aborted) fault = error.message
    } finally { clearTimeout(stop) }
  }
  const done = read()
  const stream = {arrivals, done, close:()=>controller.abort(), snapshot:()=>latest, fault:()=>fault}
  streams.push(stream)
  return stream
}

async function until(test,description,timeout=5000) {
  const cutoff = performance.now()+timeout
  while (!test()) {
    if (performance.now()>=cutoff) throw new Error(description)
    await sleep(50)
  }
}

async function play(index,event,deadline) {
  await sleep(randomInt(100,950))
  let attempt = 0
  while (performance.now()<deadline) {
    const token = randomUUID()
    const nickname = prefix+'_'+index+'_'+attempt++
    const send = data => request('/api/quiz',{token,language:'en',...data},{measure:true})
    try {
      let state = await send({action:'competition',event,nickname,email:nickname+'@example.com',
        university:index%2 ? 'UEW' : 'Saxion',accepted:true})
      while ('position' in state && performance.now()<deadline) {
        await sleep(Math.min(randomInt(2700,4300),Math.max(0,deadline-performance.now())))
        if (performance.now()>=deadline) break
        state = await send({action:'answer',position:state.position,choice:randomInt(4)})
      }
      if ('correct' in state) {
        completed++
        if (state.correct>0) lastToken=token
      }
    } catch {
      await sleep(750)
    }
  }
}

function percentile(values,fraction) {
  if (values.length===0) return null
  const sorted = [...values].sort((a,b)=>a-b)
  return Math.round(sorted[Math.ceil(sorted.length*fraction)-1]*10)/10
}

async function run() {
  const config = await request('/api/quiz',{action:'config'})
  const event = config.event
  if (!event?.demo || !event.eligible) throw new Error('Start the local demo with npm run db:demo.')
  const {rows:[match]} = await pool.query(`SELECT ranking_mode FROM competitions
    WHERE id=$1 AND is_demo AND NOT EXISTS (SELECT 1 FROM attempts WHERE competition_id=$1)`,[event.id])
  if (match?.ranking_mode!=='combined') {
    throw new Error('Run against a fresh combined demo in an isolated database.')
  }
  const observers = Array.from({length:viewers},()=>listen(event.id))
  await until(()=>observers.every(stream=>stream.arrivals.length>0),'Viewers did not connect')
  console.log(`Starting ${players} players and ${viewers} leaderboard viewers for ${seconds}s.`)
  const start = performance.now()
  const progress = setInterval(()=>{
    console.log(`${Math.round((performance.now()-start)/1000)}s · ${times.length} quiz requests · ${completed} completed rounds`)
  },60_000)
  try {
    await Promise.all(Array.from({length:players},(_,index)=>play(index,event.id,start+seconds*1000)))
  } finally { clearInterval(progress) }
  const {rows:results} = await pool.query(`SELECT finished_at FROM quiz_results
    WHERE competition_id=$1 AND correct>0 ORDER BY finished_at,attempt_id`,[event.id])
  if (results.length>0) {
    await until(()=>observers.every(stream=>stream.arrivals[results.length]),
      'Viewers missed one or more recorded results',2500).catch(error=>console.error(error.message))
  }
  observers.forEach(stream=>stream.close())
  await Promise.all(observers.map(stream=>stream.done))
  const fresh = listen(event.id)
  await until(()=>fresh.snapshot(),'Could not reconnect the viewer')
  const board = fresh.snapshot()
  const {rows:top} = await pool.query(`SELECT s.place,s.points,a.nickname FROM competition_standings s
    JOIN attempts a ON a.id=s.attempt_id WHERE s.competition_id=$1
    ORDER BY s.place,s.attempt_id LIMIT 10`,[event.id])
  const restored = (board.entries[0]?.total ?? 0)===results.length &&
    JSON.stringify(board.entries.map(({place,points,nickname})=>[place,points,nickname]))===
    JSON.stringify(top.map(({place,points,nickname})=>[place,points,nickname]))
  let personalRank = false
  if (lastToken) {
    const position = await request('/api/standings/mine',{event:event.id,token:lastToken})
    personalRank = position?.players===results.length && position.board==='combined' && position.rank>=1
  }
  fresh.close()
  const seen = observers.flatMap(stream=>results.map((result,index)=>{
    const at = stream.arrivals[index+1]
    return at==null ? Infinity : Math.max(0,at-(+result.finished_at))
  }))
  const within = seen.filter(value=>value<2000).length
  const withinPct = seen.length ? 100*within/seen.length : 0
  const summary = {
    players, viewers, seconds, requests:times.length, requestErrors, serverErrors,
    quizP95ms:percentile(times,.95), completed, ranked:results.length,
    sseObservations:seen.length, sseP95ms:percentile(seen.filter(Number.isFinite),.95),
    sseWithin2sPct:Math.round(withinPct*1000)/1000,
    restored, personalRank, streamFaults:observers.filter(stream=>stream.fault()).length
  }
  console.log(JSON.stringify(summary,null,2))
  if (times.length===0 || completed===0 || summary.quizP95ms>=1000 ||
      requestErrors/times.length>=.01 || withinPct<95 || !restored || !personalRank || summary.streamFaults) {
    process.exitCode = 1
  }
}

try { await run() }
catch (error) { console.error(error.message); process.exitCode=1 }
finally {
  streams.forEach(stream=>stream.close())
  await Promise.all(streams.map(stream=>stream.done))
  await pool.end()
}
