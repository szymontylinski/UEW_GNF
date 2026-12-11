import { readdir, readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { pool, transaction } from '../src/db.js'

const dir = new URL('../migrations/', import.meta.url)
try {
  await transaction(async db => {
    await db.query('SELECT pg_advisory_xact_lock(17012027)')
    await db.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, checksum text NOT NULL)')
    const files = (await readdir(dir)).filter(file => file.endsWith('.sql')).sort()
    for (const file of files) {
      const sql = await readFile(new URL(file, dir), 'utf8')
      const checksum = createHash('sha256').update(sql).digest('hex')
      const applied = await db.query('SELECT checksum FROM schema_migrations WHERE name = $1', [file])
      if (applied.rowCount) {
        if (applied.rows[0].checksum !== checksum) throw new Error('Migration modified: ' + file)
        continue
      }
      await db.query(sql)
      await db.query('INSERT INTO schema_migrations VALUES ($1,$2)', [file, checksum])
      console.log('Applied', file)
    }
  })
} finally {
  await pool.end()
}
