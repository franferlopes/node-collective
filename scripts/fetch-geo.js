/**
 * Downloads the free DB-IP Lite databases (country/city + network/ASN) used by
 * lib/analytics.js. Runs on `npm install` (postinstall), so Render fetches the
 * current month's files on every deploy. Never fails the install: without the
 * files, analytics simply records no location.
 * Licence: CC BY 4.0, credit shown on /admin/stats ("IP geolocation by DB-IP").
 */
const fs = require('fs');
const path = require('path');
const https = require('https');
const zlib = require('zlib');

const DIR = path.join(__dirname, '..', 'data', 'geo');
const MAX_AGE_DAYS = 25;

function month(offset) {
  const d = new Date();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - offset);
  return d.toISOString().slice(0, 7);
}

function download(url, dest) {
  return new Promise((resolve, reject) => {
    https.get(url, (res) => {
      if (res.statusCode !== 200) { res.resume(); return reject(new Error(`HTTP ${res.statusCode}`)); }
      const tmp = dest + '.part';
      res.pipe(zlib.createGunzip()).pipe(fs.createWriteStream(tmp))
        .on('finish', () => { fs.renameSync(tmp, dest); resolve(); })
        .on('error', reject);
    }).on('error', reject);
  });
}

async function fetchOne(kind) {
  const dest = path.join(DIR, `dbip-${kind}-lite.mmdb`);
  if (fs.existsSync(dest) && (Date.now() - fs.statSync(dest).mtimeMs) / 864e5 < MAX_AGE_DAYS) {
    console.log(`geo: ${kind} database is recent, skipping`);
    return;
  }
  for (const m of [month(0), month(1)]) {
    try {
      await download(`https://download.db-ip.com/free/dbip-${kind}-lite-${m}.mmdb.gz`, dest);
      console.log(`geo: downloaded ${kind} (${m})`);
      return;
    } catch (err) {
      console.log(`geo: ${kind} ${m} not available (${err.message})`);
    }
  }
}

(async () => {
  try {
    fs.mkdirSync(DIR, { recursive: true });
    await fetchOne('city');
    await fetchOne('asn');
  } catch (err) {
    console.log('geo: skipped,', err.message);
  }
})();
