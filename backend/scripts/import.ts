import { readFile } from 'node:fs/promises'
import { pool } from '../src/db.js'
import { bankKinds, readBank, saveBank } from '../src/question-bank.js'

async function run() {
  const [kind, file, flag, ...extra] = process.argv.slice(2)
  if (!file || !bankKinds.safeParse(kind).success || (flag && flag !== '--commit') || extra.length) {
    throw new Error('Usage: npm run db:import -- <test|practice|competition> <file.csv> [--commit]')
  }
  const bank = bankKinds.parse(kind)
  const csv = new TextDecoder('utf-8', { fatal: true }).decode(await readFile(file))
  const questions = readBank(csv,bank)
  console.log('Validated', questions.length, kind, 'questions. First prompt:', questions[0].translations.en.prompt)
  if (!flag) return console.log('Preview only. Add --commit to save this version.')
  const result = await saveBank(bank,questions)
  console.log(result.existing ? 'This version already exists.' : 'Saved bank version ' + result.id)
}

run().catch(error => {
  console.error(error.message)
  process.exitCode = 1
}).finally(() => pool.end())
