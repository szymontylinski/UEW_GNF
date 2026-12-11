import { useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, ArrowRight, Copy, Image, Sprout, Trees } from 'lucide-react'
import { PrivacyDetails, useSiteConfig } from './SiteServices'
import { useReveal } from './useReveal'
import styles from './Pages.module.css'

export function Artwork() {
  const {t} = useTranslation()
  return <img className="art" src="/woodland.webp" alt={t('art')} fetchPriority="high"/>
}

function CampaignPhoto({file,label,cover=false}: {file:string,label:string,cover?:boolean}) {
  const {t} = useTranslation()
  const [missing,setMissing] = useState(false)
  return missing
    ? <div className={styles.photoPlaceholder} role="img" aria-label={t(label)}>
        <Image size={34} aria-hidden="true"/><span>{t(label)}</span>
      </div>
    : <img className={styles.photo} src={'/about/'+file} alt={t(label)}
        loading={cover ? 'eager' : 'lazy'} decoding="async" onError={()=>setMissing(true)}/>
}

export function About() {
  const { t } = useTranslation()
  const section = useRef<HTMLElement>(null)
  useReveal(section)
  return <section className={styles.about} ref={section}>
    <div className={styles.cover} data-intro="about">
      <div className={styles.intro}>
        <p className="eyebrow">UEW &nbsp; / &nbsp; SAXION</p>
        <h1>{t('about')}</h1>
        <p>{t('intro')}</p>
        <p>{t('aboutPurpose')}</p>
        <p>{t('aboutActivities')}</p>
      </div>
      <CampaignPhoto file="GNF_Team.JPG" label="photoTeam" cover/>
    </div>
    <div className={styles.aboutDetails}>
      <article data-reveal=""><CampaignPhoto file="GNF_Wildlife.JPG" label="photoWildlife"/>
        <div><h2><Sprout/>{t('mission')}</h2><p>{t('missionText')}</p></div></article>
      <article data-reveal=""><CampaignPhoto file="GNF_Habitat.JPG" label="photoHabitat"/>
        <div><h2><Trees/>{t('goal')}</h2><p>{t('goalText')}</p></div></article>
    </div>
    <aside className={styles.message} data-reveal="">
      <h2>{t('ourMessage')}</h2>
      <blockquote>{t('ourMessageText')}</blockquote>
      <div className={styles.actions}>
        <Link className="primary" to="/quiz">{t('explore')}<ArrowRight size={19}/></Link>
        <Link className="textLink" to="/contact">{t('contact')}</Link>
      </div>
    </aside>
  </section>
}

export function Rules() {
  const { t } = useTranslation()
  return <section className="narrow">
    <Link className="back" to="/quiz"><ArrowLeft size={19}/>{t('quiz')}</Link>
    <h1>{t('rules')}</h1>
    {['play','score','privacy'].map(key => <article key={key} className={styles.rule}>
      <h2>{t(key)}</h2><p>{t(key+'Text')}</p>{key==='privacy' && <PrivacyDetails/>}
    </article>)}
    <Link className="primary" to="/quiz">{t('back')}</Link>
    <Link className="textLink" to="/contact">{t('contact')}</Link>
  </section>
}

export function Contact() {
  const { t } = useTranslation()
  const config = useSiteConfig()
  const [notice,setNotice] = useState('')
  const [busy,setBusy] = useState(false)
  async function send(e:FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    const current = e.currentTarget
    const form = new FormData(current)
    const email = String(form.get('email')).trim()
    const message = String(form.get('message')).trim()
    if (!config?.contactEnabled) {
      try {
        await navigator.clipboard.writeText([email,message].filter(Boolean).join('\n\n'))
        setNotice('copied')
      } catch { setNotice('manual') }
      return
    }
    setBusy(true);setNotice('')
    try {
      const response = await fetch('/api/contact',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({email,message,extra:form.get('extra')}),
        signal:AbortSignal.timeout(15000)
      })
      if (response.status===204) { current.reset(); setNotice('contactAccepted') }
      else {
        const {error} = await response.json()
        setNotice(['contactUnavailable','contactInvalid','contactWait','contactFailed','contactUncertain'].includes(error)
          ? error : 'contactFailed')
      }
    } catch {setNotice('contactUncertain')}
    finally {setBusy(false)}
  }
  return <section className="narrow">
    <Link className="back" to="/about"><ArrowLeft size={19}/>{t('about')}</Link>
    <h1>{t('contact')}</h1>
    <p>{t(config?.contactEnabled ? 'contactIntro' : 'draft')}</p>
    <PrivacyDetails/>
    <form className={styles.form} onSubmit={send} onChange={()=>setNotice('')}>
      <label>{t('email')}<input name="email" type="email" placeholder="you@example.com" autoComplete="email"
        maxLength={254} required={config?.contactEnabled} disabled={busy}/></label>
      <label>{t('message')}<textarea required name="message" rows={6} placeholder={t('placeholder')}
        maxLength={2000} disabled={busy}/></label>
      <input type="text" name="extra" tabIndex={-1} autoComplete="off" hidden/>
      <button className="primary" disabled={busy}>
        {!config?.contactEnabled && <Copy size={18}/>}
        {t(busy ? 'loading' : config?.contactEnabled ? 'contactSend' : 'copy')}
      </button>
      <p role="status">{notice && t(notice)}</p>
    </form>
    <Link className="textLink" to="/rules">{t('rules')}</Link>
  </section>
}
