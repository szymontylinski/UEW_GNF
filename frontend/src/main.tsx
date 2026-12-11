import { useEffect, useRef, useState, useId } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, NavLink, Route, Routes, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { CalendarDays, ChevronDown, ChevronRight, CircleCheck, CircleHelp, Leaf, Menu, MessageCircle, ScrollText, Trophy, UsersRound, X } from 'lucide-react'
import { languages, type Language } from './language'
import { setup, selectLanguage } from './i18n'
import './style.css'
import './motion.css'
import { CompetitionProvider, EventBanner, EventPage } from './Competition'
import { About, Contact, Rules } from './Pages'
import { Quiz } from './Quiz'
import { TimedQuiz } from './TimedQuiz'
import { Leaderboard } from './Leaderboard'
import { BoothDisplay } from './BoothDisplay'
import { Organiser } from './Organiser'
import { SiteServices } from './SiteServices'
import '@fontsource/barlow-condensed/700.css'
import '@fontsource/dm-sans/400.css'
import '@fontsource/dm-sans/500.css'
import '@fontsource/dm-sans/700.css'
import styles from './Navigation.module.css'

const navItems = [
  ['about',UsersRound],['event',CalendarDays],['quiz',CircleHelp],['leaderboard',Trophy],
  ['rules',ScrollText],['contact',MessageCircle]
] as const
const pages = navItems.map(([page])=>page)
const codes = Object.keys(languages) as Language[]
const brand = 'Give Nature a Future'

function Brand({close}: {close?: () => void}) {
  const [missing,setMissing] = useState(false)
  return <Link className={styles.brand} to="/" onClick={close}>
    <span aria-hidden="true">{missing ? <Leaf size={25}/> :
      <img src="/GNF_Logo.JPG" alt="" width="62" height="62" onError={()=>setMissing(true)}/>}</span>{brand}
  </Link>
}

function LanguagePicker() {
  const { t, i18n } = useTranslation()
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const languageCode = i18n.language.toUpperCase()
  const listId = useId()
  const {pathname} = useLocation()
  useEffect(() => setOpen(false), [pathname])
  useEffect(() => {
    if (!open) return
    const outside = (e: Event) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
    }
  }, [open])
  function close() {
    setOpen(false)
    trigger.current?.focus()
  }
  return <div className={styles.language} ref={root} onKeyDown={e => {
    if (open && e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      close()
    }
  }}>
    <button ref={trigger} type="button" className={styles.picker} aria-expanded={open}
      aria-label={t('language') + ' · ' + languageCode} aria-controls={listId}
      onClick={() => setOpen(!open)}>
      {languageCode}<ChevronDown size={18}/>
    </button>
    <div id={listId} hidden={!open} className={styles.options} role="group" aria-label={t('language')}>
      {codes.map(code => <button key={code} lang={code} aria-pressed={code === i18n.language}
        onClick={() => { selectLanguage(code); close() }}>
        {languages[code]}{code === i18n.language && <CircleCheck size={17}/>}
      </button>)}
    </div>
  </div>
}

function Header() {
  const { t, i18n } = useTranslation()
  const dialog = useRef<HTMLDialogElement>(null)
  const {pathname} = useLocation()
  function close() { dialog.current?.close() }
  useEffect(close, [pathname])
  useEffect(() => {
    const desktop = matchMedia('(min-width: 901px)')
    desktop.addEventListener('change', close)
    return () => desktop.removeEventListener('change', close)
  }, [])
  const url = (page: string) => page === 'about' && pathname === '/' ? '/' : '/' + page
  return <>
    <header className={styles.top} data-sticky={pathname!=='/organiser' || undefined}>
      <div className={styles.inner}>
        <Brand/>
        <nav aria-label={t('navigation')} className={styles.desktop}>
          {navItems.slice(0,4).map(([page,Icon])=>
            <NavLink key={page} to={url(page)}><Icon size={18} aria-hidden="true"/>{t(page)}</NavLink>)}
        </nav>
        <LanguagePicker/>
        <button className={styles.toggle} aria-label={t('open')} aria-haspopup="dialog"
          onClick={() => dialog.current?.showModal()}><Menu size={20}/></button>
      </div>
      <EventBanner/>
    </header>
    <dialog ref={dialog} className={styles.dialog} aria-labelledby="menu-title">
      <div className={styles.top}><div className={styles.inner}>
        <Brand close={close}/><LanguagePicker/>
        <button className={styles.toggle} aria-label={t('close')} onClick={close}><X size={21}/></button>
      </div></div>
      <div className={styles.menu}>
        <h2 id="menu-title">{t('menu')}</h2>
        <nav aria-label={t('navigation')}>
          {navItems.map(([page,Icon]) => <NavLink key={page} to={url(page)} onClick={close}>
            <Icon size={19} aria-hidden="true"/><span>{t(page)}</span><ChevronRight size={17} aria-hidden="true"/>
          </NavLink>)}
        </nav>
        <p className="eyebrow">{t('language')}</p>
        {codes.map(code => <button key={code} lang={code} aria-pressed={i18n.language === code}
          onClick={() => { selectLanguage(code); close() }}>
          {languages[code]}{code === i18n.language && <CircleCheck size={20}/>}
        </button>)}
        <button className="textLink" onClick={close}>{t('close')}</button>
      </div>
    </dialog>
  </>
}

function App() {
  const {pathname, search} = useLocation()
  const { t } = useTranslation()
  const main = useRef<HTMLElement>(null)
  const screen = /^\/screen\/?$/.test(pathname)
  const key = screen ? 'boothDisplay' : pathname.replace(/\/$/,'') === '/organiser' ? 'organiser' : pathname === '/' ? 'about' : pages.find(p => '/' + p === pathname.toLowerCase().replace(/\/$/, '')) || 'notFound'
  useEffect(() => { document.title = t(key) + ' — ' + brand }, [key, t])
  useEffect(() => {
    window.scrollTo(0,0)
    main.current?.focus({ preventScroll: true })
  }, [pathname])
  if (screen) return <main className="booth-main" tabIndex={-1} ref={main}><BoothDisplay/></main>
  return <>
    <a className={styles.skip} href="#main">{t('skip')}</a>
    <Header/>
    <main id="main" tabIndex={-1} ref={main}>
      <Routes>
        <Route path="/" element={<About/>}/>
        <Route path="/about" element={<About/>}/>
        <Route path="/event" element={<EventPage/>}/>
        <Route path="/quiz" element={new URLSearchParams(search).get('preview') === '1' ? <Quiz/> : <TimedQuiz/>}/>
        <Route path="/leaderboard" element={<Leaderboard/>}/>
        <Route path="/organiser" element={<Organiser/>}/>
        <Route path="/rules" element={<Rules/>}/>
        <Route path="/contact" element={<Contact/>}/>
        <Route path="*" element={<section className="narrow">
          <h1>404 · {t('notFound')}</h1><Link className="primary" to="/">{t('about')}</Link>
        </section>}/>
      </Routes>
    </main>
    <footer className={styles.footer}><div className={styles.inner}>
      <Link to="/">{brand}</Link>
      <Link to="/rules">{t('rules')}</Link>
      <Link to="/contact">{t('contact')}</Link>
    </div></footer>
  </>
}

void setup().then(() => createRoot(document.getElementById('root')!).render(<BrowserRouter><CompetitionProvider><SiteServices><App/></SiteServices></CompetitionProvider></BrowserRouter>))
