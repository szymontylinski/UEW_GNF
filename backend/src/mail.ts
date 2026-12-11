import { z } from 'zod'
import type { PoolClient } from 'pg'
import { transaction } from './db.js'

const apiKey = process.env.SMTP2GO_API_KEY?.trim()
const address = (value: string | undefined) => {
  const match = z.email().safeParse(value?.trim())
  return match.success ? match.data : undefined
}
const sender = address(process.env.MAIL_FROM)
const contactAddress = address(process.env.CONTACT_TO)
export const winnerMailEnabled = !!(apiKey && sender)
export const contactEnabled = winnerMailEnabled && !!contactAddress

type Mail = {recipient:string, subject:string, message:string, replyTo?:string}
type Delivery = {status:'accepted'|'failed'|'uncertain', request?:string, email?:string}
const responseId = (id:unknown) => typeof id==='string' && /^[a-z\d-]{1,120}$/i.test(id) ? id : undefined

async function sendMail(mail:Mail):Promise<Delivery> {
  try {
    const response = await fetch('https://eu-api.smtp2go.com/v3/email/send',{
      method:'POST', redirect:'error', signal:AbortSignal.timeout(10000),
      headers:{'Content-Type':'application/json','X-Smtp2go-Api-Key':apiKey!},
      body:JSON.stringify({
        sender, to:[mail.recipient], subject:mail.subject, text_body:mail.message,
        custom_headers:mail.replyTo ? [{header:'Reply-To',value:mail.replyTo}] : undefined
      })
    })
    const payload = await response.json().catch(()=>({}))
    const request = responseId(payload?.request_id)
    const result = payload?.data ?? payload?.email_response
    if (response.ok && result?.succeeded===1 && result?.failed===0) {
      return {status:'accepted',request,email:responseId(result.email_id)}
    }
    const rejected = result?.succeeded===0 && result?.failed===1
    if (rejected || [400,401,403,422,429].includes(response.status)) return {status:'failed',request}
    return {status:'uncertain',request}
  } catch {
    return {status:'uncertain'}
  }
}

export const contactSchema = z.object({
  email:z.string().trim().max(254).pipe(z.email()), message:z.string().trim().min(1).max(2000),
  extra:z.literal('').optional()
})
export function contactMail(data:z.infer<typeof contactSchema>) {
  return sendMail({recipient:contactAddress!,subject:'Give Nature a Future · Contact',
    message:'Reply address: '+data.email+'\n\n'+data.message,replyTo:data.email})
}

const winnerText = {
  en: {
    subject:'Give Nature a Future · Prize notification',
    text:(name:string,place:number,event:string)=>`Hi ${name},\n\nYou earned prize place ${place} in ${event}. Reply to this email to arrange how to receive your prize.\n\nGive Nature a Future`
  },
  pl: {
    subject:'Give Nature a Future · Informacja o nagrodzie',
    text:(name:string,place:number,event:string)=>`Cześć ${name}!\n\nZajmujesz nagradzane miejsce ${place} w konkursie ${event}. Odpowiedz na tę wiadomość, żeby ustalić sposób odbioru nagrody.\n\nGive Nature a Future`
  },
  nl: {
    subject:'Give Nature a Future · Bericht over je prijs',
    text:(name:string,place:number,event:string)=>`Hoi ${name},\n\nJe hebt prijsplaats ${place} behaald in ${event}. Beantwoord deze e-mail om af te spreken hoe je je prijs ontvangt.\n\nGive Nature a Future`
  }
}

export async function notifyWinner(event:string, attempt:string) {
  const player = await transaction(async db => {
    const {rows:[competition]} = await db.query(`SELECT name FROM competitions
      WHERE id=$1 AND finalised_at IS NOT NULL AND NOT is_demo FOR UPDATE`,[event])
    if (!competition) return null
    const openDraw = await db.query(`SELECT 1 FROM final_standings s
      JOIN competitions c ON c.id=s.competition_id
      WHERE s.competition_id=$1 AND s.place<=c.prize_places AND s.place+s.peers-1>c.prize_places
        AND NOT EXISTS (SELECT 1 FROM prize_draws d WHERE
          (d.competition_id,d.board,d.place)=(s.competition_id,s.board,s.place)) LIMIT 1`,[event])
    if (openDraw.rowCount) return null
    const {rows:[winner]} = await db.query(`SELECT a.email,a.nickname,a.language,w.place FROM winners w
      JOIN attempts a ON a.id=w.attempt_id
      WHERE w.competition_id=$1 AND w.attempt_id=$2 AND w.notified_at IS NULL`,[event,attempt])
    if (!winner) return null
    const claim = await db.query(`INSERT INTO winner_mail(competition_id,attempt_id,status)
      VALUES ($1,$2,'sending')
      ON CONFLICT (competition_id,attempt_id) DO UPDATE SET status='sending', updated_at=now(),
        tries=winner_mail.tries+1,provider_request=NULL,provider_email=NULL
      WHERE winner_mail.status='failed' RETURNING attempt_id`,[event,attempt])
    return claim.rowCount ? {...winner,eventName:competition.name} : null
  })
  if (!player) return null
  const word = winnerText[player.language as keyof typeof winnerText]
  const delivery = await sendMail({recipient:player.email,subject:word.subject,
    message:word.text(player.nickname,player.place,player.eventName),replyTo:contactAddress})
  await transaction(async db => {
    await db.query(`UPDATE winner_mail SET status=$3,provider_request=$4,provider_email=$5,updated_at=now()
      WHERE competition_id=$1 AND attempt_id=$2`,[event,attempt,delivery.status,delivery.request,delivery.email])
    if (delivery.status==='accepted') {
      await db.query('UPDATE winners SET notified_at=now() WHERE competition_id=$1 AND attempt_id=$2',[event,attempt])
    }
  })
  return delivery.status
}

export async function hasPendingDelivery(db:PoolClient,event:string,attempt?:string) {
  const response = await db.query(`SELECT 1 FROM winner_mail WHERE competition_id=$1
    AND ($2::uuid IS NULL OR attempt_id=$2) AND status='sending' AND updated_at > now()-interval '1 minute' LIMIT 1`,
    [event,attempt])
  return !!response.rowCount
}
