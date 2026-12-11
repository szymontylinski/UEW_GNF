import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import styles from './SiteServices.module.css'

type Config = {contactEnabled:boolean, analyticsEnabled:boolean, controller:string|null,
  privacyEmail:string|null, privacyUrl:string|null}
type Metric = 'qr_visit'|'quiz_start'|'quiz_complete'|'leaderboard_view'
type Choice = 'accepted'|'declined'|null
const preference = 'gnf.analytics'
let memoryChoice:Choice = null

function getChoice():Choice {
  try {
    const value = localStorage.getItem(preference)
    return value==='accepted'||value==='declined' ? value : null
  } catch { return memoryChoice }
}
function putChoice(value:Choice) {
  memoryChoice = value
  try {
    if (value) localStorage.setItem(preference,value)
    else localStorage.removeItem(preference)
  } catch { /* The preference still applies in this tab. */ }
}

const ConfigContext=createContext<Config|null>(null)
export function useSiteConfig() { return useContext(ConfigContext) }

export function sendMetric(config:Config|null,event:Metric,key?:string) {
  if (!config?.analyticsEnabled || getChoice()!=='accepted') return
  const mark = 'gnf.metric.'+key+'.'+event
  if (key) {
    try {
      if (sessionStorage.getItem(mark)) return
      sessionStorage.setItem(mark,'1')
    } catch { /* Tracking may count a refresh when storage is disabled. */ }
  }
  void fetch('/api/metrics',{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({event}),keepalive:true
  }).catch(()=>{})
}

export function SiteServices({children}: {children:ReactNode}) {
  const {t} = useTranslation()
  const {pathname,search} = useLocation()
  const [config,setConfig] = useState<Config|null>(null)
  const [choice,setChoice] = useState(getChoice)
  const [choosing,setChoosing] = useState(false)
  const publicPage = !['/organiser','/screen'].includes(pathname.replace(/\/$/,''))
  useEffect(()=>{
    const request = new AbortController()
    fetch('/api/site',{signal:request.signal}).then(response=>response.ok ? response.json() : null)
      .then(setConfig).catch(()=>{})
    return ()=>request.abort()
  },[])
  useEffect(()=>{
    const update = (event:StorageEvent) => { if (!event.key || event.key===preference) setChoice(getChoice()) }
    window.addEventListener('storage',update)
    return ()=>window.removeEventListener('storage',update)
  },[])
  useEffect(()=>{
    if (choice!=='accepted') return
    const page = pathname.replace(/\/$/,'')
    if (page==='/leaderboard') sendMetric(config,'leaderboard_view')
    if (page==='/quiz' && new URLSearchParams(search).get('source')==='qr') sendMetric(config,'qr_visit','tab')
  },[config,choice,pathname,search])
  function choose(value:Choice) {
    putChoice(value); setChoice(value); setChoosing(false)
  }
  return <ConfigContext.Provider value={config}>
    {children}
    {publicPage && config?.analyticsEnabled && (choice===null || choosing ?
      <aside className={styles.banner} aria-labelledby="analytics-title">
        <div><h2 id="analytics-title">{t('analyticsTitle')}</h2><p>{t('analyticsText')}</p></div>
        <div className={styles.buttons}>
          <button type="button" onClick={()=>choose('declined')}>{t('analyticsDecline')}</button>
          <button type="button" onClick={()=>choose('accepted')}>{t('analyticsAccept')}</button>
          {choice!==null && <button type="button" onClick={()=>setChoosing(false)}>{t('analyticsClose')}</button>}
        </div>
      </aside> :
      <div className={styles.settings}>
        <button type="button" onClick={()=>setChoosing(true)}>{t('analyticsSettings')}</button>
      </div>)}
  </ConfigContext.Provider>
}

export function PrivacyDetails() {
  const {t} = useTranslation()
  const config = useSiteConfig()
  if (!config?.controller && !config?.privacyUrl && !config?.privacyEmail) return null
  return <div className={styles.privacy}>
    {config.controller && <p>{t('privacyController',{name:config.controller})}</p>}
    {config.privacyEmail && <p>{t('privacyRequests')} <a href={'mailto:'+config.privacyEmail}>{config.privacyEmail}</a></p>}
    {config.privacyUrl && <a href={config.privacyUrl} rel="noreferrer">{t('privacyFullNotice')}</a>}
  </div>
}
