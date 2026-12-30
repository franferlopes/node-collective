const crypto = require('crypto');

function timingSafeEqual(a, b) {
  const aBuf = Buffer.from(a);
  const bBuf = Buffer.from(b);
  // Compare against a fixed-length buffer first so mismatched lengths don't
  // short-circuit before timingSafeEqual — that would leak length via timing.
  if (aBuf.length !== bBuf.length) {
    crypto.timingSafeEqual(aBuf, aBuf);
    return false;
  }
  return crypto.timingSafeEqual(aBuf, bBuf);
}

// Basic Auth against the password in the given environment variable. The
// username is ignored. A missing variable locks the page rather than opening it.
function requirePassword(envName, realm) {
  return function (req, res, next) {
    const password = process.env[envName];
    if (!password) {
      return res.status(500).send(`${envName} not configured`);
    }

    const header = req.headers.authorization || '';
    const [scheme, encoded] = header.split(' ');

    if (scheme === 'Basic' && encoded) {
      const decoded = Buffer.from(encoded, 'base64').toString('utf8');
      const separatorIndex = decoded.indexOf(':');
      const suppliedPassword = separatorIndex === -1 ? decoded : decoded.slice(separatorIndex + 1);

      if (timingSafeEqual(suppliedPassword, password)) {
        return next();
      }
    }

    res.set('WWW-Authenticate', `Basic realm="${realm}"`);
    res.status(401).send('Authentication required');
  };
}

// The combined stats dashboard on www.scndhand.com shows this page in a frame, loaded by the owner's
// own browser (Cloudflare turns server-to-server requests away). It holds the same STATS_PASSWORD as a
// secret and signs a key that expires in at most 15 minutes: ?hub=<expiry seconds>.<HMAC-SHA256 hex>.
const HUB_ORIGIN = 'https://www.scndhand.com';
function validHubKey(key, password) {
  const m = /^(\d{10})\.([0-9a-f]{64})$/.exec(String(key || ''));
  if (!m) return false;
  const exp = Number(m[1]), now = Math.floor(Date.now() / 1000);
  if (exp <= now || exp > now + 900) return false;
  const want = crypto.createHmac('sha256', password).update(`node-stats-hub:${exp}`).digest('hex');
  return timingSafeEqual(m[2], want);
}

// Posts admin: ADMIN_PASSWORD. Site stats: STATS_PASSWORD (separate, owner only).
const requireAdmin = requirePassword('ADMIN_PASSWORD', 'NODE Admin');
const statsPassword = requirePassword('STATS_PASSWORD', 'NODE Stats');
function requireStats(req, res, next) {
  res.locals.hubQS = '';
  // Only this page and the combined dashboard may show it in a frame.
  res.set('Content-Security-Policy', `frame-ancestors 'self' ${HUB_ORIGIN}`);
  const password = process.env.STATS_PASSWORD;
  if (password && req.query.hub && validHubKey(req.query.hub, password)) {
    res.locals.hubQS = '&hub=' + encodeURIComponent(req.query.hub);   // the period buttons keep the key
    res.set('Cache-Control', 'no-store');
    res.set('Referrer-Policy', 'no-referrer');
    return next();
  }
  return statsPassword(req, res, next);
}

module.exports = { requireAdmin, requireStats };
