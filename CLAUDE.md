# NODE Collective — Website

## What this app does
Website for NODE, a student/alumni collective at IAAC Barcelona building
autonomous surface vehicles (ASVs). Landing page plus a mission/news section
and a Support NODE page, with a password-gated admin for post content.

## Stack
Express.js + EJS + Neon PostgreSQL, deployed on Render at nodeengineering.club.

## Directory map
- `server.js` — Express entry, mounts all routes, sets `themeCSS` on `res.locals` for every view
- `routes/missions.js` — `GET /missions`, `GET /missions/:slug` (published posts only)
- `routes/admin.js` — `/admin/posts` CRUD, behind `lib/basic-auth.js`
- `lib/db.js` — shared `pg` Pool (null if `DATABASE_URL` unset)
- `lib/analytics.js` — first-party analytics. `POST /api/t` beacon for people (mounted before the body parsers; daily-rotating visitor hash, no IPs stored) and `botLogger` middleware that logs crawlers, AI agents, link previews and scanners server-side with full IP. Location (country, city, network) from DB-IP Lite in `data/geo` (gitignored; downloaded by `scripts/fetch-geo.js` on `npm install`, CC BY 4.0 credit on /admin/stats). Creates its own tables at startup (`ensureSchema`), so it doesn't depend on the build running migrations. Blocks scanners, SEO tools, anonymous scripts (no/non-browser user agent) and Bytespider with 403 (`BLOCK_CATEGORIES`/`BLOCK_BOTS`; robots.txt always allowed); search engines, AI assistants and link previews are allowed on purpose (NODE wants to show up in AI answers). The polite-ask list is `ROBOTS_BLOCKED` in server.js: keep both in step
- `public/js/t.js` — browser tracker (page views + real clicks, no cookies, respects Do Not Track; frames send clicks only). Loaded from `partials/seo.ejs` and the two sonar HTML pages; bump `?v=` when it changes. `data-track="Name"` on any element sets its click label. On /support it also sends scroll depth and form steps: labels starting "Seen: " are signals, kept out of click counts on the dashboard; "Help: ..." labels are the help links from `partials/help-band.ejs` (ASKET, Namibia) and the sonar viewer panel
- `/admin/stats` — stats dashboard (visitors, views, clicks with period-over-period change, daily people vs bots, top pages, sources, countries/cities, networks, devices, bots, bot pages, scanners), behind its own `STATS_PASSWORD` (owner only; posts keep `ADMIN_PASSWORD`; unset = locked)
- `lib/posts.js` — slugify/excerpt/date-format helpers
- `lib/landing-context.js` — render context for the landing page
- `views/layout.ejs` — landing page (Nav, Hero, About, Focus Areas, Team, Partners, Contact)
- `views/support.ejs` — Support us page: ways to help plus the contact form (Web3Forms when `WEB3FORMS_KEY` is set, else mailto). `/contact` redirects here
- `views/team.ejs`, `views/publications.ejs` — Team and Publications (archive list) pages
- `views/partials/seo.ejs` — shared title/meta/Open Graph/JSON-LD tags; default share image is `public/images/share-banner.png`
- `views/missions/` — mission list/detail templates
- `views/admin/` — admin post list + edit templates (intentionally utilitarian, doesn't match the marketing site)
- `views/partials/` — shared `nav.ejs` (About dropdown), `footer.ejs`, `logo.ejs`, `seo.ejs`
- `public/css/site.css` — all site CSS (loaded via `themeCSS` in every view's `<head>`)

## Database
- `users` — created by `migrate.js`, currently unused.
- `posts` — `title, slug, body, cover_image_url, category (mission|press|update), published_at, created_at, updated_at`. `published_at IS NULL` = draft. Added 2026-09-12 (`migrations/1789222364304_add_posts_table.js`).

Neon project has two branches: `production` (wired to Render's `DATABASE_URL`)
and `development` (for local work — see README's "Database branches").

- `site_events` — people: `type (view|click), path, label, href, referrer_host, visitor (daily hash), device, country, city, network, created_at`. Added 2026-12-10.
- `bot_hits` — bots: `bot, category (search|ai|social|seo|monitor|scanner|script|other), path, status, blocked, user_agent, ip, country, city, network, created_at`. Capped at 120 rows per IP per hour. Added 2026-12-10.

## External integrations
- Google Fonts (Space Grotesk)
- DB-IP Lite geolocation files (downloaded at install, read locally; no runtime calls)

## Recent changes
- 2026-06-21 — Full NODE landing page built. Swiss International Typographic Style. Nav, Hero (ASV image bg), About (two-column), Focus Areas (3-card grid), Team photo, dark Contact/Footer. All brand assets embedded.
- 2026-09-12 — Repo cleanup: removed leftover Polsia-platform scaffolding (analytics beacon, unused `openai` dep, unused Stripe/subscription columns on `users`, generic package/README naming), added `dotenv` + `.env.example` for local dev, removed stale `TODO.md`.
- 2026-09-12 — Phase 1 (per `WEBSITE-PLAN.md`): provisioned a real Neon database (production + development branches), extracted shared nav/footer partials and `public/css/site.css`, added the `posts` table, `/missions` list/detail, `/support` page (email CTA for now), and a Basic-Auth-gated `/admin/posts` CRUD. No posts seeded yet — pending real NJORD 2026 / Namibia copy.
- 2026-11-17 — Belén's restructure: About dropdown (Our Values, Focus Areas, Partners), /team, /publications, /contact pages, Events row on /missions, Kelp Blue logo, fixed KFF logo mask, email banner as the link-preview image on every page.
- 2026-11-17 — Mobile hamburger menu, UX pass (hero buttons, proof bar, live Namibia band with mint logo pattern, team carousel, Support in nav, active page), Marine Technology & Innovation Forum 2026 page, team page full width with 8 members.
