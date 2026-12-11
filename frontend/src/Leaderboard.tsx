import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowLeft } from 'lucide-react'
import { eventLink, eventParameter } from './eventLinks'
import { playerAvatar } from './playerAvatar'
import { standingsEndpoint, useStandings, type Board, type Person } from './useStandings'
import { getToken } from './TimedQuiz'
import styles from './Leaderboard.module.css'

type Position = {board:Board, rank:number, players:number}
function StandingsRows({entries}: {entries:Person[]}) {
  const {t,i18n} = useTranslation()
  const ref = useRef<HTMLTableSectionElement>(null)
  const prior = useRef(new Map<string,number>())
  useLayoutEffect(()=>{
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    const next = new Map<string,number>()
    for (const row of ref.current?.rows ?? []) {
      const key = row.dataset.player!
      const top = row.offsetTop
      const old = prior.current.get(key)
      next.set(key,top)
      if (!reduced && old!==undefined && old!==top) {
        row.getAnimations().forEach(animation=>animation.cancel())
        row.animate([{transform:'translateY('+(old-top)+'px)'},{transform:'none'}],
          {duration:430,easing:'cubic-bezier(.16,1,.3,1)'})
      }
    }
    prior.current = next
  },[entries])
  return <tbody ref={ref}>{entries.map((person,index)=><tr key={person.avatarKey} data-player={person.avatarKey}
    data-place={person.place} style={{'--row-order':index} as CSSProperties}>
    <td><span className={styles.place}>{person.place}</span></td>
    <td><span className={styles.player}><span className={styles.avatar} aria-hidden="true">{playerAvatar(person.avatarKey)}</span>
      <span>{person.nickname ?? t('hiddenName')}</span></span></td>
    <td>{person.points.toLocaleString(i18n.language)}</td>
  </tr>)}</tbody>
}

export function Leaderboard() {
  const {t} = useTranslation()
  const event = eventParameter(useLocation().search)
  const {data,connected} = useStandings(event)
  const [own,setOwn] = useState<Position|null>(null)
  const [board,setBoard] = useState<Board|null>(null)
  useEffect(()=>{setBoard(null);setOwn(null)},[event])
  useEffect(()=>{
    const token = getToken()
    if (!data || !token) {setOwn(null);return}
    const request = new AbortController()
    fetch(standingsEndpoint+'/mine',{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({token,event:data.id}),signal:request.signal
    }).then(res=>res.ok ? res.json() : null).then(result=>{
      if (!request.signal.aborted) setOwn(result)
    }).catch(()=>{})
    return ()=>request.abort()
  },[data])
  const active = data?.mode === 'university' ? board ?? own?.board ?? 'UEW' : 'combined'
  const entries = data?.entries.filter(row=>row.board===active) ?? []
  const qualifier = data?.state === 'final' ? t('standingsFinal') :
    data?.state === 'closing' ? t('standingsClosing') : t(connected ? 'standingsLive' : 'standingsConnecting')
  return <section className={'narrow '+styles.container}>
    <Link className="back" to={eventLink("/quiz",event)}><ArrowLeft size={19}/>{t('quiz')}</Link>
    <h1>{t('leaderboard')}</h1>
    {data && <>
      <div className={styles.meta}><strong>{active==='combined' ? 'UEW + Saxion' : active}</strong>
        <span role="status" className={styles.state}>{qualifier}</span></div>
      {data.demo && <p className={styles.demo}>{t('standingsDemo')}</p>}
      {data.mode==='university' && <div className={styles.switch}>
        {(['UEW','Saxion'] as const).map(item=><button key={item} aria-pressed={active===item}
          onClick={()=>setBoard(item)}>{item}</button>)}
      </div>}
      {entries.length ? <div className={styles.card}>
        <table className={styles.table}>
          <thead><tr><th scope="col">{t('standingsRank')}</th><th scope="col">{t('standingsPlayer')}</th><th scope="col">{t('standingsPoints')}</th></tr></thead>
          <StandingsRows entries={entries} key={(data?.id ?? '')+active}/>
        </table>
      </div> : <p>{t('standingsEmpty')}</p>}
      {own?.board===active && <p className={styles.mine}>{t('standingsMine',own)}</p>}
      {!!entries.length && <p className={styles.caption}>{t('standingsCount',{shown:entries.length,total:entries[0].total})}</p>}
      {!connected && data.state==='final' && <p className={styles.caption}>{t('standingsConnecting')}</p>}
    </>}
    {data===null && <p>{t('standingsNoEvent')}</p>}
    {data===undefined && <p role="status">{t('standingsConnecting')}</p>}
  </section>
}
