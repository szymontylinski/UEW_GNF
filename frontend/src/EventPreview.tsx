import { useState } from 'react'
import { CalendarDays, Copy, ExternalLink, MonitorPlay } from 'lucide-react'
import { EventContent, type EventInfo } from './Competition'
import { eventLink, participantUrl } from './eventLinks'
import styles from './Organiser.module.css'

type Event = {
  id:string; name:string; question_count:number; opens_at:string; closes_at:string; time_zone:string
  is_demo:boolean; finalised_at:string|null
}
type Phase = EventInfo['phase']
const phases:Record<Phase,string> = {
  scheduled:'Before opening',open:'During registration',closed:'After last start',finished:'Event finished'
}

export function ScreenLink({id}: {id:string}) {
  return <a className={styles.editorButton} href={eventLink('/screen',id)} target="_blank" rel="noopener">
    <MonitorPlay size={18} aria-hidden="true"/>Open booth display
  </a>
}

export function EventPreview({value}: {value:Event}) {
  const [phase,setPhase] = useState<Phase>()
  const [notice,setNotice] = useState('')
  const closesAt = Date.parse(value.closes_at)
  const last = closesAt-(value.question_count*20+60)*1000
  const now = Date.now()
  const current:Phase = value.finalised_at || now>=closesAt ? 'finished' : now<Date.parse(value.opens_at)
    ? 'scheduled' : now>last ? 'closed' : 'open'
  const active = phase ?? current
  const event:EventInfo = {
    id:value.id,name:value.name,zone:value.time_zone,total:value.question_count,opensAt:value.opens_at,
    closesAt:value.closes_at,lastStart:new Date(last).toISOString(),eligible:active==='open',demo:value.is_demo,phase:active
  }
  const link = participantUrl(window.location.origin,value.id)
  async function copy() {
    try {
      await navigator.clipboard.writeText(link)
      setNotice('Participant link copied.')
    } catch {setNotice('Select the participant link and copy it manually.')}
  }

  return <div>
    <div className={styles.previewLinks}>
      <ScreenLink id={event.id}/>
      <a className={styles.editorButton} href={eventLink('/event',event.id)} target="_blank" rel="noopener">
        <ExternalLink size={17} aria-hidden="true"/>Open public event page
      </a>
    </div>
    <div className={styles.previewShare}>
      <label>Participant link<input value={link} readOnly onFocus={e=>e.currentTarget.select()}/></label>
      <button className={styles.editorButton} onClick={copy}><Copy size={17} aria-hidden="true"/>Copy link</button>
    </div>
    {notice && <p role="status">{notice}</p>}
    <div className={styles.editorLanguages} role="group" aria-label="Preview phase">
      {(Object.keys(phases) as Phase[]).map(item=><button key={item} type="button" aria-pressed={active===item}
        onClick={()=>setPhase(item)}>{phases[item]}</button>)}
    </div>
    <p className={styles.previewHint}><CalendarDays size={16}/>Preview only. The saved schedule controls what participants see.</p>
    <EventContent event={event} preview/>
  </div>
}
