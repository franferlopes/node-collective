const express = require('express');
const trackedLinks = require('../lib/tracked-links');
const { aiName, AI_REFERRER_SQL, AI_TAG_SQL, LIVE_AI } = require('../lib/ai-sources');
const router = express.Router();
// Express 4 doesn't catch errors thrown by async handlers: one failed database query used to take
// the whole server down. Every handler here passes its errors on to the error page in server.js.
for (const m of ['get', 'post']) {
  const add = router[m].bind(router);
  router[m] = (path, ...fns) => add(path, ...fns.map((fn) => (req, res, next) => {
    try { const r = fn(req, res, next); if (r && typeof r.catch === 'function') r.catch(next); } catch (err) { next(err); }
  }));
}
const { pool } = require('../lib/db');
const { requireAdmin, requireStats } = require('../lib/basic-auth');
const { slugify, formatDate } = require('../lib/posts');

// /admin/stats has its own password (STATS_PASSWORD); everything else uses ADMIN_PASSWORD.
router.use((req, res, next) => (req.path === '/stats' ? requireStats : requireAdmin)(req, res, next));

router.get('/posts', async (req, res) => {
  if (!pool) return res.status(503).send('Database not configured');

  const { rows } = await pool.query(
    `SELECT id, title, slug, category, published_at, updated_at FROM posts ORDER BY updated_at DESC`
  );

  const posts = rows.map((post) => ({ ...post, updatedAtFormatted: formatDate(post.updated_at) }));

  res.render('admin/posts', { posts });
});

router.post('/posts', async (req, res) => {
  if (!pool) return res.status(503).send('Database not configured');

  const { title, category, cover_image_url, body } = req.body;
  const slug = (req.body.slug && req.body.slug.trim()) || slugify(title);
  const published = req.body.published === 'on';

  await pool.query(
    `INSERT INTO posts (title, slug, body, cover_image_url, category, published_at)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [title, slug, body, cover_image_url || null, category, published ? new Date() : null]
  );

  res.redirect('/admin/posts');
});

router.get('/posts/:id/edit', async (req, res) => {
  if (!pool) return res.status(503).send('Database not configured');

  const { rows } = await pool.query(`SELECT * FROM posts WHERE id = $1`, [req.params.id]);
  if (rows.length === 0) return res.status(404).send('Not found');

  res.render('admin/edit', { post: rows[0] });
});

router.post('/posts/:id', async (req, res) => {
  if (!pool) return res.status(503).send('Database not configured');

  const { title, slug, category, cover_image_url, body } = req.body;
  const published = req.body.published === 'on';

  const { rows } = await pool.query(`SELECT published_at FROM posts WHERE id = $1`, [req.params.id]);
  if (rows.length === 0) return res.status(404).send('Not found');

  let publishedAt = rows[0].published_at;
  if (published && !publishedAt) publishedAt = new Date();
  if (!published) publishedAt = null;

  await pool.query(
    `UPDATE posts
     SET title = $1, slug = $2, body = $3, cover_image_url = $4, category = $5, published_at = $6, updated_at = NOW()
     WHERE id = $7`,
    [title, slug, body, cover_image_url || null, category, publishedAt, req.params.id]
  );

  res.redirect('/admin/posts');
});

router.post('/posts/:id/delete', async (req, res) => {
  if (!pool) return res.status(503).send('Database not configured');

  await pool.query(`DELETE FROM posts WHERE id = $1`, [req.params.id]);
  res.redirect('/admin/posts');
});

// Routes: one journey = one visitor's events with no gap over 30 minutes.
// (The visitor code resets daily, so a journey never spans two days.)
const GAP_MS = 30 * 60 * 1000;
function buildRoutes(rows) {
  const journeys = [];
  let cur = null;
  rows.forEach((r) => {
    const t = new Date(r.created_at).getTime();
    if (!cur || cur.visitor !== r.visitor || t - cur.last > GAP_MS) {
      cur = { visitor: r.visitor, start: r.created_at, last: t, steps: [], pages: [], clicks: 0,
        source: null, country: r.country, device: r.device, campaign: r.campaign };
      journeys.push(cur);
    }
    cur.last = t;
    if (!cur.source && r.referrer_host) cur.source = r.referrer_host;
    if (r.type === 'view') {
      if (cur.pages[cur.pages.length - 1] !== r.path) cur.pages.push(r.path);
      const prev = cur.steps[cur.steps.length - 1];
      if (prev && prev.kind === 'page' && prev.text === r.path) prev.times = (prev.times || 1) + 1; // reloads
      else cur.steps.push({ kind: 'page', text: r.path });
    } else if (r.label && (r.label.startsWith('Seen: ') || / form: /.test(r.label))) {
      // scrolled to / saw something, or a form step (started, send, sent): not a click
      cur.steps.push({ kind: 'seen', text: r.label.replace(/^Seen: /, ''), page: r.path });
    } else {
      cur.clicks += 1;
      cur.steps.push({ kind: 'click', text: r.label || '(no label)', page: r.path });
    }
  });
  // Clicks inside an embedded frame come with no page view: give them the page they were on.
  journeys.forEach((j) => { if (!j.pages.length && j.steps.length) j.pages.push(j.steps[0].page); });

  const count = (keyOf) => {
    const m = new Map();
    journeys.forEach((j) => { const k = keyOf(j); if (k) m.set(k, (m.get(k) || 0) + 1); });
    return m;
  };
  const routeCounts = count((j) => j.pages.join(' → '));
  const clicksBy = new Map();
  journeys.forEach((j) => { const k = j.pages.join(' → '); clicksBy.set(k, (clicksBy.get(k) || 0) + j.clicks); });
  const routes = [...routeCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20)
    .map(([route, n]) => ({ pages: route.split(' → '), visits: n, clicks: Math.round((clicksBy.get(route) || 0) / n * 10) / 10 }));

  // Where people go after each page (including leaving the site)
  const next = new Map();
  journeys.forEach((j) => j.pages.forEach((p, i) => {
    const to = j.pages[i + 1] || 'Left the site';
    if (!next.has(p)) next.set(p, new Map());
    next.get(p).set(to, (next.get(p).get(to) || 0) + 1);
  }));
  const nextSteps = [...next.entries()].map(([page, m]) => {
    const total = [...m.values()].reduce((a, b) => a + b, 0);
    return { page, total, to: [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([p, n]) => ({ page: p, n })) };
  }).sort((a, b) => b.total - a.total).slice(0, 12);

  const recent = journeys.filter((j) => j.steps.length > 1)
    .sort((a, b) => b.last - a.last).slice(0, 25);
  return { routes, journeys: recent, nextSteps };
}

// First-party analytics dashboard (data from lib/analytics.js)
router.get('/stats', async (req, res) => {
  if (!pool) return res.status(503).send('Database not configured');

  const days = [7, 30, 90, 365].includes(Number(req.query.days)) ? Number(req.query.days) : 30;
  // days is whitelisted above, so it is safe to put in the SQL.
  const since = `NOW() - INTERVAL '${days} days'`;
  const prevSince = `NOW() - INTERVAL '${days * 2} days'`;
  const q = (sql) => pool.query(sql).then((r) => r.rows);
  const views = `site_events WHERE type = 'view' AND created_at > ${since}`;
  const bots = `bot_hits WHERE category <> 'scanner' AND created_at > ${since}`;

  const [totals, prev, daily, clicks, pages, referrers, countries, networks, devices,
    botList, botPages, scanners, loyalty, returningPages, campaigns, trail, funnel, nudges, sentMsgs, draftMsgs, aiVisits, aiBotRows] = await Promise.all([
    q(`SELECT COUNT(*) FILTER (WHERE type = 'view')::int AS views,
              COUNT(DISTINCT visitor) FILTER (WHERE type = 'view')::int AS visitors,
              COUNT(*) FILTER (WHERE type = 'click' AND COALESCE(label, '') NOT LIKE 'Seen: %' AND COALESCE(label, '') NOT LIKE '% form: %')::int AS clicks,
              (SELECT COUNT(*)::int FROM ${bots}) AS bots,
              (SELECT COUNT(*)::int FROM bot_hits WHERE category = 'scanner' AND created_at > ${since}) AS scans,
              (SELECT COUNT(*)::int FROM bot_hits WHERE blocked AND created_at > ${since}) AS blocked
       FROM site_events WHERE created_at > ${since}`),
    q(`SELECT COUNT(*) FILTER (WHERE type = 'view')::int AS views,
              COUNT(DISTINCT visitor) FILTER (WHERE type = 'view')::int AS visitors,
              COUNT(*) FILTER (WHERE type = 'click' AND COALESCE(label, '') NOT LIKE 'Seen: %' AND COALESCE(label, '') NOT LIKE '% form: %')::int AS clicks,
              (SELECT COUNT(*)::int FROM bot_hits WHERE category <> 'scanner'
                 AND created_at > ${prevSince} AND created_at <= ${since}) AS bots
       FROM site_events WHERE created_at > ${prevSince} AND created_at <= ${since}`),
    q(`SELECT to_char(d, 'DD Mon') AS day, to_char(d, 'FMDay') AS weekday,
              (SELECT COUNT(*)::int FROM site_events e WHERE e.type = 'view' AND e.created_at::date = d::date) AS views,
              (SELECT COUNT(DISTINCT visitor)::int FROM site_events e WHERE e.type = 'view' AND e.created_at::date = d::date) AS visitors,
              (SELECT COUNT(*)::int FROM bot_hits b WHERE b.category <> 'scanner' AND b.created_at::date = d::date) AS bots,
              (SELECT COUNT(DISTINCT bot)::int FROM bot_hits b WHERE b.category <> 'scanner' AND b.created_at::date = d::date) AS bot_names,
              (SELECT COUNT(*)::int FROM bot_hits b WHERE b.blocked AND b.created_at::date = d::date) AS blocked
       FROM generate_series((NOW() - INTERVAL '${days - 1} days')::date, NOW()::date, '1 day') d
       ORDER BY d`),
    q(`SELECT label, href, path, COUNT(*)::int AS clicks, COUNT(DISTINCT visitor)::int AS visitors
       FROM site_events WHERE type = 'click' AND COALESCE(label, '') NOT LIKE 'Seen: %' AND COALESCE(label, '') NOT LIKE '% form: %' AND created_at > ${since}
       GROUP BY label, href, path ORDER BY clicks DESC LIMIT 40`),
    q(`SELECT path, COUNT(*)::int AS views, COUNT(DISTINCT visitor)::int AS visitors
       FROM ${views} GROUP BY path ORDER BY views DESC LIMIT 25`),
    // One source per visitor per day: the first outside site that sent them. Moving between
    // NODE pages has no outside referrer, so it must not count as "Direct / unknown".
    q(`SELECT COALESCE(src, 'Direct / unknown') AS source, COUNT(*)::int AS visitors
       FROM (SELECT visitor, (ARRAY_AGG(referrer_host ORDER BY created_at) FILTER (WHERE referrer_host IS NOT NULL))[1] AS src
             FROM ${views} GROUP BY visitor) v
       GROUP BY 1 ORDER BY visitors DESC LIMIT 15`),
    q(`SELECT country, COUNT(DISTINCT visitor)::int AS visitors
       FROM ${views} GROUP BY country ORDER BY visitors DESC LIMIT 20`),
    q(`SELECT COALESCE(network, 'Unknown') AS network, COUNT(DISTINCT visitor)::int AS visitors
       FROM ${views} GROUP BY 1 ORDER BY visitors DESC LIMIT 15`),
    q(`SELECT device, COUNT(DISTINCT visitor)::int AS visitors
       FROM ${views} GROUP BY device ORDER BY visitors DESC`),
    q(`SELECT bot, category, COUNT(*)::int AS hits, MAX(created_at) AS last_seen,
              COUNT(*) FILTER (WHERE blocked)::int AS blocked,
              MODE() WITHIN GROUP (ORDER BY country) AS country,
              MODE() WITHIN GROUP (ORDER BY network) AS network,
              MODE() WITHIN GROUP (ORDER BY ip) AS ip,
              COUNT(DISTINCT ip)::int AS ips,
              (ARRAY_AGG(path ORDER BY created_at DESC))[1:40] AS recent_paths
       FROM ${bots} GROUP BY bot, category ORDER BY hits DESC LIMIT 40`),
    q(`SELECT path, COUNT(*)::int AS hits, COUNT(DISTINCT bot)::int AS bots
       FROM ${bots} GROUP BY path ORDER BY hits DESC LIMIT 15`),
    q(`SELECT path, COUNT(*)::int AS hits,
              MODE() WITHIN GROUP (ORDER BY country) AS country,
              MODE() WITHIN GROUP (ORDER BY network) AS network
       FROM bot_hits WHERE category = 'scanner' AND created_at > ${since}
       GROUP BY path ORDER BY hits DESC LIMIT 15`),
    // New vs returning: one row per visitor-day, bucketed by the browser's visit count
    q(`SELECT CASE WHEN n IS NULL THEN 'Unknown' WHEN n = 1 THEN 'First visit'
                   WHEN n <= 3 THEN '2 to 3 visits' WHEN n <= 9 THEN '4 to 9 visits' ELSE '10+ visits' END AS bucket,
              COUNT(*)::int AS visitors
       FROM (SELECT visitor, MAX(visit_n) AS n FROM ${views} GROUP BY visitor) v
       GROUP BY 1`),
    q(`SELECT path, COUNT(*)::int AS views FROM ${views} AND visit_n > 1
       GROUP BY path ORDER BY views DESC LIMIT 8`),
    q(`SELECT campaign, COUNT(DISTINCT visitor) FILTER (WHERE type = 'view')::int AS visitors,
              COUNT(*) FILTER (WHERE type = 'view')::int AS views,
              COUNT(DISTINCT visitor) FILTER (WHERE path IN ('/contact', '/support') OR href LIKE 'mailto:%')::int AS interested
       FROM site_events WHERE campaign IS NOT NULL AND created_at > ${since}
       GROUP BY campaign ORDER BY visitors DESC LIMIT 25`),
    // Every event in order, to rebuild each visit's route (capped so a busy month stays fast)
    q(`SELECT visitor, created_at, type, path, label, referrer_host, country, device, campaign
       FROM site_events WHERE created_at > ${since}
       ORDER BY visitor, created_at LIMIT 50000`),
    // Support us: how far people get, one row per person per day that opened /support
    q(`WITH v AS (SELECT DISTINCT visitor FROM site_events WHERE type = 'view' AND path = '/support' AND created_at > ${since}),
            e AS (SELECT visitor, label, href FROM site_events WHERE type = 'click' AND path = '/support' AND created_at > ${since})
       SELECT (SELECT COUNT(*) FROM v)::int AS opened,
              (SELECT COUNT(DISTINCT visitor) FROM e WHERE label IN ('Seen: Support 50%', 'Seen: Support 75%', 'Seen: Support 100%'))::int AS half,
              (SELECT COUNT(DISTINCT visitor) FROM e WHERE label LIKE 'Support: %')::int AS offer,
              (SELECT COUNT(DISTINCT visitor) FROM e WHERE label = 'Seen: Support form')::int AS form,
              (SELECT COUNT(DISTINCT visitor) FROM e WHERE label = 'Support form: started')::int AS started,
              (SELECT COUNT(DISTINCT visitor) FROM e WHERE label = 'Support form: send' OR href LIKE 'mailto:%')::int AS sent,
              (SELECT COUNT(DISTINCT visitor) FROM e WHERE label = 'Seen: Support message sent')::int AS delivered`),
    // The help sections on other pages (ASKET, Namibia, sonar viewer): opened, then the form steps
    q(`SELECT place,
              COUNT(DISTINCT visitor) FILTER (WHERE kind = 'open')::int AS opened,
              COUNT(DISTINCT visitor) FILTER (WHERE kind = 'started')::int AS started,
              COUNT(DISTINCT visitor) FILTER (WHERE kind = 'send')::int AS send,
              COUNT(DISTINCT visitor) FILTER (WHERE kind = 'sent')::int AS sent
       FROM (SELECT visitor,
                    CASE WHEN label LIKE 'Help form: %' THEN split_part(label, ' · ', 2)
                         ELSE split_part(substr(label, 7), ' · ', 1) END AS place,
                    CASE WHEN label LIKE 'Help form: started%' THEN 'started'
                         WHEN label LIKE 'Help form: send %' THEN 'send'
                         WHEN label LIKE 'Help form: sent %' THEN 'sent'
                         WHEN label LIKE '% · after exploring' THEN 'nudge'
                         ELSE 'open' END AS kind
             FROM site_events
             WHERE type = 'click' AND (label LIKE 'Help: %' OR label LIKE 'Help form: %') AND created_at > ${since}) x
       GROUP BY place ORDER BY opened DESC`),
    // Messages: sent in full, unsent drafts anonymous (see lib/analytics.js)
    q(`SELECT created_at, place, topic, name, email, organisation, message, country
       FROM site_messages WHERE kind = 'sent' AND created_at > ${since} ORDER BY created_at DESC LIMIT 50`),
    q(`SELECT updated_at, place, topic, message, country
       FROM site_messages WHERE kind = 'draft' AND updated_at > ${since} ORDER BY updated_at DESC LIMIT 50`),
    // AI: people an assistant sent here, and AI bots reading the site
    q(`SELECT visitor, path, referrer_host, campaign FROM site_events
       WHERE type = 'view' AND created_at > ${since}
         AND (referrer_host ~* '${AI_REFERRER_SQL}' OR campaign ~* '${AI_TAG_SQL}')`),
    q(`SELECT bot, path, COUNT(*)::int AS hits, MAX(created_at) AS last_seen
       FROM bot_hits WHERE category = 'ai' AND created_at > ${since}
       GROUP BY bot, path ORDER BY hits DESC LIMIT 400`),
  ]);
  const { routes, journeys, nextSteps } = buildRoutes(trail);

  // AI visibility
  const bySource = new Map();
  aiVisits.forEach((v) => {
    const name = aiName(v.referrer_host, v.campaign); if (!name) return;
    if (!bySource.has(name)) bySource.set(name, { name, people: new Set(), pages: {} });
    const e = bySource.get(name); e.people.add(v.visitor); e.pages[v.path] = (e.pages[v.path] || 0) + 1;
  });
  const aiSent = [...bySource.values()].map((e) => ({ name: e.name, visitors: e.people.size,
    pages: Object.entries(e.pages).sort((a, b) => b[1] - a[1]).slice(0, 3).map((x) => x[0]) }))
    .sort((a, b) => b.visitors - a.visitors);
  const aiSentTotal = new Set(aiVisits.filter((v) => aiName(v.referrer_host, v.campaign)).map((v) => v.visitor)).size;
  const byBot = new Map();
  aiBotRows.forEach((r) => {
    if (!byBot.has(r.bot)) byBot.set(r.bot, { bot: r.bot, live: LIVE_AI.test(r.bot), hits: 0, last_seen: r.last_seen, pages: [] });
    const b = byBot.get(r.bot); b.hits += r.hits; if (r.last_seen > b.last_seen) b.last_seen = r.last_seen;
    if (b.pages.length < 3) b.pages.push(r.path);
  });
  const aiBots = [...byBot.values()].sort((a, b) => b.hits - a.hits);
  const aiLive = aiBots.filter((b) => b.live), aiCrawl = aiBots.filter((b) => !b.live);
  const order = ['First visit', '2 to 3 visits', '4 to 9 visits', '10+ visits', 'Unknown'];
  loyalty.sort((a, b) => order.indexOf(a.bucket) - order.indexOf(b.bucket));
  const newCount = (loyalty.find((l) => l.bucket === 'First visit') || {}).visitors || 0;
  const returningCount = loyalty.filter((l) => /visits$/.test(l.bucket)).reduce((a, l) => a + l.visitors, 0);

  // Most fetched pages per bot (from its recent requests)
  botList.forEach((b) => {
    const counts = {};
    (b.recent_paths || []).forEach((p) => { counts[p] = (counts[p] || 0) + 1; });
    b.topPaths = Object.entries(counts).sort((x, y) => y[1] - x[1]).slice(0, 3).map((e) => e[0]);
  });

  // Our own links first (even with no visits yet), then any other tag people arrived with.
  const none = { visitors: 0, views: 0, interested: 0 };
  const byTag = Object.fromEntries(campaigns.map((c) => [c.campaign, c]));
  const links = trackedLinks.map((l) => ({ ...none, ...byTag[l.tag], ...l }));
  const known = new Set(trackedLinks.map((l) => l.tag));
  campaigns.filter((c) => !known.has(c.campaign))
    .forEach((c) => links.push({ ...c, tag: c.campaign, where: 'Other', what: c.campaign, url: '' }));

  res.render('admin/stats', {
    days, totals: totals[0], prev: prev[0], daily, clicks, pages, referrers, countries,
    networks, devices, botList, botPages, scanners, loyalty, returningPages, links, newCount, returningCount,
    aiSent, aiSentTotal, aiLive, aiCrawl, routes, journeys, nextSteps, trailCapped: trail.length >= 50000, funnel: funnel[0], nudges, sentMsgs, draftMsgs,
  });
});

module.exports = router;
