// Parse the official readable SU log (MOT Malaysia, "MH370 Data Communication Logs", 47 pp., created 2014-05-23) into rows.
//   node src/parse.js   -> data/log.json, data/log.csv
'use strict';
const fs = require('fs'), path = require('path');
const R = path.join(__dirname, '..'), txt = fs.readFileSync(path.join(R, 'src', 'log.txt'), 'utf8');
const rows = [], skipped = [];
const RE = /^\s*(\d{1,2})\/(\d{2})\/(\d{4})\s+(\d{2}):(\d{2}):(\d{2}\.\d{3})\s+(IOR-\S+)\s+(\S+)\s+(\d+)\s+(\d+)\s+([A-Z])-Channel (RX|TX)\s*(.*?)\s*$/;
let page = 1;
for (const line of txt.split(/\r?\n/)) {
  if (/\f/.test(line)) page += (line.match(/\f/g) || []).length;
  const m = RE.exec(line.replace(/\f/g, ''));
  if (!m) { if (/^\s*\d{1,2}\/\d{2}\/2014/.test(line)) skipped.push(line.trim()); continue; }
  let rest = m[13], bfo = null, bto = null;
  // trailing BFO [BTO]; the SU type can be empty (e.g. the 00:19:29 log-on request), then the line ends in the numbers only
  const n0 = /^(-?\d+)(?:\s{2,}(-?\d+))?$/.exec(rest), n = n0 ? null : /^(.*?)\s{2,}(-?\d+)(?:\s{2,}(-?\d+))?$/.exec(rest);
  if (n0) { rest = ''; bfo = +n0[1]; if (n0[2] !== undefined) bto = +n0[2]; }
  else if (n) { rest = n[1]; bfo = +n[2]; if (n[3] !== undefined) bto = +n[3]; }
  const t = `${m[3]}-${m[2]}-${m[1].padStart(2, '0')}T${m[4]}:${m[5]}:${m[6]}Z`;
  rows.push({ t, channel: m[7], region: m[8], ges: m[9], unit: +m[10], ch: m[11], dir: m[12], su: rest.trim(), bfo, bto, page });
}
rows.sort((a, b) => a.t < b.t ? -1 : a.t > b.t ? 1 : 0);   // the PDF is ordered by channel in places; keep one time order
fs.writeFileSync(path.join(R, 'data', 'log.json'), JSON.stringify(rows, null, 0).replace(/},{/g, '},\n{') + '\n');
fs.writeFileSync(path.join(R, 'data', 'log.csv'), 'time_utc,channel_name,ocean_region,ges_octal,channel_unit,channel_type,dir,su_type,bfo_hz,bto_us,page\n' +
  rows.map(r => [r.t, r.channel, r.region, r.ges, r.unit, r.ch, r.dir, '"' + r.su.replace(/"/g, '""') + '"', r.bfo ?? '', r.bto ?? '', r.page].join(',')).join('\n') + '\n');
const by = rows.reduce((a, r) => (a[r.ch + '-' + r.dir] = (a[r.ch + '-' + r.dir] || 0) + 1, a), {});
console.log('rows', rows.length, JSON.stringify(by), '| with BFO', rows.filter(r => r.bfo != null).length, '| with BTO', rows.filter(r => r.bto != null).length, '| skipped', skipped.length);
console.log('first', rows[0].t, 'last', rows[rows.length - 1].t);
if (skipped.length) console.log('skipped e.g.:\n' + skipped.slice(0, 8).join('\n'));
