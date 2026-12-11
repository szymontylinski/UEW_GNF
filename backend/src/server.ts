import express, { type ErrorRequestHandler } from 'express'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { z } from 'zod'
import { siteServices } from './site-services.js'
import { organiser } from './organiser.js'
import { closeStandings, finishCompetitions, personalSnapshot, refreshStandings, standings, subscribe } from './standings.js'
import { finishExpired, quiz, quizSchema, QuizError } from './quiz.js'
import { pool } from './db.js'
import { preview, requestSchema, PreviewError } from './preview.js'

const app = express()
app.disable('x-powered-by')
app.use('/api', (_req, res, next) => {
  res.set('Cache-Control', 'no-store')
  next()
})
app.use('/api/organiser', organiser)
app.use(express.json({ limit: '12kb' }))
app.use('/api',siteServices)

// Configure only a header overwritten by the hosting provider at the edge.
// Never store visitor IP addresses or use this preference to assign a campus.
app.get('/api/locale', (req, res) => {
  const header = process.env.COUNTRY_HEADER?.trim()
  const country = (process.env.LOCAL_COUNTRY || (header && req.get(header)) || '').trim().toUpperCase()
  const known = /^[A-Z]{2}$/.test(country) && !['XX', 'ZZ'].includes(country)
  res.json({ language: !known ? null : country === 'PL' ? 'pl' : country === 'NL' ? 'nl' : 'en' })
})

app.get('/api/health', async (_req, res) => {
  const { rows } = await pool.query(`
    SELECT count(*)::int AS count FROM questions
    WHERE bank_id = (SELECT id FROM question_banks WHERE kind = 'test' ORDER BY id DESC LIMIT 1)`)
  res.json({ database: 'connected', testQuestions: rows[0].count })
})

app.post('/api/quiz', async (req, res) => {
  const command = quizSchema.safeParse(req.body)
  if (!command.success) { res.status(400).json({error:'invalidEntry'}); return }
  res.json(await quiz(command.data))
})

app.get('/api/standings', async (req,res) => {
  const event = z.uuid().optional().safeParse(req.query.event)
  if (!event.success) { res.sendStatus(400); return }
  res.json(await standings(event.data ?? null))
})
app.get('/api/standings/stream', (req,res) => {
  const event = z.uuid().optional().safeParse(req.query.event)
  if (!event.success) { res.sendStatus(400); return }
  subscribe(req,res,event.data ?? null)
})
app.post('/api/standings/mine', async (req,res) => {
  const entry = z.object({token:z.uuid(),event:z.uuid()}).safeParse(req.body)
  if (!entry.success) { res.sendStatus(400); return }
  res.json(await personalSnapshot(entry.data.token,entry.data.event))
})

app.post('/api/preview', async (req, res) => {
  const parsed = requestSchema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid question count, language or choice.' })
    return
  }
  res.json(await preview(parsed.data))
})
app.use('/api', (_req, res) => { res.status(404).json({ error: 'Unknown endpoint.' }) })

const frontend = fileURLToPath(new URL('../../frontend/dist/', import.meta.url))
app.use(express.static(frontend))
app.get('/{*path}', (req, res, next) => {
  if (!req.accepts('html') || req.path.includes('.')) return next()
  if (!/^\/(about|event|quiz|rules|contact|leaderboard|organiser|screen)?\/?$/i.test(req.path)) res.status(404)
  res.sendFile(join(frontend, 'index.html'))
})

const errors: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof PreviewError || err instanceof QuizError) {
    res.status(err.status).json({ error: err.message })
  } else if (err.status === 400 || err.status === 413) {
    res.status(err.status).json({ error: 'Invalid request body.' })
  } else {
    console.error('API failure', err.code ?? err.name)
    res.status(503).json({ error: 'Check the database connection and run npm run db:setup.' })
  }
}
app.use(errors)
const port = Number(process.env.PORT || 3001)
const host = process.env.HOST || '127.0.0.1'
const server = app.listen(port, host, () => console.log('Quiz API listening at http://' + host + ':' + port))
let sweeping = false
const sweep = setInterval(async () => {
  if (sweeping) return
  sweeping = true
  try { await finishCompetitions(); await finishExpired() }
  catch { console.error('Could not finish expired rounds. Check the database and migrations.') }
  finally { sweeping = false }
}, 5000)
sweep.unref()
const live = setInterval(() => { void refreshStandings() },1000)
live.unref()
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    clearInterval(sweep)
    clearInterval(live)
    closeStandings()
    server.close(() => { void pool.end() })
  })
}
