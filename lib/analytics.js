const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const express = require('express');
const { pool } = require('./db');

// First-party analytics, shown on /admin/stats.
//
// People: the browser script (public/js/t.js) posts page views and clicks to
// POST /api/t. We store page, click, referrer, device and the visitor's
// approximate location (country, network), never their IP address. A
// visitor is a hash of IP + user agent + today's date: counted once per day,
// not trackable across days, no cookies.
//
// Bots don't run scripts, so the server logs them itself (botLogger): every
// page-like request from a crawler, AI agent, link-preview bot or scanner goes
// to bot_hits with its full IP, location and network. Unwanted kinds (scanners,
// SEO tools, anonymous scripts, Bytespider) are refused with 403 (see BLOCK_*).
//
// Location comes from the DB-IP Lite databases in data/geo (CC BY 4.0, fetched
// by scripts/fetch-geo.js). Missing files just mean no location.

// Secret mixed into visitor hashes so they can't be reversed by guessing IPs.
const SALT = process.env.ANALYTICS_SALT || process.env.STATS_PASSWORD || process.env.ADMIN_PASSWORD || require('crypto').randomBytes(16).toString('hex');
const GEO_DIR = path.join(__dirname, '..', 'data', 'geo');

// ---------- schema (idempotent, runs at startup) ----------

async function ensureSchema() {
  if (!pool) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS site_events (
      id BIGSERIAL PRIMARY KEY,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      type VARCHAR(8) NOT NULL CHECK (type IN ('view', 'click')),
      path TEXT NOT NULL,
      label TEXT,
      href TEXT,
      referrer_host TEXT,
      visitor CHAR(16) NOT NULL,
      device VARCHAR(8)
    );
    ALTER TABLE site_events ADD COLUMN IF NOT EXISTS country CHAR(2);
    ALTER TABLE site_events ADD COLUMN IF NOT EXISTS city TEXT;
    ALTER TABLE site_events ADD COLUMN IF NOT EXISTS network TEXT;
    ALTER TABLE site_events ADD COLUMN IF NOT EXISTS visit_n SMALLINT;
    ALTER TABLE site_events ADD COLUMN IF NOT EXISTS campaign TEXT;
    CREATE INDEX IF NOT EXISTS site_events_created_idx ON site_events (created_at DESC);
    CREATE INDEX IF NOT EXISTS site_events_type_created_idx ON site_events (type, created_at DESC);

    -- Messages from the help forms and Support us. 'sent' = pressed Send: kept in full.
    -- 'draft' = typed but not sent: anonymous on purpose (message, topic and page only, never
    -- name, email or organisation); one row per form, updated as they type, removed once sent.
    CREATE TABLE IF NOT EXISTS site_messages (
      id BIGSERIAL PRIMARY KEY,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      kind VARCHAR(5) NOT NULL CHECK (kind IN ('sent', 'draft')),
      draft_key CHAR(16),
      place TEXT,
      topic TEXT,
      name TEXT,
      email TEXT,
      organisation TEXT,
      message TEXT,
      country CHAR(2)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS site_messages_draft_idx ON site_messages (draft_key) WHERE kind = 'draft';
    CREATE INDEX IF NOT EXISTS site_messages_created_idx ON site_messages (created_at DESC);

    CREATE TABLE IF NOT EXISTS bot_hits (
      id BIGSERIAL PRIMARY KEY,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      bot TEXT NOT NULL,
      category VARCHAR(10) NOT NULL,
      path TEXT NOT NULL,
      status SMALLINT,
      user_agent TEXT,
      ip TEXT,
      country CHAR(2),
      city TEXT,
      network TEXT
    );
    ALTER TABLE bot_hits ADD COLUMN IF NOT EXISTS blocked BOOLEAN NOT NULL DEFAULT FALSE;
    CREATE INDEX IF NOT EXISTS bot_hits_created_idx ON bot_hits (created_at DESC);
  `);
}

// ---------- location ----------

let geo = { city: null, asn: null };
(async () => {
  try {
    const maxmind = require('maxmind');
    const open = (f) => (fs.existsSync(path.join(GEO_DIR, f)) ? maxmind.open(path.join(GEO_DIR, f)) : null);
    geo = { city: await open('dbip-city-lite.mmdb'), asn: await open('dbip-asn-lite.mmdb') };
    if (!geo.city) console.log('analytics: no geo database in data/geo, locations off');
  } catch (err) {
    console.error('analytics: geo load failed:', err.message);
  }
})();

function lookup(ip) {
  const out = { country: null, network: null };
  try {
    const c = geo.city && geo.city.get(ip);
    if (c) {
      out.country = (c.country && c.country.iso_code) || null;
    }
    const a = geo.asn && geo.asn.get(ip);
    if (a) out.network = a.autonomous_system_organization || null;
  } catch { /* invalid or private IP */ }
  return out;
}

function clientIp(req) {
  return String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '')
    .split(',')[0].trim().replace(/^::ffff:/, '');
}

// ---------- bot identification ----------

// [regex, display name, category]; first match wins.
const BOTS = [
  [/Googlebot|Google-InspectionTool|GoogleOther|Storebot-Google|AdsBot-Google/i, 'Googlebot', 'search'],
  [/Google-Extended/i, 'Google AI (Gemini)', 'ai'],
  [/bingbot|BingPreview|msnbot/i, 'Bingbot', 'search'],
  [/DuckDuckBot|DuckAssistBot/i, 'DuckDuckGo', 'search'],
  [/YandexBot|YandexImages/i, 'YandexBot', 'search'],
  [/Baiduspider/i, 'Baidu', 'search'],
  [/Applebot-Extended/i, 'Apple AI', 'ai'],
  [/Applebot/i, 'Applebot', 'search'],
  [/Qwant/i, 'Qwant', 'search'],
  [/SeznamBot/i, 'Seznam', 'search'],
  [/PetalBot/i, 'PetalBot (Huawei)', 'search'],
  [/Slurp/i, 'Yahoo', 'search'],
  [/GPTBot/i, 'GPTBot (OpenAI training)', 'ai'],
  [/OAI-SearchBot/i, 'OpenAI search', 'ai'],
  [/ChatGPT-User|ChatGPT Agent/i, 'ChatGPT (user asked)', 'ai'],
  [/ClaudeBot|anthropic-ai/i, 'ClaudeBot (Anthropic)', 'ai'],
  [/Claude-User|Claude-SearchBot|Claude-Web/i, 'Claude (user asked)', 'ai'],
  [/PerplexityBot/i, 'PerplexityBot', 'ai'],
  [/Perplexity-User/i, 'Perplexity (user asked)', 'ai'],
  [/meta-externalagent|meta-externalfetcher|FacebookBot/i, 'Meta AI', 'ai'],
  [/Amazonbot/i, 'Amazonbot', 'ai'],
  [/Bytespider|TikTokSpider/i, 'Bytespider (ByteDance)', 'ai'],
  [/CCBot/i, 'Common Crawl', 'ai'],
  [/cohere-ai|cohere-training/i, 'Cohere', 'ai'],
  [/MistralAI-User/i, 'Mistral (user asked)', 'ai'],
  [/DeepSeekBot/i, 'DeepSeek', 'ai'],
  [/YouBot/i, 'You.com', 'ai'],
  [/Diffbot/i, 'Diffbot', 'ai'],
  [/AI2Bot|Ai2Bot/i, 'AI2', 'ai'],
  [/facebookexternalhit|facebookcatalog/i, 'Facebook / Instagram preview', 'social'],
  [/LinkedInBot/i, 'LinkedIn preview', 'social'],
  [/WhatsApp/i, 'WhatsApp preview', 'social'],
  [/Twitterbot|XBot/i, 'X / Twitter preview', 'social'],
  [/Slackbot|Slack-ImgProxy/i, 'Slack preview', 'social'],
  [/TelegramBot/i, 'Telegram preview', 'social'],
  [/Discordbot/i, 'Discord preview', 'social'],
  [/Pinterest/i, 'Pinterest', 'social'],
  [/redditbot/i, 'Reddit preview', 'social'],
  [/SkypeUriPreview|MicrosoftPreview/i, 'Microsoft Teams / Skype preview', 'social'],
  [/Iframely|Embedly/i, 'Link preview service', 'social'],
  [/AhrefsBot|SemrushBot|MJ12bot|DotBot|DataForSeoBot|BLEXBot|serpstatbot|SeekportBot|Barkrowler|rogerbot|Screaming Frog/i, null, 'seo'],
  [/UptimeRobot|Pingdom|StatusCake|Better Uptime|Site24x7/i, null, 'monitor'],
  [/curl|wget|python|aiohttp|httpx|Go-http-client|node-fetch|axios|undici|okhttp|Java\/|libwww|Scrapy|HeadlessChrome|PhantomJS|Puppeteer|Playwright/i, null, 'script'],
  [/bot|crawl|spider|scrape|fetch|preview|archive/i, null, 'other'],
];

const SCANNER_PATH = /(^|\/)(wp-|wordpress|xmlrpc|phpmyadmin|pma|cgi-bin|\.env|\.git|\.aws|\.ssh|\.DS_Store|config\.|server-status|actuator|vendor\/|boaform|HNAP1|owa\/|autodiscover)|\.(php|asp|aspx|jsp|cgi|sql|bak|zip|tar|gz)$/i;

// Short name from a UA, e.g. "AhrefsBot/7.0 (...)" -> "AhrefsBot"
function shortName(ua) {
  const m = ua.match(/([A-Za-z][\w.-]*(?:bot|crawler|spider|Bot|Crawler|Spider|agent|Agent))/) || ua.match(/^([\w.-]+)/);
  return m ? m[1].slice(0, 60) : 'Unknown';
}

function classify(ua, reqPath) {
  if (SCANNER_PATH.test(reqPath)) return { bot: 'Scanner', category: 'scanner' };
  if (!ua) return { bot: 'No user agent', category: 'script' };
  for (const [re, name, category] of BOTS) {
    if (re.test(ua)) return { bot: name || shortName(ua), category };
  }
  // Real browsers all say Mozilla/...; anything else is a script or tool.
  if (!/^Mozilla\//.test(ua)) return { bot: shortName(ua), category: 'script' };
  return null;
}

// Blocking. Refused with 403 everywhere except robots.txt (so polite bots can
// still read the rules). Blocked requests are still logged, marked blocked.
// To unblock a kind of bot, remove it here (and from the robots.txt list in server.js).
const BLOCK_CATEGORIES = new Set(['scanner', 'seo', 'script']);
const BLOCK_BOTS = new Set(['Bytespider (ByteDance)']);
const isBlocked = (hit) => BLOCK_CATEGORIES.has(hit.category) || BLOCK_BOTS.has(hit.bot);

// Skip assets: bots fetching images/CSS/JS add noise, not information.
const ASSET = /\.(css|js|mjs|map|png|jpe?g|webp|gif|svg|ico|woff2?|ttf|glb|gltf|bin|json|mp4|webm|bin)$/i;

// Cap writes so a scanner flood can't fill the database: per IP, per hour.
const PER_IP_HOURLY = 120;
let budget = new Map();
setInterval(() => { budget = new Map(); }, 3600e3).unref();

function botLogger(req, res, next) {
  const reqPath = req.path;
  if (reqPath === '/health' || reqPath.startsWith('/api/') || reqPath.startsWith('/admin')) return next();

  const ua = req.headers['user-agent'] || '';
  const hit = classify(ua, reqPath);
  if (!hit) return next();
  // Uptime monitors check every few minutes: logging each check kept the database awake around the
  // clock and used up its free monthly hours. They are let through and not logged.
  if (hit.category === 'monitor') return next();
  const blocked = isBlocked(hit) && reqPath !== '/robots.txt';

  const log = pool && (hit.category === 'scanner' || !ASSET.test(reqPath));
  if (log) {
    const ip = clientIp(req);
    const used = budget.get(ip) || 0;
    if (used < PER_IP_HOURLY) {
      budget.set(ip, used + 1);
      res.on('finish', () => {
        const loc = lookup(ip);
        pool.query(
          `INSERT INTO bot_hits (bot, category, path, status, blocked, user_agent, ip, country, network)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [hit.bot, hit.category, reqPath.slice(0, 300), res.statusCode, blocked, ua.slice(0, 400) || null, ip || null, loc.country, loc.network]
        ).catch((err) => console.error('analytics bot insert failed:', err.message));
      });
    }
  }

  if (blocked) return res.status(403).type('text/plain').send('Forbidden');
  next();
}

// ---------- people: browser beacon ----------

const clip = (v, n) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : null);

function visitorId(ip, ua) {
  const day = new Date().toISOString().slice(0, 10);
  return crypto.createHash('sha256').update(`${SALT}|${day}|${ip}|${ua}`).digest('hex').slice(0, 16);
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

const { isDatacenter } = require('./datacenters');

const router = express.Router();

// sendBeacon posts text/plain, so parse the raw body ourselves (this router is
// mounted before the global body parsers).
router.post('/t', express.text({ type: '*/*', limit: '2kb' }), (req, res) => {
  res.status(204).end();
  const ua = req.headers['user-agent'] || '';
  if (!pool || !ua || classify(ua, '/')) return; // bots running JS are already in bot_hits
  // A copy of the site running on a laptop shares the live database: don't count it.
  if (/^(localhost|127\.0\.0\.1|\[?::1\]?)$/.test(req.hostname || '')) return;

  let e;
  try { e = JSON.parse(req.body); } catch { return; }
  const type = e && (e.t === 'view' || e.t === 'click') ? e.t : null;
  const p = clip(e && e.p, 300);
  if (!type || !p || !p.startsWith('/') || p.startsWith('/admin')) return;

  const ip = clientIp(req);
  const loc = lookup(ip);
  // Automated browsers from cloud networks run this beacon too: log them with the bots, not as people.
  if (isDatacenter(loc.network)) {
    if (type === 'view') {
      pool.query(
        `INSERT INTO bot_hits (bot, category, path, status, blocked, user_agent, ip, country, network)
         VALUES ($1, 'other', $2, 200, false, $3, $4, $5, $6)`,
        ['Automated browser (cloud network)', p, ua.slice(0, 400) || null, ip || null, loc.country, loc.network]
      ).catch((err) => console.error('analytics insert failed:', err.message));
    }
    return;
  }
  pool.query(
    `INSERT INTO site_events (type, path, label, href, referrer_host, visitor, device, country, network, visit_n, campaign)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    [
      type,
      p,
      type === 'click' ? clip(e.l, 120) : null,
      type === 'click' ? clip(e.h, 300) : null,
      type === 'view' ? referrerHost(e.r, req.hostname || '') : null,
      visitorId(ip, ua),
      deviceOf(ua),
      loc.country,
      loc.network,
      type === 'view' && Number.isInteger(e.v) && e.v > 0 ? Math.min(e.v, 9999) : null,
      clip((clip(e.c, 60) || '').toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, ''), 60),
    ]
  ).catch((err) => console.error('analytics insert failed:', err.message));
});

// Help forms (public/js/help.js) and Support us: sent messages in full, unsent drafts anonymously.
router.post('/m', express.text({ type: '*/*', limit: '16kb' }), (req, res) => {
  res.status(204).end();
  const ua = req.headers['user-agent'] || '';
  if (!pool || !ua || classify(ua, '/')) return;
  if (/^(localhost|127\.0\.0\.1|\[?::1\]?)$/.test(req.hostname || '')) return;
  let m;
  try { m = JSON.parse(req.body); } catch { return; }
  const key = m && typeof m.id === 'string' && /^[a-f0-9]{16}$/.test(m.id) ? m.id : null;
  const message = clip(m && m.message, 4000);
  if (!key || !message || message.length < 3) return;
  const place = clip(m.place, 40), topic = clip(m.topic, 40), country = lookup(clientIp(req)).country;
  const fail = (err) => console.error('messages: save failed:', err.message);
  if (m.k === 'draft') {
    pool.query(
      `INSERT INTO site_messages (kind, draft_key, place, topic, message, country) VALUES ('draft', $1, $2, $3, $4, $5)
       ON CONFLICT (draft_key) WHERE kind = 'draft'
       DO UPDATE SET message = EXCLUDED.message, topic = EXCLUDED.topic, place = EXCLUDED.place, updated_at = NOW()`,
      [key, place, topic, message, country]
    ).catch(fail);
  } else if (m.k === 'sent') {
    pool.query(`DELETE FROM site_messages WHERE kind = 'draft' AND draft_key = $1`, [key])
      .then(() => pool.query(
        `INSERT INTO site_messages (kind, place, topic, name, email, organisation, message, country)
         VALUES ('sent', $1, $2, $3, $4, $5, $6, $7)`,
        [place, topic, clip(m.name, 120), clip(m.email, 200), clip(m.organisation, 160), message, country]
      )).catch(fail);
  }
});

module.exports = { analyticsRouter: router, botLogger, ensureSchema };
