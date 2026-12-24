import bcrypt from 'bcryptjs';
import { createPool, migrate } from './db.js';

const url = new URL(process.env.DATABASE_URL || '');
if (process.env.NODE_ENV === 'production' || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
  throw new Error('Demo seeding is restricted to a local development database.');
}
const pool = createPool();
try {
  await migrate(pool);
  const hash = await bcrypt.hash('local-fan-demo-2026', 12);
  const result = await pool.query(
    `INSERT INTO users(email,name,password_hash,role) VALUES($1,$2,$3,'fan')
     ON CONFLICT(email) DO NOTHING RETURNING id`,
    ['fan-demo@example.com', 'Demo Fan', hash]);
  console.log(result.rowCount ? 'Local demo fan created.' : 'Demo email already exists; account left unchanged.');
} finally {
  await pool.end();
}
