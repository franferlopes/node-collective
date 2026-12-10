module.exports = {
  name: 'add_site_events',
  up: async (client) => {
    // First-party site analytics: page views and clicks, no cookies.
    // visitor = daily-rotating hash of IP + user agent (not reversible, not kept across days).
    await client.query(`
      CREATE TABLE site_events (
        id BIGSERIAL PRIMARY KEY,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        type VARCHAR(8) NOT NULL CHECK (type IN ('view', 'click')),
        path TEXT NOT NULL,
        label TEXT,
        href TEXT,
        referrer_host TEXT,
        visitor CHAR(16) NOT NULL,
        device VARCHAR(8)
      )
    `);
    await client.query(`CREATE INDEX site_events_created_idx ON site_events (created_at DESC)`);
    await client.query(`CREATE INDEX site_events_type_created_idx ON site_events (type, created_at DESC)`);
  },
};
