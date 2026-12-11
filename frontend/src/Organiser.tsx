import { useEffect, useState, type FormEvent } from 'react'
import { CalendarDays, Database, LayoutDashboard, LogOut, Settings2, Trophy, Users } from 'lucide-react'
import { asSchedule, originalOccurrence, scheduleOptions, type Occurrence, type Schedule } from './schedule'
import { QuestionEditor } from './QuestionEditor'
import { EventPreview, ScreenLink } from './EventPreview'
import s from './Organiser.module.css'

type Event = {
  id:string; name:string; bank_id:number; question_count:number; prize_places:number
  opens_at:string; closes_at:string; time_zone:string; ranking_mode:string
  locked:boolean; is_demo:boolean; finalised_at:string|null; ranked:number; in_progress:number
}
type Bank = {id:number; kind:string; size:number; is_demo:boolean}
type Data = {events:Event[]; banks:Bank[]; winnerMailEnabled:boolean}
type Participant = {id:string; nickname:string; university:string; finished_at:string|null}
type MailStatus = 'sending'|'accepted'|'failed'|'uncertain'
type Row = {
  attempt_id:string; nickname:string; university:string; points:number; place:number
  mail_status:MailStatus|null; provider_request:string|null; provider_email:string|null
  board:string; prize:number|null; pending:boolean; slots:number; draw_note:string|null; hidden:boolean
}
type Api = <T>(path:string,body?:object)=>Promise<T>
const tabs = [
  ['Overview',LayoutDashboard], ['Event preview',CalendarDays], ['Question bank',Database], ['Settings',Settings2], ['Participants',Users], ['Winners',Trophy]
] as const
const format = (date:string,zone:string) => new Intl.DateTimeFormat('en-GB',{
  dateStyle:'medium',timeStyle:'short',timeZone:zone
}).format(new Date(date))

async function call<T>(path:string, body?:object, token?:string):Promise<T> {
  const headers:Record<string,string> = {}
  if (token) headers.Authorization = 'Bearer '+token
  if (body) headers['Content-Type'] = 'application/json'
  const response = await fetch('/api/organiser'+path,{
    headers,method:body ? 'POST' : 'GET',body:body ? JSON.stringify(body) : undefined
  })
  if (response.status===204) return undefined as T
  const json = await response.json().catch(()=>({}))
  if (!response.ok) throw new Error(json.error || 'The organiser request failed.')
  return json
}

export function Organiser() {
  const [token,setToken] = useState('')
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)
  const [data,setData] = useState<Data>()
  const [rows,setRows] = useState<Row[]>([])
  const [people,setPeople] = useState<Participant[]>([])
  const [selected,setSelected] = useState('')
  const [editing,setEditing] = useState<number>()
  const [tab,setTab] = useState<(typeof tabs)[number][0]>('Overview')
  const event = data?.events.find(e=>e.id===selected)
  const pendingDraw = rows.some(row=>row.pending)
  const api:Api = (path,body) => call(path,body,token)
  function logOut() {
    setToken(''); setData(undefined); setRows([]); setPeople([]); setSelected(''); setEditing(undefined); setError('')
  }

  useEffect(()=>{
    if (!token) return
    let cancelled = false
    const refresh = async () => {
      try {
        const [dashboard,results,participants] = await Promise.all([
          call<Data>('/dashboard',undefined,token),
          selected && (tab==='Overview'||tab==='Winners')
            ? call<Row[]>('/results/'+selected,undefined,token) : Promise.resolve([]),
          selected && tab==='Participants' ? call<Participant[]>('/participants/'+selected,undefined,token) : Promise.resolve([])
        ])
        if (cancelled) return
        setData(dashboard)
        setRows(results)
        setPeople(participants)
      } catch (e) {
        if (cancelled) return
        const msg = (e as Error).message
        if (msg==='Sign in again.') logOut()
        setError(msg)
      }
    }
    void refresh()
    const timer = setInterval(refresh,3500)
    return () => { cancelled=true; clearInterval(timer) }
  },[token,selected,tab])

  useEffect(()=>{
    if (data?.events.length && !selected && tab!=='Settings') setSelected(data.events[0].id)
  },[data,selected,tab])

  async function action(fn:()=>Promise<void>) {
    setBusy(true);setError('')
    try { await fn() }
    catch (e) {
      const msg = (e as Error).message
      if (msg==='Sign in again.') logOut()
      setError(msg)
    } finally { setBusy(false) }
  }

  function remove(type:'competition'|'bank'|'attempt',id:string|number,label:string) {
    const message = {
      competition:'Delete '+label+' and all its attempts, standings and prize records?',
      bank:'Delete question bank '+label+'?',
      attempt:'Delete the attempt by '+label+'? Any associated score and prize record will be removed.'
    }[type]
    if (!window.confirm(message)) return
    void action(async()=>{
      await api('/remove',{type,id})
      setData(await api('/dashboard'))
      if (type==='competition') { setSelected(''); setRows([]); setPeople([]) }
      if (type==='attempt' && event) {
        setRows(current=>current.filter(row=>row.attempt_id!==id))
        setPeople(current=>current.filter(row=>row.id!==id))
      }
    })
  }

  if (!token) return <section className="narrow">
    <h1>Organiser</h1>
    <form className={s.form} onSubmit={e=>{
      e.preventDefault()
      const key = new FormData(e.currentTarget).get('secret')
      void action(async()=>setToken((await call<{token:string}>('/login',{secret:key})).token))
    }}>
      <label>Organiser key<input type="password" name="secret" required autoComplete="current-password"/></label>
      {error && <p role="alert">{error}</p>}
      <button className="primary" disabled={busy}>Sign in</button>
    </form>
  </section>

  return <section className={s.layout}>
    <aside className={s.sidebar}>
      <p className="eyebrow">Organiser</p>
      <nav aria-label="Organiser navigation">
        {tabs.map(([label,Icon])=><button key={label} aria-current={tab===label ? 'page' : undefined}
          onClick={()=>{setRows([]);setPeople([]);setError('');setTab(label)}}><Icon size={18}/>{label}</button>)}
      </nav>
      <button className={s.signOut} onClick={()=>void action(async()=>{
        await api('/logout',{}); logOut()
      })}><LogOut size={18}/>Sign out</button>
    </aside>
    <div className={s.content}>
      <h1>{tab}</h1>
      {error && <p role="alert">{error}</p>}
      {!data && <p>Loading competitions…</p>}
      {data && <>
        {tab!=='Question bank' && <label className={s.event}>Competition
          <select value={selected} onChange={e=>{setRows([]);setPeople([]);setError('');setSelected(e.target.value)}}>
            <option value="">{tab==='Settings' ? 'New competition' : 'Choose a competition'}</option>
            {data.events.map(item=><option key={item.id} value={item.id}>{item.name}{item.is_demo?' · Demo':''}</option>)}
          </select>
        </label>}
        {tab==='Overview' && event && <>
          <p>Closes {format(event.closes_at,event.time_zone)} · {event.time_zone}</p>
          <div className={s.previewLinks}><ScreenLink id={event.id}/></div>
          <div className={s.metrics}>
            <div>Ranked players<strong>{event.ranked}</strong></div>
            <div>In progress<strong>{event.in_progress}</strong></div>
            <div>Questions per quiz<strong>{event.question_count}</strong></div>
          </div>
          <h2>{event.finalised_at ? 'Final standings' : 'Live standings'}</h2>
          <Results rows={rows} showPrizes={false} toggle={row=>void action(async()=>{
            await api('/nickname',{attempt:row.attempt_id,hidden:!row.hidden})
            setRows(await api('/results/'+event.id))
          })}/>
        </>}
        {tab==='Event preview' && event && <EventPreview key={event.id} value={event}/>}
        {tab==='Question bank' && editing!==undefined && <QuestionEditor key={editing} id={editing}
          api={api} close={()=>setEditing(undefined)} saved={async()=>setData(await api('/dashboard'))}/>}
        {tab==='Question bank' && editing===undefined && <ImportBanks edit={bank=>setEditing(bank.id)} banks={data.banks} busy={busy} remove={bank=>remove('bank',bank.id,'version '+bank.id)} submit={(csv,bank,commit,done)=>void action(async()=>{
          const result = await api<{size:number,id?:number,existing?:boolean}>('/import',{csv,bank,commit})
          if (commit) setData(await api('/dashboard'))
          done(result)
        })}/>}
        {tab==='Settings' && <EditSettings key={selected} event={event} banks={data.banks} busy={busy} save={values=>void action(async()=>{
          const {id} = await api<{id:string}>('/settings',values)
          setData(await api('/dashboard'))
          setSelected(id)
        })}/>}
        {tab==='Settings' && event && <button className={s.danger} disabled={busy}
          onClick={()=>remove('competition',event.id,event.name)}>Delete competition</button>}
        {tab==='Participants' && event && <>
          <h2>Competition attempts</h2>
          {people.length ? <div className={s.tableWrap}><table>
            <thead><tr><th>Nickname</th><th>University</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>{people.map(person=><tr key={person.id}>
              <td>{person.nickname}</td><td>{person.university}</td>
              <td>{person.finished_at ? 'Finished' : 'In progress'}</td>
              <td><button className={s.danger} disabled={busy}
                onClick={()=>remove('attempt',person.id,person.nickname)}>Delete attempt</button></td>
            </tr>)}</tbody>
          </table></div> : <p>No attempts yet.</p>}
        </>}
        {tab==='Winners' && event && (event.finalised_at ? <>
          <h2>Prize places</h2>
          <Results rows={rows.filter(row=>row.prize!==null || row.pending)} showPrizes/>
          {!event.is_demo && <section>
            <h2>Winner notifications</h2>
            <p>{pendingDraw ? 'Finish all prize draws before sending notifications.' : data.winnerMailEnabled ? 'Send an individual message in each winner’s quiz language.' :
              'Configure the mail service to enable winner notifications.'}</p>
            {rows.filter(row=>row.prize!==null).map(row=><div className={s.notification} key={row.attempt_id}>
              <div><strong>{row.nickname} · {row.university}</strong>
                <p>{row.mail_status ? {
                  sending:'Sending…', accepted:'Accepted by SMTP2GO', failed:'Rejected by SMTP2GO',
                  uncertain:'Status uncertain. Check the provider before contacting this winner again.'
                }[row.mail_status] : 'Ready to send'}</p>
                {row.provider_request && <small>Request {row.provider_request}</small>}
                {row.provider_email && <small>Message {row.provider_email}</small>}
              </div>
              {(!row.mail_status || row.mail_status==='failed') && <button className={s.small}
                disabled={busy || pendingDraw || !data.winnerMailEnabled} onClick={()=>{
                  if (!window.confirm('Send the prize notification to '+row.nickname+'?')) return
                  void action(async()=>{
                    await api('/winner-mail',{event:event.id,attempt:row.attempt_id})
                    setRows(await api('/results/'+event.id))
                  })
                }}>{row.mail_status==='failed'?'Retry email':'Send email'}</button>}
            </div>)}
          </section>}
          {rows.filter((row,i)=>row.pending && rows.findIndex(other=>other.pending && other.board===row.board && other.place===row.place)===i)
            .map(group=><Draw key={group.board+group.place}
              rows={rows.filter(r=>r.pending && r.board===group.board && r.place===group.place)} busy={busy}
              save={(winners,note)=>void action(async()=>{
                await api('/draw',{event:event.id,board:group.board,place:group.place,winners,note})
                setRows(await api('/results/'+event.id))
              })}/>)}
          {rows.filter((row,i)=>row.draw_note && rows.findIndex(other=>other.draw_note && other.board===row.board && other.place===row.place)===i)
            .map(row=><p className={s.info} key={row.board+row.place}>Draw record · {row.board} · Rank {row.place} · {row.draw_note}</p>)}
        </> : <p>Prize places are calculated at the scheduled close.</p>)}
      </>}
    </div>
  </section>
}

function Results({rows,showPrizes,toggle}: {rows:Row[],showPrizes:boolean,toggle?:(row:Row)=>void}) {
  if (!rows.length) return <p>No eligible results yet.</p>
  return <div className={s.tableWrap}><table>
    <thead><tr><th>{showPrizes?'Prize place':'Rank'}</th><th>Nickname</th><th>University</th><th>Points</th>
      {toggle && <th>Public name</th>}</tr></thead>
    <tbody>{rows.map(row=><tr key={row.attempt_id}>
      <td>{showPrizes ? row.prize ?? 'Draw pending' : row.place}</td>
      <td>{row.nickname}</td><td>{row.university}</td><td>{row.points.toLocaleString('en-GB')}</td>
      {toggle && <td><button className={s.small} onClick={()=>toggle(row)}>{row.hidden?'Restore':'Hide'}</button></td>}
    </tr>)}</tbody>
  </table></div>
}

function fieldData(e:FormEvent<HTMLFormElement>) {
  e.preventDefault()
  return new FormData(e.currentTarget)
}

function EditSettings({event,banks,busy,save}: {event?:Event,banks:Bank[],busy:boolean,save:(values:object)=>void}) {
  const locked = event?.locked || event?.is_demo
  const official = banks.filter(bank=>bank.kind==='competition' && !bank.is_demo)
  const [count,setCount] = useState(event?.question_count ?? 25)
  const [zone,setZone] = useState(event?.time_zone ?? 'Europe/Warsaw')
  const [start,setStart] = useState<Schedule>(()=>event ? asSchedule(event.opens_at,event.time_zone) : {date:'',time:'09:00'})
  const [end,setEnd] = useState<Schedule>(()=>event ? asSchedule(event.closes_at,event.time_zone) : {date:'',time:'20:00'})
  const [startOccurrence,setStartOccurrence] = useState<Occurrence>(()=>event
    ? originalOccurrence(event.opens_at,scheduleOptions(start,event.time_zone)) : 'earlier')
  const [endOccurrence,setEndOccurrence] = useState<Occurrence>(()=>event
    ? originalOccurrence(event.closes_at,scheduleOptions(end,event.time_zone)) : 'earlier')
  const timeZone = zone.trim()
  const seconds = count*20+60
  let starts:number[] = [], ends:number[] = []
  let validZone = true
  try {
    new Intl.DateTimeFormat('en-GB',{timeZone})
    starts = scheduleOptions(start,timeZone)
    ends = scheduleOptions(end,timeZone)
  } catch { validZone = false }
  const opens = startOccurrence==='later' ? starts.at(-1) : starts[0]
  const closes = endOccurrence==='later' ? ends.at(-1) : ends[0]
  const last = closes === undefined ? undefined : closes-seconds*1000
  const enoughTime = opens!==undefined && last!==undefined && opens<last

  function quickStart() {
    const next = Math.ceil((Date.now()+180_000)/60_000)*60_000
    const local = asSchedule(next,timeZone)
    setStart(local)
    setStartOccurrence(originalOccurrence(new Date(next).toISOString(),scheduleOptions(local,timeZone)))
    if (closes===undefined || closes-next<=seconds*1000) {
      const finish = next+60*60_000
      const localEnd = asSchedule(finish,timeZone)
      setEnd(localEnd)
      setEndOccurrence(originalOccurrence(new Date(finish).toISOString(),scheduleOptions(localEnd,timeZone)))
    }
  }
  return <form className={s.form} onSubmit={e=>{
    const f = fieldData(e)
    if (opens===undefined || closes===undefined || !enoughTime) return
    save({id:event?.id,name:f.get('name'),bank:Number(f.get('bank')),mode:f.get('mode'),prizes:Number(f.get('prizes')),
      start:new Date(opens).toISOString(),end:new Date(closes).toISOString(),zone:timeZone,count})
  }}>
    {locked && <p>Settings are locked for this competition.</p>}
    <fieldset disabled={busy||locked} className={s.grid}>
      <label>Competition name<input name="name" required maxLength={100} defaultValue={event?.name}/></label>
      <label>Competition bank<select required name="bank" defaultValue={event?.bank_id ?? ''}>
        <option value="">Select a bank</option>
        {official.map(bank=><option key={bank.id} value={bank.id} disabled={bank.size<=count}>Version {bank.id} · {bank.size} questions</option>)}
        {event?.is_demo && <option value={event.bank_id}>Demo bank</option>}
      </select></label>
      <label>Leaderboard mode<select name="mode" defaultValue={event?.ranking_mode ?? 'combined'}>
        <option value="combined">Combined universities</option><option value="university">Separate universities</option>
      </select></label>
      <label>Prize places per leaderboard<input type="number" min={1} max={100} name="prizes" required defaultValue={event?.prize_places ?? 3}/></label>
      <label>Time zone<input name="zone" required value={zone} onChange={e=>setZone(e.target.value)}
        list="schedule-zones" aria-invalid={!validZone || undefined}/></label>
      <datalist id="schedule-zones"><option value="Europe/Warsaw"/><option value="Europe/Amsterdam"/><option value="UTC"/></datalist>
      <label>Questions per attempt<input type="number" required min={20} max={30} value={count} onChange={e=>setCount(Number(e.target.value))}/></label>
      <ScheduleFields legend="Opening" value={start} onChange={setStart} options={starts}
        occurrence={startOccurrence} choose={setStartOccurrence} validZone={validZone}/>
      <ScheduleFields legend="Closing" value={end} onChange={setEnd} options={ends}
        occurrence={endOccurrence} choose={setEndOccurrence} validZone={validZone}/>
      {!locked && <button type="button" className={s.small} disabled={!validZone} onClick={quickStart}>
        Open in about 3 minutes
      </button>}
    </fieldset>
    {!validZone && <p role="alert">Enter a time zone such as Europe/Warsaw.</p>}
    {opens!==undefined && closes!==undefined && !enoughTime &&
      <p role="alert">Choose a closing time more than {Math.floor(seconds/60)} min {seconds%60} s after opening.</p>}
    <p className={s.info}>Times use the selected time zone. The bank needs at least {count+1} questions.
      {last!==undefined && ' Last start: '+new Intl.DateTimeFormat('en-GB',{
        timeZone,dateStyle:'medium',timeStyle:'medium'
      }).format(last)+' ('+timeZone+').'}
    </p>
    {!locked && <button className="primary" disabled={busy || !official.length || !enoughTime}>Save settings</button>}
  </form>
}

function ScheduleFields({legend,value,onChange,options,occurrence,choose,validZone}: {
  legend:string; value:Schedule; onChange:(value:Schedule)=>void; options:number[];
  occurrence:Occurrence; choose:(value:Occurrence)=>void; validZone:boolean
}) {
  const missing = validZone && !!value.date && !!value.time && !options.length
  return <fieldset className={s.scheduleFields}>
    <legend>{legend}</legend>
    <div>
      <label>{legend} date<input type="date" required value={value.date} aria-invalid={missing || undefined}
        onChange={e=>{onChange({...value,date:e.target.value});choose('earlier')}}/></label>
      <label>{legend} time<input type="time" required step={1} value={value.time} aria-invalid={missing || undefined}
        onChange={e=>{onChange({...value,time:e.target.value});choose('earlier')}}/></label>
    </div>
    {missing && <p role="alert">This local time does not exist in the selected time zone.</p>}
    {options.length>1 && <label>Occurrence after the clock change
      <select value={occurrence} onChange={e=>choose(e.target.value as Occurrence)}>
        <option value="earlier">First occurrence · {new Date(options[0]).toISOString().slice(11,19)} UTC</option>
        <option value="later">Second occurrence · {new Date(options.at(-1)!).toISOString().slice(11,19)} UTC</option>
      </select>
    </label>}
  </fieldset>
}

function ImportBanks({banks,busy,submit,remove,edit}: {
  banks:Bank[],busy:boolean,remove:(bank:Bank)=>void,edit:(bank:Bank)=>void,
  submit:(csv:string,bank:string,commit:boolean,done:(result:{size:number,id?:number,existing?:boolean})=>void)=>void
}) {
  const [csv,setCsv] = useState('')
  const [bank,setBank] = useState('competition')
  const [notice,setNotice] = useState('')
  const [valid,setValid] = useState(false)
  const finish = (result:{size:number,id?:number,existing?:boolean}) => {
    setValid(!result.id)
    setNotice(result.id ? (result.existing ? 'This version already exists. ' : 'Imported. ')+'Bank version '+result.id
      : result.size+' questions validated. Confirm to save this version.')
  }
  return <>
    <div className={s.tableWrap}><table>
      <thead><tr><th>Version</th><th>Bank</th><th>Questions</th><th>Action</th></tr></thead>
      <tbody>{banks.map(b=><tr key={b.id}><td>{b.id}</td><td>{b.kind}{b.is_demo?' · Demo':''}</td><td>{b.size}</td><td><div className={s.editorActions}><button type="button" className={s.small} disabled={busy} onClick={()=>edit(b)}>Edit questions</button>
        <button type="button" className={s.danger} disabled={busy} onClick={()=>remove(b)}>Delete bank</button></div></td></tr>)}</tbody>
    </table></div>
    <h2>Import CSV</h2>
    <form className={s.form} onSubmit={e=>{e.preventDefault();submit(csv,bank,false,finish)}}>
      <label>Bank type<select value={bank} disabled={busy} onChange={e=>{setBank(e.target.value);setValid(false);setNotice('')}}>
        <option value="competition">Competition</option><option value="practice">Practice</option><option value="test">Test</option>
      </select></label>
      <label>UTF-8 CSV file<input type="file" accept=".csv,text/csv" required disabled={busy} onChange={async e=>{
        const file = e.target.files?.[0]
        setValid(false);setCsv('');setNotice('')
        if (!file) return
        if (file.size>500_000) { setNotice('Choose a CSV smaller than 500 KB.'); return }
        try { setCsv(new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer())) }
        catch { setNotice('Select a valid UTF-8 CSV file.') }
      }}/></label>
      <p role="status">{notice}</p>
      <button className="primary" disabled={busy||!csv}>Validate CSV</button>
      {valid && <button type="button" className="textLink" disabled={busy} onClick={()=>submit(csv,bank,true,finish)}>Confirm import</button>}
    </form>
  </>
}

function Draw({rows,busy,save}: {rows:Row[],busy:boolean,save:(winners:string[],note:string)=>void}) {
  const [winners,setWinners] = useState<string[]>([])
  const first = rows[0]
  return <form className={s.form} onSubmit={e=>save(winners,String(fieldData(e).get('note')))}>
    <h2>Prize draw · {first.board} · Rank {first.place}</h2>
    <p>Select {first.slots} winner(s) in draw order and record how the draw was conducted.</p>
    {rows.map(row=><label className={s.check} key={row.attempt_id}>
      <input type="checkbox" checked={winners.includes(row.attempt_id)} onChange={e=>{
        setWinners(current=>e.target.checked ? [...current,row.attempt_id] : current.filter(id=>id!==row.attempt_id))
      }}/>{row.nickname} · {row.university}
      {winners.includes(row.attempt_id) && ' · Prize '+(first.place+winners.indexOf(row.attempt_id))}
    </label>)}
    <label>Draw record<textarea name="note" minLength={8} maxLength={1000} required rows={3}/></label>
    <button className="primary" disabled={busy||winners.length!==first.slots}>Record draw</button>
  </form>
}
