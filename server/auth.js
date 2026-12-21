import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';

export function validateSecret(secret) {
  if (!secret || secret.length < 32) throw new Error('JWT_SECRET must contain at least 32 characters');
}
export function publicUser(user) {
  return { id: String(user.id), email: user.email, name: user.name, role: user.role };
}
export function tokenFor(user, secret) {
  return jwt.sign({}, secret, { subject: String(user.id), expiresIn: '1h', issuer: 'krikbuzz' });
}
export function requireAuth(pool, secret, admin = false) {
  return async (req, res, next) => {
    const match = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '');
    if (!match) return res.status(401).json({ error: 'Authentication required' });
    let payload;
    try { payload = jwt.verify(match[1], secret, { issuer: 'krikbuzz', algorithms: ['HS256'] }); }
    catch { return res.status(401).json({ error: 'Invalid or expired token' }); }
    const user = (await pool.query('SELECT id,email,name,role FROM users WHERE id::text=$1', [payload.sub])).rows[0];
    if (!user) return res.status(401).json({ error: 'Invalid or expired token' });
    if (admin && user.role !== 'admin') return res.status(403).json({ error: 'Admin required' });
    req.user = user;
    next();
  };
}
export function installAuthRoutes(app, pool, secret) {
  app.post('/api/auth/signup', async (req, res) => {
    const { email, password, name } = req.body ?? {};
    if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ||
        email.length > 254 || typeof password !== 'string' || password.length < 8 ||
        Buffer.byteLength(password) > 72 || typeof name !== 'string' || !name.trim() || name.trim().length > 80)
      return res.status(400).json({ error: 'Valid email, name and password (8–72 bytes) required' });
    const hash = await bcrypt.hash(password, 12);
    try {
      const user = (await pool.query(
        'INSERT INTO users(email,name,password_hash) VALUES ($1,$2,$3) RETURNING id,email,name,role',
        [email.trim().toLowerCase(), name.trim(), hash])).rows[0];
      return res.status(201).json({ token: tokenFor(user, secret), user: publicUser(user) });
    } catch (error) {
      if (error.code === '23505') return res.status(409).json({ error: 'Email already registered' });
      throw error;
    }
  });
  app.post('/api/auth/login', async (req, res) => {
    const { email, password } = req.body ?? {};
    if (typeof email !== 'string' || typeof password !== 'string' || Buffer.byteLength(password) > 72)
      return res.status(401).json({ error: 'Invalid credentials' });
    const user = (await pool.query('SELECT * FROM users WHERE email=$1', [email.trim().toLowerCase()])).rows[0];
    if (!user || !(await bcrypt.compare(password, user.password_hash)))
      return res.status(401).json({ error: 'Invalid credentials' });
    res.json({ token: tokenFor(user, secret), user: publicUser(user) });
  });
}
