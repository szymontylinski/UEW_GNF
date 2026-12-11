import assert from 'node:assert/strict'
import { test } from 'node:test'
import { asSchedule, originalOccurrence, scheduleOptions } from '../frontend/src/schedule.js'

const iso = (value:number[])=>value.map(v=>new Date(v).toISOString())

test('calendar hours belong to the selected timezone, in winter and summer',()=>{
  assert.deepEqual(iso(scheduleOptions({date:'2026-12-11',time:'20:20'},'Europe/Warsaw')),
    ['2026-12-11T19:20:00.000Z'])
  assert.deepEqual(iso(scheduleOptions({date:'2027-07-11',time:'20:20:15'},'Europe/Warsaw')),
    ['2027-07-11T18:20:15.000Z'])
  assert.deepEqual(asSchedule('2026-12-11T19:20:31.000Z','Europe/Warsaw'),
    {date:'2026-12-11',time:'20:20:31'})
})

test('DST gaps cannot be saved and repeated hours keep both options',()=>{
  assert.deepEqual(scheduleOptions({date:'2027-03-28',time:'02:30'},'Europe/Warsaw'),[])
  const options = scheduleOptions({date:'2027-10-31',time:'02:30'},'Europe/Warsaw')
  assert.deepEqual(iso(options),['2027-10-31T00:30:00.000Z','2027-10-31T01:30:00.000Z'])
  assert.equal(originalOccurrence('2027-10-31T01:30:00.000Z',options),'later')
})

test('invalid dates are rejected and fractional UTC offsets work',()=>{
  assert.deepEqual(scheduleOptions({date:'2027-02-29',time:'14:30'},'UTC'),[])
  assert.deepEqual(iso(scheduleOptions({date:'2027-01-01',time:'00:20'},'Asia/Kathmandu')),
    ['2026-12-31T18:35:00.000Z'])
})
