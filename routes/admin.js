const express = require('express');
const router = express.Router();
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

  const [totals, prev, daily, clicks, pages, referrers, countries, cities, networks, devices,
    botList, botPages, scanners] = await Promise.all([
    q(`SELECT COUNT(*) FILTER (WHERE type = 'view')::int AS views,
              COUNT(DISTINCT visitor) FILTER (WHERE type = 'view')::int AS visitors,
              COUNT(*) FILTER (WHERE type = 'click')::int AS clicks,
              (SELECT COUNT(*)::int FROM ${bots}) AS bots,
              (SELECT COUNT(*)::int FROM bot_hits WHERE category = 'scanner' AND created_at > ${since}) AS scans,
              (SELECT COUNT(*)::int FROM bot_hits WHERE blocked AND created_at > ${since}) AS blocked
       FROM site_events WHERE created_at > ${since}`),
    q(`SELECT COUNT(*) FILTER (WHERE type = 'view')::int AS views,
              COUNT(DISTINCT visitor) FILTER (WHERE type = 'view')::int AS visitors,
              COUNT(*) FILTER (WHERE type = 'click')::int AS clicks,
              (SELECT COUNT(*)::int FROM bot_hits WHERE category <> 'scanner'
                 AND created_at > ${prevSince} AND created_at <= ${since}) AS bots
       FROM site_events WHERE created_at > ${prevSince} AND created_at <= ${since}`),
    q(`SELECT to_char(d, 'DD Mon') AS day,
              (SELECT COUNT(*)::int FROM site_events e WHERE e.type = 'view' AND e.created_at::date = d::date) AS views,
              (SELECT COUNT(DISTINCT visitor)::int FROM site_events e WHERE e.type = 'view' AND e.created_at::date = d::date) AS visitors,
              (SELECT COUNT(*)::int FROM bot_hits b WHERE b.category <> 'scanner' AND b.created_at::date = d::date) AS bots
       FROM generate_series((NOW() - INTERVAL '${days - 1} days')::date, NOW()::date, '1 day') d
       ORDER BY d`),
    q(`SELECT label, href, path, COUNT(*)::int AS clicks, COUNT(DISTINCT visitor)::int AS visitors
       FROM site_events WHERE type = 'click' AND created_at > ${since}
       GROUP BY label, href, path ORDER BY clicks DESC LIMIT 40`),
    q(`SELECT path, COUNT(*)::int AS views, COUNT(DISTINCT visitor)::int AS visitors
       FROM ${views} GROUP BY path ORDER BY views DESC LIMIT 25`),
    q(`SELECT COALESCE(referrer_host, 'Direct / unknown') AS source, COUNT(DISTINCT visitor)::int AS visitors
       FROM ${views} GROUP BY 1 ORDER BY visitors DESC LIMIT 15`),
    q(`SELECT country, COUNT(DISTINCT visitor)::int AS visitors
       FROM ${views} GROUP BY country ORDER BY visitors DESC LIMIT 20`),
    q(`SELECT country, city, COUNT(DISTINCT visitor)::int AS visitors
       FROM ${views} AND city IS NOT NULL GROUP BY country, city ORDER BY visitors DESC LIMIT 200`),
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
  ]);

  // Top 3 cities per country, for the Countries table
  const citiesBy = {};
  cities.forEach((c) => {
    (citiesBy[c.country] = citiesBy[c.country] || []);
    if (citiesBy[c.country].length < 3) citiesBy[c.country].push(c);
  });

  // Most fetched pages per bot (from its recent requests)
  botList.forEach((b) => {
    const counts = {};
    (b.recent_paths || []).forEach((p) => { counts[p] = (counts[p] || 0) + 1; });
    b.topPaths = Object.entries(counts).sort((x, y) => y[1] - x[1]).slice(0, 3).map((e) => e[0]);
  });

  res.render('admin/stats', {
    days, totals: totals[0], prev: prev[0], daily, clicks, pages, referrers, countries, citiesBy,
    networks, devices, botList, botPages, scanners,
  });
});

module.exports = router;
