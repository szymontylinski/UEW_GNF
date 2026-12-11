import { createHmac, randomBytes } from 'node:crypto'
import { Router } from 'express'
import { z } from 'zod'
import { contactEnabled, contactMail, contactSchema } from './mail.js'

export const siteServices = Router()
const controller = process.env.PRIVACY_CONTROLLER?.trim() || null
const address = z.email().safeParse(process.env.PRIVACY_EMAIL?.trim())
const url = z.url({protocol:/^https$/}).safeParse(process.env.PRIVACY_NOTICE_URL?.trim())
const operations = {
  qr_visit:'/quiz', quiz_start:'/quiz', quiz_complete:'/quiz', leaderboard_view:'/leaderboard'
}
const metric = z.enum(['qr_visit','quiz_start','quiz_complete','leaderboard_view'])
const umami = z.url({protocol:/^https$/}).safeParse(process.env.UMAMI_API_URL?.trim())
const website = z.uuid().safeParse(process.env.UMAMI_WEBSITE_ID?.trim())
const hostname = process.env.UMAMI_SITE_HOST?.trim()
const analyticsEnabled = umami.success && website.success && !!hostname && /^[a-z0-9.-]+$/i.test(hostname)

siteServices.get('/site', (_req,res) => {
  res.json({contactEnabled, analyticsEnabled, controller,
    privacyEmail:address.success ? address.data : null, privacyUrl:url.success ? url.data : null})
})

const secret = randomBytes(32)
const windows = new Map<string,{count:number,until:number}>()

function contactAllowed(ip:string) {
  const key = createHmac('sha256',secret).update(ip).digest('hex')
  const now = Date.now()
  for (const [id,window] of windows) if (window.until<=now) windows.delete(id)
  const open = windows.get(key)
  if (open) {
    if (open.count>=5) return false
    open.count++
    return true
  }
  if (windows.size>=1000) return false
  windows.set(key,{count:1,until:now+60_000})
  return true
}

siteServices.post('/contact',async (req,res) => {
  if (!contactEnabled) { res.status(503).json({error:'contactUnavailable'}); return }
  const input = contactSchema.safeParse(req.body)
  if (!input.success) { res.status(400).json({error:'contactInvalid'}); return }
  if (!contactAllowed(req.ip ?? 'unknown')) { res.status(429).json({error:'contactWait'}); return }
  const status = (await contactMail(input.data)).status
  if (status==='accepted') res.sendStatus(204)
  else res.status(502).json({error:status==='failed' ? 'contactFailed' : 'contactUncertain'})
})

siteServices.post('/metrics',async (req,res) => {
  const input = z.object({event:metric}).strict().safeParse(req.body)
  if (!input.success) { res.sendStatus(400); return }
  if (!analyticsEnabled) { res.sendStatus(204); return }
  try {
    await fetch(umami.data!,{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(4000),
      headers:{
        'Content-Type':'application/json',
        'User-Agent':'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36'
      },
      body:JSON.stringify({type:'event',payload:{
        website:website.data,hostname,screen:'1920x1080',language:'en',url:operations[input.data.event],
        referrer:'',title:'Give Nature a Future',name:input.data.event
      }})
    })
  } catch { /* Optional analytics never block campaign actions. */ }
  res.sendStatus(204)
})
