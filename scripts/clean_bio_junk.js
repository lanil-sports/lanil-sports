/**
 * Clean junk from athlete bios:
 *  - Scraped CSS/style fragments (e.g. "1.2;visibility:visible!important;...;z-index:")
 *  - Placeholder "N/A" tokens and the empty clauses they leave behind
 *  - Empty pipe-separated segments and dangling punctuation
 *
 * Safe by default (dry run). Pass --apply to write changes.
 * Writes a full JSON backup + dry-run/apply reports under logs/.
 */
require('dotenv').config();
const https = require('https');
const fs = require('fs');
const path = require('path');

const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const HOST = (process.env.SUPABASE_URL || 'https://uwnslkzyvmrrycdxvudg.supabase.co').replace(/^https?:\/\//, '').replace(/\/.*$/, '');
const APPLY = process.argv.includes('--apply');
const PAGE = 1000;
const CONCURRENCY = 8;

if (!KEY) {
  console.error('Missing SUPABASE_SERVICE_ROLE_KEY in .env');
  process.exit(1);
}

const logsDir = path.join(__dirname, '..', 'logs');
fs.mkdirSync(logsDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');

function cleanBioValue(value) {
  if (value === null || value === undefined) return value;
  let s = String(value);
  if (!s) return s;

  s = s
    // Scraped style fragments.
    .replace(/\b\d+(?:\.\d+)?\s*;\s*visibility\s*:[^|]*?z-index\s*:\s*/gi, '')
    .replace(/\bvisibility\s*:[^|]*?z-index\s*:\s*/gi, '')
    .replace(/\s*!important\b/gi, '')
    // Placeholder N/A values.
    .replace(/\bN\s*\/\s*A\b/gi, '')
    // Labels left with no value, e.g. "Height: , Weight: ."
    .replace(/\b(?:Height|Weight|Ht|Wt)\s*:\s*(?=,|\.|;|\||$)/gi, '')
    // Empty clauses left behind by the removals.
    .replace(/\s*[,;]\s*(?=[,;.])/g, '')
    .replace(/\.\s*\./g, '.')
    .replace(/\s+([.,;:])/g, '$1')
    .replace(/([.,;:])\1+/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();

  // Normalize pipe-separated segments and drop empty ones.
  s = s
    .split('|')
    .map(part => part.trim())
    .filter(part => part.length > 0 && !/^[\s,.;:\-–/]*$/.test(part))
    .join(' | ');

  // Strip dangling separators left at the edges.
  s = s
    .replace(/^[\s,.;:\-–|/]+/, '')
    .replace(/[\s,;:\-–|/]+$/, '')
    .trim();

  return s;
}

function request(method, apiPath, body) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : JSON.stringify(body);
    const req = https.request({
      hostname: HOST,
      path: apiPath,
      method,
      headers: {
        apikey: KEY,
        Authorization: 'Bearer ' + KEY,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal',
        ...(payload ? { 'Content-Length': Buffer.byteLength(payload) } : {}),
      },
    }, res => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => resolve({ status: res.statusCode, body: data }));
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function fetchAllAthletes() {
  const rows = [];
  let offset = 0;
  while (true) {
    const res = await request('GET', `/rest/v1/athletes?select=id,full_name,bio,season_stats_summary&order=id.asc&limit=${PAGE}&offset=${offset}`);
    if (res.status !== 200) throw new Error(`Fetch failed (${res.status}): ${res.body.slice(0, 300)}`);
    const page = JSON.parse(res.body);
    rows.push(...page);
    if (page.length < PAGE) break;
    offset += PAGE;
  }
  return rows;
}

async function patchRow(id, changes) {
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const res = await request('PATCH', `/rest/v1/athletes?id=eq.${encodeURIComponent(id)}`, changes);
      if (res.status >= 200 && res.status < 300) return { ok: true };
      if (res.status === 429 || res.status >= 500) {
        await new Promise(r => setTimeout(r, 400 * attempt));
        continue;
      }
      return { ok: false, status: res.status, body: res.body.slice(0, 200) };
    } catch (err) {
      if (attempt === 4) return { ok: false, error: String(err.message || err) };
      await new Promise(r => setTimeout(r, 400 * attempt));
    }
  }
  return { ok: false, error: 'retries exhausted' };
}

(async () => {
  console.log(`Scanning athletes on ${HOST} (${APPLY ? 'APPLY' : 'DRY RUN'})...`);
  const rows = await fetchAllAthletes();
  console.log(`Fetched ${rows.length} athletes.`);

  const changes = [];
  for (const row of rows) {
    const nextBio = cleanBioValue(row.bio);
    if (row.bio !== null && row.bio !== undefined && nextBio !== row.bio) {
      changes.push({ id: row.id, full_name: row.full_name, before: { bio: row.bio }, after: { bio: nextBio } });
    }
  }

  const summary = {
    scanned: rows.length,
    changed: changes.length,
    cssJunk: changes.filter(c => /visibility|!important|z-index/i.test(String(c.before.bio || ''))).length,
    naOnly: changes.filter(c => /\bN\s*\/\s*A\b/i.test(String(c.before.bio || '')) && !/visibility|!important|z-index/i.test(String(c.before.bio || ''))).length,
  };

  const dryRunPath = path.join(logsDir, `bio_junk_dryrun_${stamp}.json`);
  fs.writeFileSync(dryRunPath, JSON.stringify({ summary, samples: changes.slice(0, 100), changes }, null, 2));
  console.log('SUMMARY', JSON.stringify(summary));
  console.log('DRY RUN REPORT', dryRunPath);
  console.log('SAMPLES');
  changes.slice(0, 15).forEach(c => {
    console.log(JSON.stringify({ name: c.full_name, before: c.before.bio, after: c.after.bio }));
  });

  if (!APPLY) {
    console.log('\nDry run only. Re-run with --apply to write changes.');
    return;
  }

  if (!changes.length) {
    console.log('Nothing to apply.');
    return;
  }

  const backupPath = path.join(logsDir, `bio_junk_backup_${stamp}.json`);
  fs.writeFileSync(backupPath, JSON.stringify(changes, null, 2));
  console.log('BACKUP', backupPath);

  const results = [];
  let cursor = 0;
  let done = 0;
  async function worker() {
    while (true) {
      const index = cursor++;
      if (index >= changes.length) return;
      const change = changes[index];
      const res = await patchRow(change.id, change.after);
      results.push({ id: change.id, full_name: change.full_name, ...res });
      done++;
      if (done % 250 === 0 || done === changes.length) {
        console.log(`Applied ${done}/${changes.length}...`);
      }
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));

  const failed = results.filter(r => !r.ok);
  const applyPath = path.join(logsDir, `bio_junk_apply_${stamp}.json`);
  fs.writeFileSync(applyPath, JSON.stringify({ summary, applied: results.length - failed.length, failed: failed.length, failures: failed.slice(0, 200) }, null, 2));
  console.log('APPLY REPORT', applyPath);
  console.log(`Applied ${results.length - failed.length}/${changes.length}; failed ${failed.length}.`);
  if (failed.length) process.exitCode = 1;
})().catch(err => {
  console.error(err);
  process.exit(1);
});
