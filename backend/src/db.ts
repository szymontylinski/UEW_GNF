import pg, { type PoolClient } from 'pg'

if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL in .env')
export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  max: 10,
  connectionTimeoutMillis: 5000
})
pool.on('error', error => console.error('Database connection lost:', error.message))

export async function transaction<T>(work: (client: PoolClient) => Promise<T>) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const value = await work(client)
    await client.query('COMMIT')
    return value
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}
