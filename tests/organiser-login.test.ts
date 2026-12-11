import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test } from 'node:test'
import express from 'express'

// The router protects its own routes. These login tests never connect to a database.
process.env.DATABASE_URL ||= 'postgresql://test:test@127.0.0.1:1/test'

test('organiser login accepts any non-empty configured password exactly as entered', async () => {
  const cases = ['x', ' Żółć ', 'a'.repeat(64), '']
  for (const [index,secret] of cases.entries()) {
    process.env.ORGANISER_SECRET = secret
    const location = new URL('../backend/src/organiser.ts',import.meta.url)
    location.searchParams.set('case',String(index))
    const {organiser} = await import(location.href)
    const app = express().use('/organiser',organiser)
    const server = app.listen(0,'127.0.0.1')
    try {
      await once(server,'listening')
      const address = server.address()
      assert(address && typeof address!=='string')
      const base = 'http://127.0.0.1:'+address.port+'/organiser'
      const post = (path:string,body:object,token?:string) => fetch(base+path,{
        method:'POST',headers:{'Content-Type':'application/json',...(token ? {Authorization:'Bearer '+token} : {})},
        body:JSON.stringify(body)
      })
      const wrong = await post('/login',{secret:secret+'x'})
      assert.equal(wrong.status,secret ? 401 : 503)
      await wrong.text()
      const valid = await post('/login',{secret})
      assert.equal(valid.status,secret ? 200 : 503)
      const result = await valid.json()
      if (secret) {
        assert.match(result.token,/^[a-f0-9]{64}$/)
        assert.equal((await post('/logout',{},result.token)).status,204)
        assert.equal((await fetch(base+'/dashboard',{headers:{Authorization:'Bearer '+result.token}})).status,401)
      }
    } finally {
      await new Promise<void>((resolve,reject)=>server.close(error=>error ? reject(error) : resolve()))
    }
  }
})
