import { useEffect, useRef, useState } from 'react'
import { Clock3 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import styles from './Quiz.module.css'

export type ReviewState = 'available'|'open'|'locked'|'expired'
type Item = {prompt:string; correct:string; selected:string|null; explanation:string|null}
type Review = {items:Item[]; expiresAt:number}

export function TimedReview({token,state,refresh}: {token:string; state:ReviewState; refresh:()=>void}) {
  const {t,i18n} = useTranslation()
  const [review,setReview] = useState<Review>()
  const [left,setLeft] = useState(0)
  const [status,setStatus] = useState('')
  const [busy,setBusy] = useState(false)
  const pending = useRef<AbortController|null>(null)
  useEffect(()=>()=>pending.current?.abort(),[])
  useEffect(()=>{
    if (state!=='locked') return
    const timer=setInterval(()=>{if (!document.hidden) refresh()},15_000)
    return ()=>clearInterval(timer)
  },[state,token])

  useEffect(()=>{
    if (!review) return
    const tick=()=>{
      const seconds = Math.max(0,Math.ceil((review.expiresAt-performance.now())/1000))
      setLeft(seconds)
      if (!seconds) {setReview(undefined);setStatus('reviewExpired')}
    }
    const timer = setInterval(tick,200)
    document.addEventListener('visibilitychange',tick)
    return ()=>{clearInterval(timer);document.removeEventListener('visibilitychange',tick)}
  },[review])

  async function open() {
    if (pending.current) return
    const request = new AbortController()
    pending.current = request
    setBusy(true);setStatus('')
    const start = performance.now()
    const timer = setTimeout(()=>request.abort(),10000)
    try {
      const response = await fetch('/api/quiz',{
        method:'POST',headers:{'Content-Type':'application/json'},signal:request.signal,
        body:JSON.stringify({action:'review',token,language:i18n.language})
      })
      const data = await response.json()
      if (!response.ok) {
        setStatus(data.error==='reviewLocked'||data.error==='reviewExpired' ? data.error : 'error')
        return
      }
      const remaining = Math.max(0,data.remainingMs-(performance.now()-start))
      if (!remaining) {setStatus('reviewExpired');return}
      setLeft(Math.ceil(remaining/1000))
      setReview({items:data.items,expiresAt:performance.now()+remaining})
    } catch {setStatus('error')}
    finally {
      clearTimeout(timer)
      pending.current=null
      setBusy(false)
    }
  }

  if (state==='locked') return <p className={styles.review}>{t('reviewLocked')}</p>
  if (state==='expired' || status==='reviewExpired') return <p role="status" className={styles.review}>{t('reviewExpired')}</p>
  return <section className={styles.review} aria-labelledby="review-heading">
    <h2 id="review-heading">{t('reviewAnswers')}</h2>
    {!review ? <>
      <p>{t('reviewWindow',{seconds:90})}</p>
      {status && <p role="status">{t(status)}</p>}
      <button className="textLink" type="button" onClick={()=>void open()} disabled={busy}>
        {t(busy ? 'loading' : state==='open' ? 'reviewContinue' : 'reviewOpen')}
      </button>
    </> : <>
      <p role="timer" className={styles.reviewTimer}><Clock3 size={18}/>{t('reviewTimeLeft',{seconds:left})}</p>
      <ol>{review.items.map(({prompt,correct,selected,explanation},i)=><li key={i}>
        <strong>{prompt}</strong><div>{t('reviewCorrect',{answer:correct})}</div>
        <div>{selected ? t('reviewSelected',{answer:selected}) : t('reviewMissed')}</div>
        {explanation && <p>{explanation}</p>}
      </li>)}</ol>
    </>}
  </section>
}
