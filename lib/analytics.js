const crypto = require('crypto');
const express = require('express');
const { pool } = require('./db');

// First-party analytics. The browser script (public/js/t.js) posts page views
// and clicks here; they land in the site_events table and show on /admin/stats.
// No cookies and no raw IPs are stored: a visitor is a hash of IP + user agent
// + today's date, so the same person counts once per day and can't be tracked
// across days.

const BOT_RE = /bot|crawl|spider|slurp|preview|facebookexternalhit|headless|lighthouse|monitor|curl|wget|python|node-fetch/i;
const SALT = process.env.ANALYTICS_SALT || process.env.ADMIN_PASSWORD || 'node';

const clip = (v, n) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : null);

function visitorId(req) {
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  const day = new Date().toISOString().slice(0, 10);
  return crypto.createHash('sha256').update(`${SALT}|${day}|${ip}|${req.headers['user-agent'] || ''}`).digest('hex').slice(0, 16);
}

function deviceOf(ua) {
  if (/ipad|tablet/i.test(ua)) return 'tablet';
  if (/mobi|iphone|android/i.test(ua)) return 'mobile';
  return 'desktop';
}

function referrerHost(ref, ownHost) {
  try {
    const h = new URL(ref).hostname.replace(/^www\./, '');
    return h && h !== ownHost.replace(/^www\./, '') ? h : null;
  } catch {
    return null;
  }
}

const router = express.Router();

// sendBeacon posts text/plain, so parse the raw body ourselves.
router.post('/t', express.text({ type: '*/*', limit: '2kb' }), (req, res) => {
  res.status(204).end();
  const ua = req.headers['user-agent'] || '';
  if (!pool || !ua || BOT_RE.test(ua)) return;

  let e;
  try { e = JSON.parse(req.body); } catch { return; }
  const type = e && (e.t === 'view' || e.t === 'click') ? e.t : null;
  const path = clip(e && e.p, 300);
  if (!type || !path || !path.startsWith('/')) return;
  if (path.startsWith('/admin')) return;

  pool.query(
    `INSERT INTO site_events (type, path, label, href, referrer_host, visitor, device)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      type,
      path,
      type === 'click' ? clip(e.l, 120) : null,
      type === 'click' ? clip(e.h, 300) : null,
      type === 'view' ? referrerHost(e.r, req.hostname || '') : null,
      visitorId(req),
      deviceOf(ua),
    ]
  ).catch((err) => console.error('analytics insert failed:', err.message));
});

module.exports = { analyticsRouter: router };
