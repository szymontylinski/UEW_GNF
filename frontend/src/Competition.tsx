import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation } from 'react-router-dom'
import { ArrowRight, CalendarCheck, CalendarClock, CalendarDays, Clock3, ListChecks, Trophy } from 'lucide-react'
import { eventLink, eventParameter } from './eventLinks'
import styles from './Competition.module.css'

export type EventInfo = {
  id:string; name:string; zone:string; total:number; opensAt:string; closesAt:string; lastStart:string
  eligible:boolean; demo:boolean; phase:'scheduled'|'open'|'closed'|'finished'
}
type Config = {practice:number; event:EventInfo|null}
const context = createContext<{
  config:Config|undefined; failed:boolean; refresh:()=>void
}>({config:undefined,failed:false,refresh:()=>{}})

export function CompetitionProvider({children}: {children:ReactNode}) {
  const {pathname,search} = useLocation()
  const eventId = /^\/(event|quiz|screen)\/?$/.test(pathname) ? eventParameter(search) : undefined
  const [snapshot,setSnapshot] = useState<{eventId:string|undefined; config:Config}>()
  const config = snapshot?.eventId===eventId ? snapshot?.config : undefined
  const [failed,setFailed] = useState(false)
  const pending = useRef<AbortController|null>(null)
  const refresh = useCallback(()=>{
    if (pending.current) return
    const request = new AbortController()
    pending.current = request
    const timer = setTimeout(()=>request.abort(),6000)
    fetch('/api/quiz',{
      method:'POST', headers:{'Content-Type':'application/json'},
      body:JSON.stringify({action:'config',event:eventId}), signal:request.signal
    }).then(response=>{
      if (!response.ok) throw new Error('Competition unavailable')
      return response.json()
    }).then(data=>{
      if (pending.current===request) {setSnapshot({eventId,config:data});setFailed(false)}
    }).catch(()=>{
      if (pending.current===request) setFailed(true)
    }).finally(()=>{
      if (pending.current===request) pending.current=null
      clearTimeout(timer)
    })
  },[eventId])
  useEffect(()=>{
    setFailed(false)
    refresh()
    const visible = ()=>{ if (!document.hidden) refresh() }
    const timer = setInterval(visible,10_000)
    document.addEventListener('visibilitychange',visible)
    return ()=>{
      clearInterval(timer)
      document.removeEventListener('visibilitychange',visible)
      pending.current?.abort()
      pending.current=null
    }
  },[refresh])
  return <context.Provider value={{config,failed,refresh}}>{children}</context.Provider>
}

export function useCompetition(){ return useContext(context) }

export const phaseKeys = {
  scheduled:'eventScheduled',open:'eventOpen',closed:'eventClosed',finished:'eventFinished'
} as const

export function eventTime(value:string,zone:string,language:string,compact=false) {
  return new Intl.DateTimeFormat(language==='en'?'en-GB':language,{
    timeZone:zone,day:'numeric',month:compact?'short':'long',year:compact?undefined:'numeric',
    hour:'2-digit',minute:'2-digit',second:compact?undefined:'2-digit',timeZoneName:'short'
  }).format(new Date(value))
}

export function EventBanner() {
  const {t,i18n} = useTranslation()
  const event = useCompetition().config?.event
  if (!event) return null
  const date = event.phase==='scheduled' ? event.opensAt : event.closesAt
  return <Link className={styles.banner} to={eventLink("/event",event.id)}>
    <span className={styles.bannerInner}>
      <CalendarDays size={16} aria-hidden="true"/>
      <b className={styles.bannerName}>{event.name}</b>
      <span className={styles.bannerPhase}><i data-phase={event.phase}/>{t(phaseKeys[event.phase])}</span>
      <time className={styles.bannerDate} dateTime={date}>{eventTime(date,event.zone,i18n.language,true)}</time>
      <ArrowRight size={17} aria-hidden="true"/>
    </span>
  </Link>
}

export function EventPage() {
  const {config,failed,refresh} = useCompetition()
  return <EventContent event={config?.event} message={config ? 'eventNone' : failed ? 'eventUnavailable' : 'loading'}
    retry={failed && !config ? refresh : undefined}/>
}

export function EventContent({event,preview=false,message='eventNone',retry}: {
  event?:EventInfo|null; preview?:boolean; message?:string; retry?:()=>void
}) {
  const {t,i18n} = useTranslation()
  const heading = event?.name || t('event')
  const Heading = preview ? 'h2' : 'h1'
  const enterLabel = t(event?.eligible?'enter':'quiz')
  const boardEnabled = event?.phase!=='scheduled'
  return <section className={styles.page}>
    <div className={styles.hero}>
      <div className={styles.picture} aria-hidden="true"/>
      <div className={styles.heroContent}>
        <p className={styles.eyebrow}><CalendarDays size={16} aria-hidden="true"/>{t('event')} <span>UEW / SAXION</span></p>
        <Heading data-event-title>{heading}</Heading>
        {event ? <p className={styles.chip}><i data-phase={event.phase}/>{t(phaseKeys[event.phase])}</p> :
          <p>{t(message)}</p>}
        {event?.demo && <p className={styles.demo}>{t('standingsDemo')}</p>}
        <div className={styles.actions}>
          {preview ? <>
            <span className={styles.primary}>{enterLabel}<ArrowRight size={20} aria-hidden="true"/></span>
            <span className={styles.secondary}><Trophy size={18} aria-hidden="true"/>{t('leaderboard')}</span>
          </> : <>
            <Link className={styles.primary} to={eventLink('/quiz',event?.id,event?.eligible ? {enter:'1'}:undefined)}>
              {enterLabel}<ArrowRight size={20} aria-hidden="true"/>
            </Link>
            <Link className={styles.secondary} to={eventLink('/leaderboard',boardEnabled ? event?.id:undefined)}>
              <Trophy size={18} aria-hidden="true"/>{t('leaderboard')}
            </Link>
            {retry && <button className={styles.secondary} onClick={retry}>{t('retry')}</button>}
          </>}
        </div>
      </div>
    </div>
    {event && <>
      <dl className={styles.timeline}>
        {([[CalendarDays,'opensAt',event.opensAt],
          [CalendarClock,'last',event.lastStart],
          [CalendarCheck,'closes',event.closesAt]] as const).map(([Icon,label,value])=>
          <div key={label}>
            <span className={styles.calendarIcon} aria-hidden="true"><Icon size={22}/></span>
            <dt>{t(label)}</dt>
            <dd><time dateTime={value}>{eventTime(value,event.zone,i18n.language)}</time></dd>
          </div>)}
      </dl>
      <div className={styles.eventDetails}>
        <span><ListChecks size={19} aria-hidden="true"/>{t('number',{size:event.total})}</span>
        <span><Clock3 size={19} aria-hidden="true"/>{t('seconds')}</span>
        {preview ? <span>{t('rules')}</span> : <Link to="/rules">{t('rules')} <ArrowRight size={17} aria-hidden="true"/></Link>}
      </div>
    </>}
  </section>
}
