import { randomInt } from 'node:crypto'
import type { PoolClient } from 'pg'
import { z } from 'zod'
import { transaction } from './db.js'

const locale = z.enum(['en', 'pl', 'nl'])
export const requestSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('start'), id: z.uuid(), language: locale, count: z.int().min(20).max(30) }),
  z.object({ action: z.literal('resume'), id: z.uuid(), language: locale }),
  z.object({ action: z.literal('answer'), id: z.uuid(), language: locale,
    position: z.int().min(1).max(30), choice: z.int().min(0).max(3) })
])

type Command = z.infer<typeof requestSchema>
export class PreviewError extends Error {
  constructor(public status: number, message: string) {
    super(message)
  }
}

function shuffle() {
  const options = ['A', 'B', 'C', 'D']
  for (let i = options.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    const item = options[i]
    options[i] = options[j]
    options[j] = item
  }
  return options.join('')
}

async function start(db: PoolClient, command: Extract<Command, {action: 'start'}>) {
  // A concurrent retry may collide on either the primary key or (id, bank_id).
  // Let the first transaction finish the draw, then read it under the row lock.
  const result = await db.query(`
    INSERT INTO attempts(id, bank_id, mode, question_count, language)
    SELECT $1, id, 'test', $2, $3 FROM question_banks
    WHERE kind = 'test' ORDER BY id DESC LIMIT 1
    ON CONFLICT DO NOTHING RETURNING bank_id`,
    [command.id, command.count, command.language])
  if (!result.rowCount) return
  const bank = result.rows[0].bank_id
  const draw = await db.query(
    'SELECT code FROM questions WHERE bank_id = $1 ORDER BY random() LIMIT $2',
    [bank, command.count])
  if (draw.rows.length !== command.count) {
    throw new PreviewError(409, 'This test bank has too few questions. Import a larger file.')
  }
  await db.query(`
    INSERT INTO attempt_questions(attempt_id, bank_id, question_code, position, option_order)
    SELECT $1, $2, code, position, options FROM
    unnest($3::text[], $4::text[]) WITH ORDINALITY AS draw(code, options, position)`,
    [command.id, bank, draw.rows.map(row => row.code), draw.rows.map(shuffle)])
}

export function preview(command: Command) {
  return transaction(async db => {
    if (command.action === 'start') await start(db, command)
    const attempt = await db.query(
      "SELECT question_count FROM attempts WHERE id = $1 AND mode = 'test' FOR UPDATE", [command.id])
    if (!attempt.rowCount) {
      if (command.action === 'start') throw new PreviewError(409, 'Load the test bank with npm run db:setup.')
      throw new PreviewError(404, 'This preview is no longer available.')
    }
    const total = attempt.rows[0].question_count
    if (command.action === 'answer') {
      // The submitted position must match an issued, unanswered question.
      await db.query(`UPDATE attempt_questions SET answered_at = clock_timestamp(),
          selected_option = substr(option_order, $3, 1)
        WHERE attempt_id = $1 AND position = $2 AND issued_at IS NOT NULL AND answered_at IS NULL`,
        [command.id, command.position, command.choice + 1])
    }
    const current = await db.query(`
      SELECT aq.position, aq.option_order, q.translations -> $2::text AS content
      FROM attempt_questions aq JOIN questions q ON q.bank_id = aq.bank_id AND q.code = aq.question_code
      WHERE aq.attempt_id = $1 AND aq.answered_at IS NULL ORDER BY aq.position LIMIT 1`,
      [command.id,command.language])
    if (!current.rowCount) {
      await db.query('UPDATE attempts SET finished_at = now() WHERE id = $1 AND finished_at IS NULL', [command.id])
      const score = await db.query(`
        SELECT count(*)::int AS correct FROM attempt_questions aq
        JOIN questions q ON q.bank_id = aq.bank_id AND q.code = aq.question_code
        WHERE aq.attempt_id = $1 AND aq.selected_option = q.correct_option`, [command.id])
      return { total, correct: score.rows[0].correct }
    }
    const { position, option_order, content } = current.rows[0]
    await db.query(`UPDATE attempt_questions SET issued_at = clock_timestamp()
      WHERE attempt_id = $1 AND position = $2 AND issued_at IS NULL`, [command.id,position])
    return {
      total, position, prompt: content.prompt,
      options: [...option_order].map(key => content.options['ABCD'.indexOf(key)])
    }
  })
}
