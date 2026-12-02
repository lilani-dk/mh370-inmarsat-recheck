// Phase 5a: compare Malaysia's readable log (data/log.json) with the full SU log that Malaysia Airlines sent to a passenger's
// relative and V. Iannello published on 12 June 2017. The full log is NOT in this repo: download it yourself (see README)
// to src/full/full-log.xlsx. Every message of the readable log is looked up in the full log by time (ms) and channel name,
// and its BFO and BTO compared.
//   node src/fullcheck.js   -> data/full-su.json (not committed), data/fullcheck.json
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const R = path.join(__dirname, '..'), XLSX_PATH = path.join(R, 'src', 'full', 'full-log.xlsx');
if (!fs.existsSync(XLSX_PATH)) { console.log('src/full/full-log.xlsx not found: see README, "The full log"'); process.exit(0); }
const X = require('xlsx');
const sha = crypto.createHash('sha256').update(fs.readFileSync(XLSX_PATH)).digest('hex');
const EXPECT = '61e662fe79687748222473ea3e9ba2ebb4691ea225e9285614c1e47632dce38b';
const wb = X.readFile(XLSX_PATH);
const rows = X.utils.sheet_to_json(wb.Sheets['SU Log'], { header: 1, raw: false });
const H = rows[0], col = n => H.indexOf(n), num = v => v == null || v === '' ? null : +v;
const iso = s => { const m = /^(\d{1,2})\/(\d{2})\/(\d{4}) (\d{2}:\d{2}:\d{2}\.\d{3})$/.exec(s); return m ? `${m[3]}-${m[2]}-${m[1].padStart(2, '0')}T${m[4]}Z` : null; };
const iBto = H.length - 1;   // last column: burst timing offset (us)
const su = rows.slice(2).filter(r => r[0] && iso(r[0])).map(r => ({ t: iso(r[0]), ch: r[col('Channel Name')], type: r[col('Channel Type')], su: r[col('SU Type')],
  rx: num(r[col('Rx Power (dBm)')]), cno: num(r[col('C/No')]), bfo: num(r[col('Frequency Offset (Hz)')]), ber: r[col('Estimated BER')], bto: num(r[iBto]),
  ss: r[col('Superframe Number')], slot: r[col('Slot Number')], contents: r[col('SU Contents')] }));
fs.writeFileSync(path.join(R, 'data', 'full-su.json'), '[' + su.map(r => JSON.stringify(r)).join(',\n') + ']\n');

const LOG = JSON.parse(fs.readFileSync(path.join(R, 'data', 'log.json'), 'utf8'));
const key = r => r.t + '|' + (r.channel || r.ch);
const idx = new Map(); for (const r of su) { const k = key(r); if (!idx.has(k)) idx.set(k, []); idx.get(k).push(r); }
let matched = 0, bfoEq = 0, bfoN = 0, btoEq = 0, btoN = 0; const unmatched = [], diffs = [];
for (const r of LOG) {
  const c = idx.get(key(r)); if (!c) { unmatched.push({ t: r.t, channel: r.channel, su: r.su }); continue; }
  matched++;
  const f = c.find(x => x.bfo === r.bfo && x.bto === r.bto) || c[0];
  if (r.bfo != null) { bfoN++; if (f.bfo === r.bfo) bfoEq++; else diffs.push({ t: r.t, field: 'bfo', official: r.bfo, full: f.bfo }); }
  if (r.bto != null) { btoN++; if (f.bto === r.bto) btoEq++; else diffs.push({ t: r.t, field: 'bto', official: r.bto, full: f.bto }); }
}
// the unmatched rows: is there a full-log row on the same channel within 1 s (the readable log rounds 8 March P-channel times)?
for (const u of unmatched) { const t = Date.parse(u.t); const near = su.filter(x => x.ch === u.channel && Math.abs(Date.parse(x.t) - t) <= 1000); u.full_log_nearby = near.map(x => x.t); }
const out = { full_log_sha256: sha, sha_matches_published_copy: sha === EXPECT, full_log_su_rows: su.length, full_log_first: su[0].t, full_log_last: su.at(-1).t,
  official_rows: LOG.length, matched_same_ms_same_channel: matched, bfo_compared: bfoN, bfo_equal: bfoEq, bto_compared: btoN, bto_equal: btoEq, differences: diffs, unmatched };
fs.writeFileSync(path.join(R, 'data', 'fullcheck.json'), JSON.stringify(out, null, 1) + '\n');
console.log('full log', sha === EXPECT ? 'hash OK' : 'HASH DIFFERS', '|', su.length, 'SU rows', su[0].t, '-', su.at(-1).t);
console.log('official rows', LOG.length, '| matched', matched, '| BFO equal', bfoEq + '/' + bfoN, '| BTO equal', btoEq + '/' + btoN, '| differences', diffs.length);
for (const u of unmatched) console.log('  unmatched', u.t, u.channel, '| full log within 1 s:', u.full_log_nearby.join(', ') || 'none');
