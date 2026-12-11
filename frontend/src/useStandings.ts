import { useEffect, useState } from 'react'

export type Board = 'combined'|'UEW'|'Saxion'
export type Person = {place:number; points:number; nickname:string|null; avatarKey:string; board:Board; total:number}
type Snapshot = {id:string; name:string; mode:string; state:'live'|'closing'|'final'; demo:boolean; closesAt:string; entries:Person[]}
export const standingsEndpoint = '/api/standings'

export function useStandings(event:string|undefined) {
  const [snapshot,setSnapshot] = useState<{event:string|undefined; data:Snapshot|null}>()
  const [connected,setConnected] = useState(false)
  useEffect(()=>{
    setConnected(false)
    const query = event ? '?event='+encodeURIComponent(event) : ''
    const stream = new EventSource(standingsEndpoint+'/stream'+query)
    stream.onmessage = ({data})=>{
      setSnapshot({event,data:JSON.parse(data)})
      setConnected(true)
    }
    stream.onerror = ()=>setConnected(false)
    return ()=>stream.close()
  },[event])
  return {data:snapshot?.event===event ? snapshot?.data : undefined,connected}
}
