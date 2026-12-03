// The ACARS downlinks in the full (leaked) log's "Data2 Gr Log": payloads in hex, 7-bit ASCII with odd parity (bit 7 dropped
// here). Multi-block messages (D26A, D26B, ...) are joined. The B777 POSITION REPORT of the previous flight, MH371 Beijing to
// Kuala Lumpur on 7 March 2014, lists a position every 5 minutes: time (HHMMSS UTC), pressure altitude (ft), CAS (kt), Mach,
// TAT, SAT, latitude, longitude. That flight is a calibration set with known positions for the BTO/BFO model, the received
// signal strength and the antenna switching (ideas 2 and 3, 2026-12-03). Output is local only (derived from the leaked log).
//   node src/acars.js   -> data/acars.json { messages: [...], track: [...] }
'use strict';
const fs = require('fs'), path = require('path');
const R = path.join(__dirname, '..'), XLSX_PATH = path.join(R, 'src', 'full', 'full-log.xlsx');
if (!fs.existsSync(XLSX_PATH)) { console.log('needs src/full/full-log.xlsx (see README)'); process.exit(0); }
const X = require('xlsx');
const rows = X.utils.sheet_to_json(X.readFile(XLSX_PATH).Sheets['Data2 Gr Log'], { header: 1, raw: false });
const H = rows[0], cT = H.indexOf('Time'), cM = H.indexOf('Msg Type'), cH = H.indexOf('Human-Readable');
const iso = s => { const m = /^(\d{1,2})\/(\d{2})\/(\d{4}) (\d{2}:\d{2}:\d{2}\.\d{3})$/.exec(s || ''); return m ? `${m[3]}-${m[2]}-${m[1].padStart(2, '0')}T${m[4]}Z` : null; };
const dec = h => { let s = ''; for (let i = 0; i < h.length; i += 2) { const c = parseInt(h.substr(i, 2), 16) & 0x7f; s += c >= 32 && c < 127 ? String.fromCharCode(c) : (c === 10 || c === 13 ? '\n' : ''); } return s; };
const msgs = [];
for (const r of rows.slice(1)) {
  if (r[cM] !== 'Downlink') continue;
  const m = /payload=([0-9A-F]+)/.exec(r[cH] || ''); if (!m) continue;
  const text = dec(m[1]);
  // ACARS block: SOH mode reg ack label blockid STX msgno(4) flightid(6) text ...; the label is after the registration
  // printable part: mode '2', reg '.9M-MRO', label (2), block id (1), msg no (4), flight (6), text (control chars dropped)
  const hm = /^\W?2\.9M-MRO\W?(..)(.)\W?(\w{4})(\w{6})([\s\S]*)$/.exec(text);
  msgs.push({ t: iso(r[cT]), label: hm ? hm[1] : '', msgno: hm ? hm[3] : '', flight: hm ? hm[4] : '', text: hm ? hm[5] : text });
}
// join the blocks of one message: same flight, msg numbers D26A, D26B ... (letter = block order)
const joined = [];
for (const m of msgs) {
  const base = m.msgno.slice(0, 3), last = joined.at(-1);
  if (last && last.flight === m.flight && last.base === base && /^[A-Z]\d\d[B-Z]$/.test(m.msgno)) last.text += m.text.replace(/^#DFB/, '');
  else joined.push({ t: m.t, label: m.label, base, msgno: m.msgno, flight: m.flight, text: m.text });
}
// position report records
const track = [], seen = new Set();
// Two tables, rows in the same order: (1) GMT ALT CAS MACH TAT SAT LAT LONG, (2) GWT TOTFW WINDIR WINDSP THDG (gross weight lb,
// total fuel lb, wind from deg, wind kt, true heading deg, negative = west of north). Parity errors leave stray characters
// (e.g. "071904 7  8699", "4,49200", a line break inside a row): take the time, then the LAST 7 numbers of a row in table 1,
// and the first and last 4 numbers of a row in table 2; a row of table 2 with fewer than 5 numbers is joined with the next line.
const nums = s => (s.match(/-?\d*\.\d+|-?\d+/g) || []).map(Number);
for (const j of joined.filter(j => /POSITION REPORT/.test(j.text))) {
  const day = j.t.slice(0, 10), flt = (/S(\d{3})\s/.exec(j.text) || [])[1] || j.flight;
  const i1 = j.text.indexOf(' GMT '), i2 = j.text.indexOf(' GWT ');
  if (i1 < 0) continue;
  const t1 = j.text.slice(i1, i2 > 0 ? i2 : undefined).split('\n').slice(1).filter(l => /^\d{6}\s/.test(l));
  const rows1 = t1.map(l => { const n = nums(l.slice(6)); return n.length >= 7 ? { hhmmss: l.slice(0, 6), v: n.slice(-7) } : null; }).filter(Boolean);
  let rows2 = [];
  if (i2 > 0) {
    const ls = j.text.slice(i2).split('\n').slice(1).filter(l => /\d/.test(l) && !/^\.{3}/.test(l));
    for (let k = 0; k < ls.length; k++) { let l = ls[k]; while (nums(l).length < 5 && k + 1 < ls.length) l += ' ' + ls[++k]; const n = nums(l); if (n.length >= 5) rows2.push([n[0], ...n.slice(-4)]); }
  }
  const pair = rows2.length === t1.length;
  rows1.forEach((r, k) => {
    const t = `${day}T${r.hhmmss.slice(0, 2)}:${r.hhmmss.slice(2, 4)}:${r.hhmmss.slice(4, 6)}Z`, [alt, cas, mach, tat, sat, lat, lon] = r.v;
    if (seen.has(t) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return; seen.add(t);
    const w = pair ? rows2[t1.findIndex(l => l.startsWith(r.hhmmss))] : null;
    track.push({ t, flight: 'MH' + flt, alt_ft: alt, cas_kt: cas, mach, tat, sat, lat, lon,
      ...(w ? { gw_lb: w[0], fuel_lb: w[1], wind_dir: w[2], wind_kt: w[3], thdg: w[4] } : {}) });
  });
}
track.sort((a, b) => a.t.localeCompare(b.t));
// ground track from the neighbouring positions; a table-2 row whose heading is more than 45 deg off the track (in the air) was
// shifted by a parity error: drop its table-2 values (crab angle in these winds is under 15 deg)
const brg = (a, b) => { const r = Math.PI / 180, y = Math.sin((b.lon - a.lon) * r) * Math.cos(b.lat * r), x = Math.cos(a.lat * r) * Math.sin(b.lat * r) - Math.sin(a.lat * r) * Math.cos(b.lat * r) * Math.cos((b.lon - a.lon) * r); return (Math.atan2(y, x) / r + 360) % 360; };
const gap = p => (Date.parse(p.t) / 1000);
track.forEach((p, i) => {
  const a = track[i - 1], b = track[i + 1];
  const nb = [a, b].filter(q => q && q.flight === p.flight && Math.abs(gap(q) - gap(p)) <= 330);
  if (nb.length === 2) p.track = +brg(nb[0], nb[1]).toFixed(1); else if (nb.length === 1) p.track = +(nb[0] === a ? brg(a, p) : brg(p, b)).toFixed(1);
  if (p.thdg != null && p.track != null && p.alt_ft > 5000) {
    const d = Math.abs(((p.thdg + 360) % 360 - p.track + 540) % 360 - 180);
    if (d > 45) { p.table2_bad = true; for (const k of ['gw_lb', 'fuel_lb', 'wind_dir', 'wind_kt', 'thdg']) delete p[k]; }
  }
});
fs.writeFileSync(path.join(R, 'data', 'acars.json'), JSON.stringify({ messages: joined.map(j => ({ t: j.t, label: j.label, msgno: j.msgno, flight: j.flight, text: j.text })), track }, null, 1) + '\n');
console.log(joined.length, 'messages,', track.length, 'position records', track.length ? `${track[0].t} to ${track.at(-1).t}` : '');
for (const p of track) console.log(p.t.slice(11, 19), p.flight, String(p.alt_ft).padStart(6), String(p.cas_kt).padStart(6), String(p.mach).padEnd(5), String(p.lat).padStart(8), String(p.lon).padStart(9), 'hdg', String(p.thdg ?? '-').padStart(7), 'wind', p.wind_dir ?? '-', '/', p.wind_kt ?? '-');
