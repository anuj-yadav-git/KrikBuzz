import bcrypt from 'bcryptjs';
import { createPool, migrate } from './db.js';
const { ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
if (!ADMIN_EMAIL || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ADMIN_EMAIL) ||
    !ADMIN_PASSWORD || ADMIN_PASSWORD.length < 12 || Buffer.byteLength(ADMIN_PASSWORD) > 72)
  throw new Error('Set ADMIN_EMAIL and a unique 12–72 byte ADMIN_PASSWORD');
const pool = createPool();
try {
  await migrate(pool);
  const hash = await bcrypt.hash(ADMIN_PASSWORD, 12);
  await pool.query(`INSERT INTO users(email,name,password_hash,role) VALUES ($1,'Administrator',$2,'admin')
    ON CONFLICT(email) DO UPDATE SET password_hash=EXCLUDED.password_hash,role='admin'`,
  [ADMIN_EMAIL.trim().toLowerCase(), hash]);
  console.log('Admin provisioned');
} finally { await pool.end(); }
