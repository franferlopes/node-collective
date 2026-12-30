require('dotenv').config();

const express = require('express');
const path = require('path');
const { pool } = require('./lib/db');
const { buildLandingContext, buildThemeCSS } = require('./lib/landing-context');
const missionsRouter = require('./routes/missions');
const adminRouter = require('./routes/admin');
const { analyticsRouter, botLogger, ensureSchema } = require('./lib/analytics');

const app = express();
const port = process.env.PORT || 3000;

// Analytics: bots are logged server-side for every request (first), and the
// browser beacon parses its own raw body, so both go before the body parsers.
app.use(botLogger);
app.use('/api', analyticsRouter);
app.use(express.json());
app.use(express.urlencoded({ extended: false }));

// EJS view engine. Templates live in ./views/ (entry point: layout.ejs).
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// Every view needs the site stylesheet link — set it once here instead of
// passing it explicitly from every route.
app.use((req, res, next) => {
  res.locals.themeCSS = buildThemeCSS();
  res.locals.formKey = res.locals.formKey || process.env.WEB3FORMS_KEY || ''; // public Web3Forms key, used by the help forms
  next();
});


// Health check endpoint (required for Render)
// Note: Does NOT query database to allow Neon auto-suspend
app.get('/health', (req, res) => {
  res.json({ status: 'healthy' });
});

// Serve static files from public folder.
// `index: false` disables auto-serving public/index.html as the directory
// index — `/` always hits the EJS render route below, which is the only
// thing that should ever serve the landing page on this template.
// Images can be cached for a week (by browsers and Cloudflare); CSS and JS for
// an hour so design changes still show up quickly after a deploy.
app.use(express.static(path.join(__dirname, 'public'), {
  index: false,
  // no folder -> folder/ redirects: public/missions/namibia-2026/ (sonar viewer files) must not
  // redirect the /missions/namibia-2026 page route
  redirect: false,
  setHeaders: (res, filePath) => {
    if (/\.(jpe?g|png|webp|svg|gif)$/i.test(filePath)) {
      res.setHeader('Cache-Control', 'public, max-age=604800');
    } else if (/\.(css|js)$/i.test(filePath)) {
      res.setHeader('Cache-Control', 'public, max-age=3600');
    }
  },
}));

// Landing page
app.get('/', (_req, res) => {
  res.render('layout', buildLandingContext());
});

// Support us, with the contact form. WEB3FORMS_KEY is the Web3Forms access key tied to the NODE inbox.
app.get('/support', (req, res) => {
  res.render('support', { formKey: process.env.WEB3FORMS_KEY || '', sent: req.query.sent === '1' });
});

// Short help form shown inside the sonar viewer's window (the same form drops down on ASKET and Namibia).
app.get('/help', (req, res) => {
  const topics = ['Sponsorship', 'Hardware', 'Expertise'];
  res.render('help', {
    formKey: process.env.WEB3FORMS_KEY || '',
    where: String(req.query.where || 'Sonar viewer').slice(0, 40),
    topic: topics.includes(req.query.topic) ? req.query.topic : 'Sponsorship',
  });
});

// The contact form lives on Support us; old links keep working.
app.get('/contact', (req, res) => res.redirect(301, `/support${req.query.sent === '1' ? '?sent=1' : ''}#contact`));


app.get('/engineering-club', (_req, res) => {
  res.render('engineering-club');
});

app.get('/team', (_req, res) => {
  res.render('team');
});

app.get('/asket', (_req, res) => {
  res.render('asket');
});

app.get('/publications', (_req, res) => {
  res.render('publications');
});

// Crawl files for search engines and AI search. Mission posts from the
// database are added to the sitemap when the database is available.
const SITE_URL = 'https://www.nodeengineering.club';
const STATIC_PAGES = ['/', '/asket', '/missions', '/engineering-club', '/missions/namibia-2026', '/missions/njord-2026', '/missions/njord-2025', '/missions/marine-tech-forum-2026', '/team', '/publications', '/support'];

// Bots we don't want are asked to stay away here, and refused with 403 by
// botLogger (lib/analytics.js) if they come anyway. Keep the two lists in step.
const ROBOTS_BLOCKED = ['AhrefsBot', 'SemrushBot', 'MJ12bot', 'DotBot', 'DataForSeoBot', 'BLEXBot',
  'serpstatbot', 'SeekportBot', 'Barkrowler', 'rogerbot', 'Bytespider'];

app.get('/robots.txt', (_req, res) => {
  const blocked = ROBOTS_BLOCKED.map((b) => `User-agent: ${b}\nDisallow: /\n`).join('\n');
  res.type('text/plain').send(`User-agent: *\nAllow: /\nDisallow: /admin\n\n${blocked}\nSitemap: ${SITE_URL}/sitemap.xml\n# AI summary: ${SITE_URL}/llms.txt (full text: ${SITE_URL}/llms-full.txt)\n`);
});

app.get('/sitemap.xml', async (_req, res) => {
  let slugs = [];
  if (pool) {
    try {
      const { rows } = await pool.query(
        `SELECT slug FROM posts WHERE published_at IS NOT NULL AND published_at <= NOW()`
      );
      slugs = rows.map((r) => `/missions/${r.slug}`);
    } catch (err) {
      console.error('sitemap query failed:', err.message);
    }
  }
  const urls = [...STATIC_PAGES, ...slugs]
    .map((p) => `  <url><loc>${SITE_URL}${p}</loc></url>`)
    .join('\n');
  res.type('application/xml').send(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`
  );
});

app.use('/missions', missionsRouter);
app.use('/admin', adminRouter);

// Errors from any route end here instead of stopping the server.
app.use((err, req, res, next) => {
  console.error('request failed:', req.method, req.path, err && err.message);
  if (res.headersSent) return next(err);
  const db = err && (err.code === '53000' || /quota|ECONNREFUSED|ETIMEDOUT|terminat|connect/i.test(err.message || ''));
  res.status(503).type('text/plain').send(db
    ? "The database isn't answering right now (" + (err.message || 'unknown error') + "). The site itself still works; try again later."
    : 'Something went wrong. Try again in a minute.');
});

// Last safety net: log a stray promise error rather than letting it stop the server.
process.on('unhandledRejection', (err) => console.error('unhandled rejection (server kept running):', err && err.message));

app.listen(port, () => {
  console.log(`Server running on port ${port}`);
});

ensureSchema().catch((err) => console.error('analytics: schema setup failed:', err.message));
