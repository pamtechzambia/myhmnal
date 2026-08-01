const crypto = require('node:crypto');

const COOKIE_NAME = 'myhymal_owner_session';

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

function sessionSignature(expiresAt, secret) {
  return crypto.createHmac('sha256', secret).update(String(expiresAt)).digest('hex');
}

function hasValidSession(req, secret) {
  const value = parseCookies(req)[COOKIE_NAME];
  if (!value) return false;
  const [expiresRaw, suppliedSignature] = value.split('.');
  const expiresAt = Number(expiresRaw);
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) return false;
  return secureEqual(suppliedSignature, sessionSignature(expiresAt, secret));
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

function validateLibrary(library) {
  if (!library || typeof library !== 'object') return 'Request body must be a JSON object.';
  if (!Array.isArray(library.packs) || library.packs.length === 0) return 'At least one language pack is required.';
  if (library.packs.length > 50) return 'Too many language packs.';

  const packIds = new Set();
  for (const pack of library.packs) {
    if (!pack || typeof pack !== 'object') return 'Every language pack must be an object.';
    if (!/^[a-z0-9][a-z0-9-]{1,79}$/.test(pack.id || '')) return `Invalid language-pack ID: ${pack.id || '(missing)'}.`;
    if (packIds.has(pack.id)) return `Duplicate language-pack ID: ${pack.id}.`;
    packIds.add(pack.id);
    if (typeof pack.name !== 'string' || !pack.name.trim()) return `Language pack ${pack.id} needs a display name.`;
    if (!Array.isArray(pack.hymns)) return `Language pack ${pack.id} has an invalid hymns collection.`;
    if (pack.hymns.length > 3000) return `Language pack ${pack.id} contains too many songs.`;

    const hymnIds = new Set();
    const sectionNumbers = new Set();
    for (const hymn of pack.hymns) {
      if (!hymn || typeof hymn !== 'object') return `Language pack ${pack.id} contains an invalid hymn.`;
      if (typeof hymn.id !== 'string' || !hymn.id.trim()) return `A hymn in ${pack.id} is missing its stable ID.`;
      if (hymnIds.has(hymn.id)) return `Duplicate hymn ID ${hymn.id} in ${pack.id}.`;
      hymnIds.add(hymn.id);

      const section = hymn.section === 'chorus' ? 'chorus' : 'main';
      const number = Number(hymn.number);
      if (!Number.isInteger(number) || number < 1) return `Hymn ${hymn.id} has an invalid number.`;
      const sectionNumber = `${section}:${number}`;
      if (sectionNumbers.has(sectionNumber)) return `${section} number ${number} is duplicated in ${pack.id}.`;
      sectionNumbers.add(sectionNumber);

      if (typeof hymn.primaryTitle !== 'string' || !hymn.primaryTitle.trim()) return `${section} ${number} in ${pack.id} needs a primary title.`;
      if (!Array.isArray(hymn.slides) || hymn.slides.length === 0) return `${section} ${number} in ${pack.id} needs presentation slides.`;
      if (hymn.slides.length > 100) return `${section} ${number} contains too many presentation slides.`;

      for (const slide of hymn.slides) {
        if (!slide || typeof slide !== 'object') return `${section} ${number} contains an invalid slide.`;
        if (!Array.isArray(slide.primary) || !Array.isArray(slide.secondary)) return `${section} ${number} contains invalid lyric lines.`;
        if (slide.primary.length === 0 && slide.secondary.length === 0) return `${section} ${number} contains an empty slide.`;
        if ([...slide.primary, ...slide.secondary].some((line) => typeof line !== 'string' || line.length > 1000)) {
          return `${section} ${number} contains an invalid or excessively long lyric line.`;
        }
      }
    }
  }
  return null;
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return send(res, 405, { error: 'Method not allowed.' });
  }

  if (!isSameOrigin(req)) {
    return send(res, 403, { error: 'Cross-origin publishing is not allowed.' });
  }

  const configuredSecret = process.env.ADMIN_SECRET;
  const githubToken = process.env.GITHUB_TOKEN;
  const repository = process.env.GITHUB_REPOSITORY || 'pamtechz/myhymal';
  const branch = process.env.GITHUB_BRANCH || 'main';
  const targetPath = 'public/data/official.json';

  if (!configuredSecret || !githubToken) {
    return send(res, 503, { error: 'Publishing is not configured. Set ADMIN_SECRET and GITHUB_TOKEN in Vercel.' });
  }

  if (!hasValidSession(req, configuredSecret)) {
    return send(res, 401, { error: 'Your owner session has expired. Sign in again.' });
  }

  let library = req.body;
  if (typeof library === 'string') {
    try {
      library = JSON.parse(library);
    } catch {
      return send(res, 400, { error: 'The request body is not valid JSON.' });
    }
  }

  const validationError = validateLibrary(library);
  if (validationError) return send(res, 400, { error: validationError });

  const apiUrl = `https://api.github.com/repos/${repository}/contents/${targetPath}`;
  const headers = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${githubToken}`,
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'MyHymnal-Owner-Publisher',
  };

  try {
    const currentResponse = await fetch(`${apiUrl}?ref=${encodeURIComponent(branch)}`, { headers });
    let currentSha = null;
    if (currentResponse.ok) {
      const current = await currentResponse.json();
      currentSha = current.sha;
    } else if (currentResponse.status !== 404) {
      const details = await currentResponse.json().catch(() => ({}));
      return send(res, 502, { error: details.message || 'Could not read the current official library from GitHub.' });
    }

    const release = String(library.release || new Date().toISOString().slice(0, 10));
    const publishable = {
      ...library,
      release,
      releasedAt: new Date().toISOString(),
    };
    const content = Buffer.from(`${JSON.stringify(publishable, null, 2)}\n`, 'utf8').toString('base64');
    const body = {
      message: `Publish MyHymnal release ${release}`,
      content,
      branch,
    };
    if (currentSha) body.sha = currentSha;

    const updateResponse = await fetch(apiUrl, {
      method: 'PUT',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    const result = await updateResponse.json().catch(() => ({}));
    if (!updateResponse.ok) {
      return send(res, 502, { error: result.message || 'GitHub rejected the official library update.' });
    }

    return send(res, 200, {
      ok: true,
      release,
      releasedAt: publishable.releasedAt,
      commit: result.commit?.sha || null,
      songCount: publishable.packs.reduce((sum, pack) => sum + pack.hymns.length, 0),
    });
  } catch (error) {
    console.error(error);
    return send(res, 500, { error: 'The universal update could not be published.' });
  }
};
