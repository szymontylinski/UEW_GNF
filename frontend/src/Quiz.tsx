import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowRight, ChevronDown, ListChecks, RotateCcw, Shuffle } from 'lucide-react'
import { Artwork } from './Pages'
import styles from './Quiz.module.css'

type Question = { position: number, total: number, prompt: string, options: string[] }
type Result = { total: number, correct: number }
type Round = Question | Result
const key = 'gnf.preview'
let memoryId: string | null = null
function remember(id: string | null) {
  memoryId = id
  try {
    if (id) sessionStorage.setItem(key, id)
    else sessionStorage.removeItem(key)
  } catch { /* A blocked storage API should not prevent a quiz round. */ }
}
function getId() {
  try { return sessionStorage.getItem(key) } catch { return memoryId }
}

export function Quiz() {
  const { t, i18n } = useTranslation()
  const language = i18n.language
  const [count, setCount] = useState(25)
  const [id, setId] = useState(getId)
  const [round, setRound] = useState<Round>()
  const [loadedLanguage, setLoadedLanguage] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [available, setAvailable] = useState<number>()
  const [check, setCheck] = useState(0)
  const pending = useRef(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const position = round && 'position' in round ? round.position : undefined

  function reset() {
    remember(null)
    setId(null)
    setRound(undefined)
    setError('')
    setLoadedLanguage('')
    window.scrollTo(0,0)
  }

  async function request(action: 'start' | 'resume' | 'answer', choice?: number) {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setError('')
    const token = id || crypto.randomUUID()
    if (action === 'start') remember(token)
    try {
      const response = await fetch('/api/preview', {
        method:'POST', headers:{ 'Content-Type':'application/json' },
        body:JSON.stringify({action,id:token,language,count,position,choice}),
        signal: AbortSignal.timeout(12000)
      })
      if (!response.ok) {
        if (response.status === 404) { reset(); setError('expired'); return }
        if (response.status === 409) { reset(); setError('short'); return }
        throw new Error()
      }
      const data: Round = await response.json()
      setId(token)
      setRound(data)
      setLoadedLanguage(language)
    } catch {
      if (action === 'start') setId(token)
      setError('error')
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  useEffect(() => {
    if (id || available !== undefined) return
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 8000)
    let live = true
    fetch('/api/health', {signal:controller.signal}).then(async response => {
      if (!response.ok) throw new Error()
      const data = await response.json()
      if (live) setAvailable(data.testQuestions)
    }).catch(() => { if (live) setError('error') })
    return () => { live = false; clearTimeout(timer); controller.abort() }
  }, [id, check, available])

  // If the language changes during a submission, wait for the answer to commit
  // before resuming the same draw. Never display old options under a new locale.
  useEffect(() => {
    if (id && !busy && !error && loadedLanguage !== language) void request('resume')
  }, [id, busy, error, language, loadedLanguage])

  useEffect(() => {
    if (round) {
      heading.current?.focus({preventScroll:true})
      window.scrollTo(0,0)
    }
  }, [position, round?.total])

  if (error === 'error') return <section className="narrow">
    <h1>{t('title')}</h1>
    <p role="alert">{t('error')}</p>
    <button className="primary" onClick={() => {
      if (id) void request('resume')
      else { setError(''); setAvailable(undefined); setCheck(n => n+1) }
    }}>{t('retry')}</button>
    {id && <button className="textLink" onClick={reset}>{t('return')}</button>}
  </section>

  if (id && (!round || loadedLanguage !== language)) return <p className="narrow" role="status">{t('loading')}</p>
  if (!round) return <section className="hero">
    <Artwork/>
    <div>
      <p className="eyebrow">UEW &nbsp; / &nbsp; SAXION</p>
      <h1>{t('title')}</h1>
      {/* <p>{t('description')}</p> */}
      {error && <p role="alert">{t(error)}</p>}
      <div className={styles.controls}>
        <label><ListChecks size={20}/>{t('countLabel')}
          <select aria-label={t('countLabel')} disabled={busy} value={count} onChange={e => setCount(Number(e.target.value))}>
            {Array.from({length:11},(_,i) => <option key={i}>{20+i}</option>)}
          </select><ChevronDown size={17}/>
        </label>
        <small><Shuffle size={18}/>{available == null ? t('checking') :
          available < count ? t('short') : t('shuffle',{size:available})}</small>
      </div>
      <button className="primary" disabled={busy || !available || available < count}
        onClick={() => request('start')}>{busy ? t('loading') : t('start')}<ArrowRight size={19}/></button>
      <Link className="textLink" to="/rules">{t('rules')}</Link>
    </div>
  </section>

  if ('position' in round) return <section className={'narrow ' + styles.round}>
    <p className="eyebrow">{t('round')}</p>
    <strong>{t('position',{current:round.position,total:round.total})}</strong>
    <progress aria-label={t('round')} value={round.position} max={round.total}/>
    <h1 tabIndex={-1} ref={heading} aria-live="polite">{round.prompt}</h1>
    <div className={styles.choices}>
      {round.options.map((option,i) => <button key={i} disabled={busy} onClick={() => request('answer',i)}>
        <b>{'ABCD'[i]}</b><span>{option}</span>
      </button>)}
    </div>
    <small>{t('hint')}</small>
    <button className="textLink" disabled={busy} onClick={reset}>{t('end')}</button>
  </section>

  return <section className="hero">
    <Artwork/>
    <div className={styles.result}>
      <p className="eyebrow">{t('round')}</p>
      <h1 ref={heading} tabIndex={-1}>{t('done')}</h1>
      <h2>{t('result',{correct:round.correct,total:round.total})}</h2>
      <p>{t('private')}</p>
      <button className="primary" onClick={reset}><RotateCcw size={19}/>{t('again')}</button>
      <Link className="textLink" to="/about">{t('about')}</Link>
    </div>
  </section>
}
