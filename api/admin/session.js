const crypto = require('node:crypto');

const COOKIE_NAME = 'myhymal_owner_session';
const DEFAULT_SESSION_HOURS = 12;

function send(res, status, body) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.status(status).json(body);
}

function secureEqual(left, right) {
  const a = Buffer.from(String(left || ''));
  const b = Buffer.from(String(right || ''));
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}

function parseCookies(req) {
  return String(req.headers.cookie || '')
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean)
    .reduce((cookies, part) => {
      const index = part.indexOf('=');
      if (index < 0) return cookies;
      cookies[part.slice(0, index)] = decodeURIComponent(part.slice(index + 1));
      return cookies;
    }, {});
}

function signature(expiresAt, secret) {
  return crypto.createHmac('sha256', secret).update(String(expiresAt)).digest('hex');
}

function createSession(secret) {
  const configuredHours = Number(process.env.ADMIN_SESSION_HOURS);
  const hours = Number.isFinite(configuredHours) ? Math.min(72, Math.max(1, configuredHours)) : DEFAULT_SESSION_HOURS;
  const expiresAt = Date.now() + (hours * 60 * 60 * 1000);
  return {
    expiresAt,
    maxAge: Math.floor((expiresAt - Date.now()) / 1000),
    value: `${expiresAt}.${signature(expiresAt, secret)}`,
  };
}

function verifySession(req, secret) {
  const value = parseCookies(req)[COOKIE_NAME];
  if (!value) return null;
  const [expiresRaw, suppliedSignature] = value.split('.');
  const expiresAt = Number(expiresRaw);
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) return null;
  const expected = signature(expiresAt, secret);
  if (!secureEqual(suppliedSignature, expected)) return null;
  return { expiresAt };
}

function isSameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

function sessionCookie(value, maxAge) {
  return `${COOKIE_NAME}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Strict`;
}

module.exports = async function handler(req, res) {
  const configuredSecret = process.env.ADMIN_SECRET;
  if (!configuredSecret) {
    return send(res, 503, { error: 'Owner login is not configured. Set ADMIN_SECRET in Vercel.' });
  }

  if (req.method === 'GET') {
    const session = verifySession(req, configuredSecret);
    return send(res, 200, {
      authenticated: Boolean(session),
      expiresAt: session?.expiresAt || null,
    });
  }

  if (req.method === 'POST') {
    if (!isSameOrigin(req)) return send(res, 403, { error: 'Cross-origin login is not allowed.' });

    let body = req.body;
    if (typeof body === 'string') {
      try { body = JSON.parse(body); } catch { body = {}; }
    }

    const password = body?.password;
    if (!secureEqual(password, configuredSecret)) {
      await new Promise((resolve) => setTimeout(resolve, 650));
      return send(res, 401, { error: 'Incorrect owner password.' });
    }

    const session = createSession(configuredSecret);
    res.setHeader('Set-Cookie', sessionCookie(session.value, session.maxAge));
    return send(res, 200, {
      authenticated: true,
      expiresAt: session.expiresAt,
    });
  }

  if (req.method === 'DELETE') {
    if (!isSameOrigin(req)) return send(res, 403, { error: 'Cross-origin logout is not allowed.' });
    res.setHeader('Set-Cookie', sessionCookie('', 0));
    return send(res, 200, { authenticated: false });
  }

  res.setHeader('Allow', 'GET, POST, DELETE');
  return send(res, 405, { error: 'Method not allowed.' });
};
