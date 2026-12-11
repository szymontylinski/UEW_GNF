import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ChevronDown, ListChecks, Timer } from 'lucide-react'
import { Artwork } from './Pages'
import { eventTime, useCompetition, type EventInfo } from './Competition'
import { eventLink, eventParameter } from './eventLinks'
import { TimedReview, type ReviewState } from './TimedReview'
import { PrivacyDetails, sendMetric, useSiteConfig } from './SiteServices'
import s from './Quiz.module.css'
import pages from './Pages.module.css'

type Common = { mode:'practice'|'competition', total:number }
type Question = Common & { position:number, prompt:string, options:string[], remainingMs:number }
type Result = Common & { nickname:string | null, points:number, correct:number, rank?:number, players?:number,
  event?:string, final?:boolean, reviewState:ReviewState }
type Round = Question | Result
const key = 'gnf.timed'
let inMemory: string | null = null
export function getToken() {
  try { return sessionStorage.getItem(key) } catch { return inMemory }
}
function saveToken(value: string | null) {
  inMemory = value
  try {
    if (value) sessionStorage.setItem(key,value)
    else sessionStorage.removeItem(key)
  } catch { /* Retain the current round in memory. */ }
}

async function post<T>(body: object): Promise<T> {
  const res = await fetch('/api/quiz', {method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify(body), signal:AbortSignal.timeout(12000)})
  const data = await res.json()
  if (!res.ok) throw new Error(res.status >= 500 ? 'error' : data.error)
  return data
}

function Entry({event,back,start,busy,error,clear}: {
  event:EventInfo, back:()=>void, start:(fields:object)=>void, busy:boolean, error:string, clear:()=>void
}) {
  const {t} = useTranslation()
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    const form = new FormData(e.currentTarget)
    start({university:form.get('university'),event:event.id,nickname:form.get('nickname'),email:form.get('email'),accepted:form.has('accept')})
  }
  return <section className="narrow">
    <button className="back" disabled={busy} onClick={back}><ArrowLeft size={19}/>{t('quiz')}</button>
    <h1>{event.name}</h1><p>{t('entryInfo')}</p>
    {event.demo && <p className={s.demo}>{t('demo')}</p>}
    <form onSubmit={submit} className={pages.form} onChange={clear}>
      <label>{t('nick')}<input name="nickname" required minLength={2} maxLength={24} placeholder="ForestFox" autoComplete="nickname"/></label>
      <label>{t('email')}<input name="email" type="email" required maxLength={254} placeholder="player@example.com" autoComplete="email"/></label>
      <label><span id="entry-university">{t('entryUniversity')}</span>
        <select name="university" aria-labelledby="entry-university" required defaultValue="">
        <option value="">{t('entryChooseUniversity')}</option>
        <option value="UEW">UEW · Wrocław</option><option value="Saxion">Saxion</option>
      </select></label>
      <details className={s.rules}><summary>{t('rules')}</summary>
        {['playText','scoreText','privacyText'].map(k=><p key={k}>{t(k)}</p>)}
        <PrivacyDetails/>
      </details>
      <label className={s.accept}><input required type="checkbox" name="accept"/>{t('accept')}</label>
      {error && <p role="alert">{t(error)}</p>}
      <button className="primary" disabled={busy}>{busy ? t('loading') : t('startRanked')}</button>
      <small className={s.caption}>{t('startsNow')}</small>
    </form>
  </section>
}

export function TimedQuiz() {
  const {t,i18n} = useTranslation()
  const language = i18n.language
  const [search,setSearch] = useSearchParams()
  const siteConfig = useSiteConfig()
  const {config,failed,refresh} = useCompetition()
  const [selectedEvent,setSelectedEvent] = useState<EventInfo>()
  const [token,setToken] = useState(getToken)
  const [round,setRound] = useState<Round>()
  const [loaded,setLoaded] = useState('')
  const [screen,setScreen] = useState<'home'|'practice'|'competition'>('home')
  const [count,setCount] = useState(25)
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const [seconds,setSeconds] = useState(20)
  const pending = useRef(false)
  const deadline = useRef(0)
  const title = useRef<HTMLHeadingElement>(null)
  const position = round && 'position' in round ? round.position : undefined
  const event = config?.event

  function home() {
    saveToken(null)
    setToken(null); setRound(undefined); setLoaded(''); setSelectedEvent(undefined)
    setScreen('home'); setError(''); window.scrollTo(0,0)
  }

  async function send(action:'practice'|'competition'|'answer'|'resume', fields:object = {}) {
    if (pending.current) return
    pending.current = true
    setBusy(true); setError('')
    const id = token || crypto.randomUUID()
    if (!token) saveToken(id)
    const sent = performance.now()
    try {
      const data = await post<Round>({action,token:id,language,...fields})
      if ('position' in data) {
        // This estimate drives display only. The server decides whether the answer counts.
        const remaining = Math.max(0,data.remainingMs - (performance.now()-sent)/2)
        deadline.current = performance.now() + remaining
        setSeconds(Math.ceil(remaining/1000))
      }
      if ('position' in data && (action==='practice' || action==='competition')) sendMetric(siteConfig,'quiz_start',id)
      if (!('position' in data)) sendMetric(siteConfig,'quiz_complete',id)
      setToken(id); setLoaded(language); setRound(data)
    } catch (e) {
      const reason = e instanceof Error ? e.message : ''
      if (['expired','invalidEntry','closed','duplicateEntry','short'].includes(reason)) {
        if (!token) saveToken(null)
        if (reason === 'expired') home()
        setError(reason)
      } else {
        setToken(id)
        setError('error')
      }
    } finally { pending.current = false; setBusy(false) }
  }

  useEffect(() => {
    if (config && screen==='home') setCount(Math.max(20,Math.min(25,config.practice-1)))
  },[config?.practice,screen])

  useEffect(()=>{
    if (!config || search.get('enter')!=='1') return
    if (!token && screen==='home' && event?.eligible) {
      setSelectedEvent(event)
      setScreen('competition')
    }
    const next = new URLSearchParams(search)
    next.delete('enter')
    setSearch(next,{replace:true})
  },[config,event,screen,search,setSearch,token])

  useEffect(() => {
    if (token && loaded !== language && !busy && !error) void send('resume')
  },[token,language,loaded,busy,error])

  useEffect(() => {
    if (!position || busy || error || loaded !== language) return
    const tick = () => {
      const ms = deadline.current-performance.now()
      setSeconds(Math.max(0,Math.ceil(ms/1000)))
      if (ms <= 0) void send('resume')
    }
    const timer = setInterval(tick,100)
    const resume = () => { if (!document.hidden) void send('resume') }
    document.addEventListener('visibilitychange',resume)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange',resume)
    }
  }, [round,busy,language,loaded,error])

  useEffect(()=>{
    window.scrollTo(0,0)
    title.current?.focus({preventScroll:true})
  },[position,round?.total,screen])

  if (error==='error' || (!config && failed && !token)) return <section className="narrow">
    <h1>{t('title')}</h1><p role="alert">{t('error')}</p>
    <button className="primary" onClick={()=>{if (token) void send('resume'); else {setError('');refresh()}}}>{t('retry')}</button>
  </section>
  if (token && (!round || loaded !== language)) return <p className="narrow" role="status">{t('loading')}</p>
  if (round && 'position' in round) return <section className={'narrow '+s.round}>
    <div className={s.bar}>
      <strong>{t(round.mode)}</strong>
      <span role="timer" className={seconds<=5 ? s.urgent : undefined}><Timer size={19}/>{seconds} s</span>
    </div>
    <strong>{t('position',{current:round.position,total:round.total})}</strong>
    <progress aria-label={t(round.mode)} value={round.position} max={round.total}/>
    <h1 tabIndex={-1} ref={title} aria-live="polite">{round.prompt}</h1>
    <div className={s.choices}>
      {round.options.map((option,i)=><button key={i} disabled={busy || seconds===0}
        onClick={e=>{ if (e.detail <= 1) void send('answer',{position:round.position,choice:i}) }}>
        <b>{'ABCD'[i]}</b><span>{option}</span>
      </button>)}
    </div>
    <small>{t('hint')}</small><small className={s.bonus}>{t('bonus')}</small>
    {round.mode==='practice' && <button className="textLink" disabled={busy} onClick={home}>{t('quit')}</button>}
  </section>
  if (round) return <section className={'narrow '+s.finish}>
    <Artwork/><h1 ref={title} tabIndex={-1}>{t('done')}</h1>
    <p>{round.nickname || t('practice')}</p>
    <div className={s.score} data-score-reveal="">
      {t('score')}<strong>{round.points.toLocaleString(language)}</strong>
      <div><b>{t('result',{correct:round.correct,total:round.total})}</b>
        {round.rank && <b>{t('rank',{rank:round.rank,players:round.players})}</b>}
      </div>
    </div>
    <p>{t(round.mode==='practice' ? 'practiceInfo' : !round.rank ? 'noRank' : round.final ? 'standingsFinal' : 'provisional')}</p>
    {token && <TimedReview key={token+language} token={token} state={round.reviewState} refresh={()=>{void send('resume')}}/>}
    {round.event && <Link className="primary" to={eventLink('/leaderboard',round.event)}>{t('leaderboard')}</Link>}
    {round.event && round.reviewState!=='expired' ?
      <Link className="textLink" to={eventLink('/event',round.event)}>{t('backToEvent')}</Link> :
      <button className={round.event ? 'textLink' : 'primary'} onClick={home}>{t('back')}</button>}
  </section>

  if (!config) return <p className="narrow" role="status">{t('loading')}</p>
  if (screen==='competition' && selectedEvent) return <Entry event={selectedEvent} busy={busy} back={home}
    error={error} clear={()=>setError('')} start={fields=>send('competition',fields)}/>
  const date = (value:string) => eventTime(value,event?.zone ?? 'Europe/Warsaw',language)
  return <section className="hero" data-intro="quiz">
    <Artwork/>
    <div>
      <p className="eyebrow">UEW &nbsp; / &nbsp; SAXION</p>
      <h1>{t('title')}</h1>
      {error && <p role="alert">{t(error)}</p>}
      {screen==='practice' ? <>
        <p>{t('practiceInfo')}</p>
        <div className={s.controls}>
          <label><ListChecks size={20}/>{t('countLabel')}
            <select value={count} aria-label={t('countLabel')} disabled={busy} onChange={e=>setCount(Number(e.target.value))}>
              {Array.from({length:Math.min(11,config.practice-20)},(_,i)=><option key={i}>{20+i}</option>)}
            </select><ChevronDown size={17}/>
          </label>
          <small><Timer size={18}/>{t('seconds')}</small>
        </div>
        <button className="primary" disabled={busy} onClick={()=>send('practice',{count})}>{t('startPractice')}</button>
        <button className="textLink" disabled={busy} onClick={home}>{t('back')}</button>
      </> : <>
        <p>{t('introQuiz')}</p>
        {event && <div className={s.controls}>
          <strong><ListChecks size={19}/>{t('number',{size:event.total})}</strong>
          <strong><Timer size={19}/>{t('seconds')}</strong>
        </div>}
        {event?.demo && <p className={s.demo}>{t('demo')}</p>}
        {event && <div className={s.dates}>
          <h2>{event.name}</h2>
          <p>{t('opensAt')} {date(event.opensAt)}</p>
          <strong>{t('closes')} {date(event.closesAt)}</strong>
          <p>{t('last')} {date(event.lastStart)}</p>
        </div>}
        {event?.eligible ? <button className="primary" onClick={()=>{setError('');setSelectedEvent(event);setScreen('competition')}}>{t('enter')}</button>
          : <p className={s.notice}>{t(event?.phase==='scheduled' ? 'entryUpcoming' : 'closed')}</p>}
        {config.practice>20 && <button className={event?.eligible ? s.secondary : 'primary'}
          onClick={()=>{setError('');setScreen('practice')}}>{t('practice')}</button>}
        {config.practice<=20 && !event?.eligible && <Link className="primary" to={eventLink("/quiz",eventParameter(search.toString()),{preview:"1"})}>{t('start')}</Link>}
        <Link className="textLink" to={eventLink("/leaderboard",event?.id)}>{t('leaderboard')}</Link>
        <Link className="textLink" to="/rules">{t('rules')}</Link>
      </>}
    </div>
  </section>
}
