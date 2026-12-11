import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { CalendarClock, Maximize, Minimize, QrCode, Trophy } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import QRCode from 'qrcode'
import { eventTime, phaseKeys, useCompetition } from './Competition'
import { eventLink, participantUrl } from './eventLinks'
import { playerAvatar } from './playerAvatar'
import { useStandings, type Board, type Person } from './useStandings'
import styles from './BoothDisplay.module.css'

export function BoothDisplay() {
  const {t,i18n} = useTranslation()
  const {config,failed,refresh} = useCompetition()
  const event = config?.event
  const {data,connected} = useStandings(event?.id)
  const [now,setNow] = useState(Date.now)
  const [qr,setQR] = useState('')
  const [fullscreen,setFullscreen] = useState(!!document.fullscreenElement)
  const [fullscreenError,setFullscreenError] = useState(false)
  const target = event ? participantUrl(window.location.origin,event.id) : undefined
  const untilOpening = event?.phase==='scheduled' ? Math.ceil((Date.parse(event.opensAt)-now)/1000) : undefined

  useEffect(()=>{
    const timer=setInterval(()=>setNow(Date.now()),1000)
    const update=()=>setFullscreen(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange',update)
    return ()=>{clearInterval(timer);document.removeEventListener('fullscreenchange',update)}
  },[])
  const openingReached = untilOpening!==undefined && untilOpening<=0
  useEffect(()=>{
    if (openingReached) refresh()
  },[openingReached,refresh])
  useEffect(()=>{
    let live=true
    setQR('')
    if (!target) return
    QRCode.toDataURL(target,{width:384,margin:4,errorCorrectionLevel:'M',color:{dark:'#123f2b',light:'#fffef8'}})
      .then(url=>{if(live)setQR(url)}).catch(()=>{})
    return ()=>{live=false}
  },[target])

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
      setFullscreenError(false)
    } catch {setFullscreenError(true)}
  }

  const boards:Board[] = data?.mode==='university' ? ['UEW','Saxion'] : ['combined']
  return <section className={styles.screen}>
    <header className={styles.top}>
      <p className={styles.brand}>Give Nature a Future <span>UEW / SAXION</span></p>
      <button className={styles.fullscreen} onClick={toggleFullscreen}>
        {fullscreen ? <Minimize size={18}/> : <Maximize size={18}/>}
        {t(fullscreen ? 'boothExit':'boothFull')}
      </button>
    </header>
    {fullscreenError && <p role="status">{t('boothFullUnavailable')}</p>}
    <div className={styles.layout}>
      <div className={styles.content}>
        <p className={styles.phase}><i data-open={event?.phase==='open' && connected}/>{t(event
          ? event.phase==='finished' && data?.state==='closing' ? 'standingsClosing' : phaseKeys[event.phase]
          : failed ? 'eventUnavailable' : config ? 'eventNone' : 'loading')}</p>
        <h1>{event?.name ?? t('boothDisplay')}</h1>
        {event?.phase==='scheduled' ? <div className={styles.countdown}>
          <div className={styles.clock} aria-hidden="true">{clock(untilOpening ?? 0)}</div>
          <p><CalendarClock size={20}/>{t('opensAt')} <time dateTime={event.opensAt}>
            {eventTime(event.opensAt,event.zone,i18n.language,true)}</time></p>
        </div> : <>
          {event && <div className={styles.boards}>
            {boards.map(board=><Podium key={board} board={board} entries={data?.entries.filter(r=>r.board===board) ?? []}/>)}
          </div>}
          {event && !connected && <p className={styles.connection}>{t('standingsConnecting')}</p>}
        </>}
      </div>
      {target && <aside className={styles.qr}>
        <QrCode size={23} aria-hidden="true"/>
        <h2>{t(event?.phase==='finished' ? 'boothTryQuiz' : 'boothScan')}</h2>
        {qr && <img src={qr} alt={t('boothQR')} width="260" height="260"/>}
        <Link to={eventLink('/quiz',event?.id,{source:'qr'})}>
          <span>{new URL(target).host}/quiz</span>
        </Link>
      </aside>}
    </div>
  </section>
}

function clock(seconds:number) {
  const value = Math.max(0,seconds)
  const hours = Math.floor(value/3600)
  return [hours,Math.floor(value/60)%60,value%60].map(unit=>String(unit).padStart(2,'0')).join(':')
}

function Podium({board,entries}: {board:Board; entries:Person[]}) {
  const {t,i18n} = useTranslation()
  function name(person:Person) { return person.nickname ?? t('hiddenName') }
  return <section className={styles.board}>
    <h2><Trophy size={21}/>{board==='combined' ? t('leaderboard') : board}</h2>
    {!entries.length ? <p>{t('standingsEmpty')}</p> : <>
      <ol className={styles.podium}>
        {entries.slice(0,3).map(person=><li key={person.avatarKey} data-place={person.place}>
          <small>{t('boothPlace',{place:person.place})}</small>
          <span className={styles.avatar} aria-hidden="true">{playerAvatar(person.avatarKey)}</span>
          <strong>{name(person)}</strong>
          <b>{person.points.toLocaleString(i18n.language)}</b>
        </li>)}
      </ol>
      <ol className={styles.list} start={4}>
        {entries.slice(3).map(person=><li key={person.avatarKey}>
          <small>{person.place}</small><span aria-hidden="true">{playerAvatar(person.avatarKey)}</span>
          <span>{name(person)}</span><b>{person.points.toLocaleString(i18n.language)}</b>
        </li>)}
      </ol>
    </>}
  </section>
}
