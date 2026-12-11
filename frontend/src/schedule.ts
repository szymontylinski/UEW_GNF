export type Schedule = {date:string; time:string}
export type Occurrence = 'earlier'|'later'

function formatter(zone:string) {
  return new Intl.DateTimeFormat('en-GB',{
    timeZone:zone, calendar:'iso8601', numberingSystem:'latn', hourCycle:'h23',
    year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', second:'2-digit'
  })
}

function fieldsAt(instant:number, format:Intl.DateTimeFormat):Schedule {
  const part = Object.fromEntries(format.formatToParts(instant).map(({type,value})=>[type,value]))
  return {date:part.year.padStart(4,'0')+'-'+part.month+'-'+part.day,
    time:part.hour+':'+part.minute+':'+part.second}
}

export function asSchedule(value:string|number, zone:string):Schedule {
  return fieldsAt(new Date(value).valueOf(),formatter(zone))
}

export function scheduleOptions({date,time}:Schedule,zone:string):number[] {
  if (!/^\d{4}-\d\d-\d\d$/.test(date) || !/^\d\d:\d\d(?::\d\d)?$/.test(time)) return []
  const wallTime = date+'T'+(time.length===5 ? time+':00' : time)
  const wall = Date.parse(wallTime+'Z')
  if (!Number.isFinite(wall) || new Date(wall).toISOString().slice(0,19)!==wallTime) return []
  const format = formatter(zone)
  const offsets = new Set<number>()
  // Look on both sides of the selected date so a clock change can yield two offsets.
  for (const days of [-2,-1,0,1,2]) {
    const sample = wall + days*86_400_000
    const local = fieldsAt(sample,format)
    offsets.add(Date.parse(local.date+'T'+local.time+'Z')-sample)
  }
  return [...offsets].map(offset=>wall-offset).filter(instant=>{
    const checked = fieldsAt(instant,format)
    return checked.date+'T'+checked.time===wallTime
  }).sort((a,b)=>a-b)
}

export function originalOccurrence(value:string,options:number[]):Occurrence {
  return options.length>1 && Math.floor(Date.parse(value)/1000)===options.at(-1)!/1000 ? 'later':'earlier'
}
