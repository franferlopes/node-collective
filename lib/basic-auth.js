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

// Posts admin: ADMIN_PASSWORD. Site stats: STATS_PASSWORD (separate, owner only).
const requireAdmin = requirePassword('ADMIN_PASSWORD', 'NODE Admin');
const requireStats = requirePassword('STATS_PASSWORD', 'NODE Stats');

module.exports = { requireAdmin, requireStats };
