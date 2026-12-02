import { randomBytes, createHash, scryptSync, timingSafeEqual } from 'node:crypto';

const hash = value => createHash('sha256').update(value).digest('hex');
const equal = (a, b) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};
export function setupAuth(app, store, env) {
  const secure = env.NODE_ENV === 'production';
  const ready = () => (env.ADMIN_USERNAME?.length || 0) >= 6 && (env.ADMIN_PASSWORD?.length || 0) >= 6 && (env.SESSION_SECRET?.length || 0) >= 32;
  const passwordHash = ready() ? scryptSync(env.ADMIN_PASSWORD, env.SESSION_SECRET, 64) : null;
  app.get('/api/auth', (req, res) => res.json({ configured: ready(), authenticated: !!session(req), csrf: session(req)?.csrf || null }));
  app.post('/api/login', (req, res) => {
    if (!ready()) return res.status(503).json({ error: 'Chưa cấu hình đăng nhập. Điền ADMIN_USERNAME và ADMIN_PASSWORD (mỗi mục ít nhất 6 ký tự), SESSION_SECRET (ít nhất 32 ký tự) trong .env rồi khởi động lại.' });
    const { username, password } = req.body || {};
    if (typeof username !== 'string' || typeof password !== 'string' || password.length > 256 || username.length > 100) return res.status(400).json({ error: 'Thông tin đăng nhập không hợp lệ.' });
    if (username.length < 6 || password.length < 6) return res.status(400).json({ error: 'Tên đăng nhập và mật khẩu phải có ít nhất 6 ký tự.' });
    const candidate = scryptSync(password, env.SESSION_SECRET, 64);
    if (!equal(username, env.ADMIN_USERNAME) || !timingSafeEqual(candidate, passwordHash)) return res.status(401).json({ error: 'Tên đăng nhập hoặc mật khẩu chưa đúng.' });
    const token = randomBytes(32).toString('hex'), csrf = randomBytes(32).toString('hex');
    store.run('INSERT INTO sessions VALUES(?,?,?)', hash(token), csrf, Date.now() + 12 * 3600000);
    res.cookie('session2121', token, { httpOnly: true, secure, sameSite: 'strict', maxAge: 12 * 3600000, path: '/' });
    res.json({ csrf });
  });
  function session(req) {
    const token = /(?:^|;\s*)session2121=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || '')?.[1];
    return token ? store.get('SELECT * FROM sessions WHERE token=? AND expires>?', hash(token), Date.now()) : null;
  }
  app.use('/api', (req, res, next) => {
    const auth = session(req);
    if (!auth) return res.status(401).json({ error: 'Vui lòng đăng nhập để tiếp tục.' });
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !equal(String(req.headers['x-csrf-token'] || ''), auth.csrf)) return res.status(403).json({ error: 'Phiên xác thực chưa hợp lệ. Vui lòng tải lại trang.' });
    req.adminSession = auth;
    next();
  });
  app.post('/api/logout', (req, res) => {
    store.run('DELETE FROM sessions WHERE token=?', req.adminSession.token);
    res.clearCookie('session2121', { path: '/' });
    res.json({ ok: true });
  });
}
