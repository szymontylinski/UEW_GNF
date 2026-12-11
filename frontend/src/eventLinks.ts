export function eventLink(path:string,event?:string,parameters?:Record<string,string>) {
  const values = new URLSearchParams(parameters)
  if (event) values.set('event',event)
  return path+(values.size ? '?'+values : '')
}

export function participantUrl(origin:string,event?:string) {
  return new URL(eventLink('/quiz',event,{source:'qr'}),origin).href
}

export function eventParameter(search:string) {
  const value = new URLSearchParams(search).get('event')
  return value && /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i.test(value) ? value : undefined
}
