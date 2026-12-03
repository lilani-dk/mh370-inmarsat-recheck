// Idea 2 (2026-12-03): received signal strength (C/No, Rx power at the Perth GES) as a sensor of where the satellite was
// relative to the aircraft's nose. Calibration: the flights with ACARS position reports in the full log (MH371 7 Mar
// 01:34-07:24 and MH370 16:41-17:07; data/acars.json from src/acars.js), giving position, altitude and TRUE HEADING every
// 5 minutes. For every received R/T-channel burst in level flight: satellite elevation and azimuth seen from the aircraft,
// the azimuth relative to the nose (0 = ahead, 90 = right wing, 270 = left wing). Then: does C/No depend on that geometry,
// and what would the hourly handshakes of 19:41-00:19 say about the heading.
// Satellites: IOR = Inmarsat-3F1 (TLE from Space-Track, src/3le.txt, SGP4 via satellite.js), POR = Inmarsat-3F3, taken
// at its nominal slot 178.0 E on the equator (only elevation/azimuth are needed here; a 0.1 deg slot error moves them < 0.2 deg).
// Output data/signal.json stays local (rows derived from the leaked log).
//   node src/signal.js
'use strict';
const fs = require('fs'), path = require('path'), SJ = require('satellite.js');
const R = path.join(__dirname, '..');
for (const f of ['data/full-su.json', 'data/acars.json', 'src/3le.txt']) if (!fs.existsSync(path.join(R, f))) { console.log('needs', f, '(see README)'); process.exit(0); }
const SU = JSON.parse(fs.readFileSync(path.join(R, 'data', 'full-su.json'), 'utf8')).map(r => ({ ...r, ms: Date.parse(r.t) }));
const TR = JSON.parse(fs.readFileSync(path.join(R, 'data', 'acars.json'), 'utf8')).track.map(p => ({ ...p, ms: Date.parse(p.t) }));
const rad = Math.PI / 180, A = 6378.137, E2 = 6.69437999014e-3;
const ecef = (lat, lon, h) => { const sl = Math.sin(lat * rad), N = A / Math.sqrt(1 - E2 * sl * sl); return [(N + h) * Math.cos(lat * rad) * Math.cos(lon * rad), (N + h) * Math.cos(lat * rad) * Math.sin(lon * rad), (N * (1 - E2) + h) * sl]; };
// IOR satellite from the TLE closest in time
const L = fs.readFileSync(path.join(R, 'src', '3le.txt'), 'utf8').split(/\r?\n/).filter(Boolean), TLE = [];
for (let i = 0; i + 2 < L.length + 1; i += 3) if (L[i + 1] && L[i + 1].startsWith('1 ')) { const rec = SJ.twoline2satrec(L[i + 1], L[i + 2]); rec._ep = Date.UTC(2000 + +L[i + 1].slice(18, 20), 0, 1) + (+L[i + 1].slice(20, 32) - 1) * 864e5; TLE.push(rec); }
function satPos(region, ms) {
  if (region === 'POR') { const r = 42164.17; return [r * Math.cos(178.0 * rad), r * Math.sin(178.0 * rad), 0]; }
  const rec = TLE.reduce((b, x) => Math.abs(x._ep - ms) < Math.abs(b._ep - ms) ? x : b), d = new Date(ms), p = SJ.eciToEcf(SJ.propagate(rec, d).position, SJ.gstime(d));
  return [p.x, p.y, p.z];
}
function look(region, ms, lat, lon, hKm) {   // elevation and true azimuth of the satellite seen from the aircraft
  const P = ecef(lat, lon, hKm), S = satPos(region, ms), d = [S[0] - P[0], S[1] - P[1], S[2] - P[2]], n = Math.hypot(...d);
  const sp = Math.sin(lat * rad), cp = Math.cos(lat * rad), sl = Math.sin(lon * rad), cl = Math.cos(lon * rad);
  const e = -sl * d[0] + cl * d[1], nn = -sp * cl * d[0] - sp * sl * d[1] + cp * d[2], u = cp * cl * d[0] + cp * sl * d[1] + sp * d[2];
  return { el: Math.asin(u / n) / rad, az: (Math.atan2(e, nn) / rad + 360) % 360, range_km: n };
}
const wrap = x => ((x % 360) + 360) % 360;
const hdgOf = p => p.thdg != null ? wrap(p.thdg) : (p.track ?? null);
// position at a time: linear between two ACARS samples of the same flight at most 330 s apart
function posAt(ms) {
  const i = TR.findIndex(p => p.ms > ms); if (i <= 0) return null;
  const a = TR[i - 1], b = TR[i]; if (a.flight !== b.flight || b.ms - a.ms > 330e3) return null;
  const f = (ms - a.ms) / (b.ms - a.ms), ha = hdgOf(a), hb = hdgOf(b); if (ha == null || hb == null) return null;
  const dh = ((hb - ha + 540) % 360) - 180;
  return { flight: a.flight, lat: a.lat + f * (b.lat - a.lat), lon: a.lon + f * (b.lon - a.lon), alt_ft: a.alt_ft + f * (b.alt_ft - a.alt_ft),
    hdg: wrap(ha + f * dh), turn: Math.abs(dh), level: Math.abs(b.alt_ft - a.alt_ft) < 300 && a.alt_ft > 20000 };
}
const stats = a => { if (!a.length) return null; const n = a.length, m = a.reduce((x, y) => x + y, 0) / n, s = [...a].sort((x, y) => x - y);
  return { n, mean: +m.toFixed(2), sd: n > 1 ? +Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / (n - 1)).toFixed(2) : 0, median: s[n >> 1], p10: s[Math.floor(n * 0.1)], p90: s[Math.floor(n * 0.9)] }; };
const kind = r => /^C-/.test(r.type) ? 'C' : /R600/.test(r.ch) ? 'R600' : /R1200/.test(r.ch) ? 'R1200' : /T1200/.test(r.ch) ? 'T1200' : 'other';

// ---- A. every received burst with a known position and heading
const rows = [];
for (const r of SU) {
  if (r.cno == null || !/RX/.test(r.type)) continue;
  const p = posAt(r.ms); if (!p) continue;
  const reg = r.ch.slice(0, 3), lk = look(reg, r.ms, p.lat, p.lon, p.alt_ft * 0.3048e-3);
  rows.push({ t: r.t.slice(0, 19), flight: p.flight, reg, kind: kind(r), su: (r.su || '').slice(0, 4), cno: r.cno, rx: r.rx,
    lat: +p.lat.toFixed(3), lon: +p.lon.toFixed(3), alt_ft: Math.round(p.alt_ft), hdg: +p.hdg.toFixed(1), level: p.level, turn: +p.turn.toFixed(1),
    el: +lk.el.toFixed(2), az: +lk.az.toFixed(1), rel: +wrap(lk.az - p.hdg).toFixed(1) });
}
const out = { calibration: {}, bins: {}, handshakes: [], logon_requests: [] };
const lvl = rows.filter(x => x.level && x.turn < 5);
for (const k of ['R1200', 'T1200', 'R600', 'C']) for (const reg of ['IOR', 'POR']) {
  const s = lvl.filter(x => x.kind === k && x.reg === reg); if (!s.length) continue;
  out.calibration[`${reg} ${k}`] = { cno: stats(s.map(x => x.cno)), rx: stats(s.map(x => x.rx)), el: stats(s.map(x => x.el)), rel: stats(s.map(x => x.rel)) };
}
// per 5-minute ACARS segment: median C/No of R1200+T1200 bursts, with the geometry (the bursts in a segment share it)
const seg = new Map();
for (const x of lvl.filter(x => x.kind === 'R1200' || x.kind === 'T1200')) {
  const key = x.flight + ' ' + x.reg + ' ' + x.t.slice(0, 15); if (!seg.has(key)) seg.set(key, []); seg.get(key).push(x);
}
out.segments = [...seg.entries()].map(([k, a]) => { const c = a.map(x => x.cno).sort((p, q) => p - q), rx = a.map(x => x.rx).sort((p, q) => p - q), m = a[a.length >> 1];
  return { key: k, n: a.length, cno_med: c[c.length >> 1], rx_med: rx[rx.length >> 1], el: m.el, az: m.az, hdg: m.hdg, rel: m.rel, lat: m.lat, lon: m.lon, alt_ft: m.alt_ft }; });

// ---- B. log-on requests (R600, the first burst after a log-on is started): C/No against the R1200 bursts right after
const reqs = SU.filter(r => /^0x10/.test(r.su || '') && /R600/.test(r.ch) && r.cno != null);
for (const r of reqs) {
  const after = SU.filter(x => x.ch.slice(0, 3) === r.ch.slice(0, 3) && /R1200|T1200/.test(x.ch) && x.cno != null && x.ms > r.ms && x.ms < r.ms + 120e3).map(x => x.cno);
  out.logon_requests.push({ t: r.t.slice(0, 19), reg: r.ch.slice(0, 3), cno: r.cno, rx: r.rx, next_r1200_cno_median: after.length ? after.sort((a, b) => a - b)[after.length >> 1] : null, n_after: after.length });
}

// ---- C. MH370 hourly handshakes and the 00:19 log-on: what each heading would put the satellite at.
const hs = SU.filter(r => r.ms >= Date.UTC(2014, 2, 7, 19) && r.ms < Date.UTC(2014, 2, 8, 1) && r.cno != null && /R-Channel/.test(r.type));
// two families of positions on each arc: a southern track (DSTG-style, about 180-190 T) and a northern track (about 330-350 T).
// The arc positions themselves do not matter much: elevation follows from the BTO arc (the arc IS a ring of equal elevation,
// almost), so only the relative azimuth changes with the heading.
for (const r of hs) {
  const nominalS = { lat: -10 - (r.ms - Date.UTC(2014, 2, 7, 19, 41)) / 36e5 * 6.5, lon: 93.5 - (r.ms - Date.UTC(2014, 2, 7, 19, 41)) / 36e5 * 0.3 };
  const lkS = look('IOR', r.ms, nominalS.lat, nominalS.lon, 10.7);
  // for the north the arcs pass over central Asia; use a point on the same BTO ring, found by matching the elevation
  const north = (() => { let best = null; for (let lat = 10; lat <= 50; lat += 0.25) for (let lon = 60; lon <= 110; lon += 0.25) { const l = look('IOR', r.ms, lat, lon, 10.7); const d = Math.abs(l.el - lkS.el);
    if (d < 0.05 && (!best || Math.abs(lon - 85) < Math.abs(best.lon - 85))) best = { lat, lon, ...l }; } return best; })();
  out.handshakes.push({ t: r.t.slice(0, 19), kind: kind(r), su: (r.su || '').slice(0, 4), cno: r.cno, rx: r.rx, el: +lkS.el.toFixed(1),
    south: { lat: +nominalS.lat.toFixed(1), lon: +nominalS.lon.toFixed(1), az: +lkS.az.toFixed(0), rel_if_hdg_180: +wrap(lkS.az - 180).toFixed(0), rel_if_hdg_190: +wrap(lkS.az - 190).toFixed(0) },
    north: north ? { lat: north.lat, lon: north.lon, az: +north.az.toFixed(0), rel_if_hdg_330: +wrap(north.az - 330).toFixed(0), rel_if_hdg_350: +wrap(north.az - 350).toFixed(0) } : null });
}
// ---- D. the AES Process sheet: every log-on session 5-8 March with the antenna the terminal logged on with (Ant Gain),
// its class (Class 1 = data only, Class 3 = data + voice) and initial R-channel EIRP. Which INITIAL log-ons came after a
// power-up (no session in the 10 minutes before) and which antenna they used.
const XLSX_PATH = path.join(R, 'src', 'full', 'full-log.xlsx');
if (fs.existsSync(XLSX_PATH)) {
  const X = require('xlsx'), s = X.utils.sheet_to_json(X.readFile(XLSX_PATH).Sheets['AES Process'], { header: 1, raw: false }), H = s[0], c = n => H.indexOf(n);
  const ms = x => { const m = /^(\d{1,2})\/(\d{2})\/(\d{4}) (\d{2}:\d{2}:\d{2}(\.\d+)?)/.exec(x || ''); return m ? Date.parse(`${m[3]}-${m[2]}-${m[1].padStart(2, '0')}T${m[4]}Z`) : NaN; };
  const ses = s.slice(1).map(r => ({ start: ms(r[c('Logon Request Time')]), end: ms(r[c('Event Time')]), gain: r[c('Ant Gain')], reg: r[c('Region')], type: r[c('Logon Type')],
    reason: r[c('Logoff Reason')], cls: r[c('Neg Class')], eirp: r[c('Initial R-Ch EIRP (dBW)')] })).filter(x => !isNaN(x.start)).sort((a, b) => a.start - b.start);
  out.sessions = ses.map((x, i) => {
    const prevEnd = Math.max(-Infinity, ...ses.slice(0, i).map(p => p.end)), idle_min = isFinite(prevEnd) ? (x.start - prevEnd) / 60e3 : null;
    return { start: new Date(x.start).toISOString().slice(0, 19), end: new Date(x.end).toISOString().slice(0, 19), gain: x.gain, reg: x.reg, type: x.type, cls: x.cls, eirp: x.eirp, reason: x.reason,
      idle_min: idle_min == null ? null : +idle_min.toFixed(1),
      // a restart: INITIAL after 10+ min with no session, or INITIAL in the same ocean region while the old session was still open
      cold_start: x.type === 'INITIAL' && (idle_min == null || idle_min > 10 || (i > 0 && ses[i - 1].reg === x.reg && idle_min < 1)) };
  });
  out.cold_starts = out.sessions.filter(x => x.cold_start);
  out.gain_summary = ['High-gain', 'Low-gain'].map(g => ({ gain: g, sessions: out.sessions.filter(x => x.gain === g).length, classes: [...new Set(out.sessions.filter(x => x.gain === g).map(x => x.cls + ' ' + x.eirp + ' dBW'))] }));
}
out.rows = rows;
fs.writeFileSync(path.join(R, 'data', 'signal.json'), JSON.stringify(out, null, 1) + '\n');

console.log('bursts with known geometry', rows.length, ' level, not turning', lvl.length);
console.log('\nA. per region and channel (level flight):');
for (const [k, v] of Object.entries(out.calibration)) console.log(' ', k.padEnd(10), 'C/No', JSON.stringify(v.cno), '\n             Rx', JSON.stringify(v.rx), '\n             el', JSON.stringify(v.el), ' rel', JSON.stringify(v.rel));
console.log('\n5-min segments (R1200+T1200 median):');
for (const s of out.segments) console.log(' ', s.key.padEnd(30), 'n', String(s.n).padStart(3), 'C/No', String(s.cno_med).padStart(6), 'Rx', String(s.rx_med).padStart(7), 'el', String(s.el).padStart(6), 'az', String(s.az).padStart(6), 'hdg', String(s.hdg).padStart(6), 'rel', String(s.rel).padStart(6));
console.log('\nB. log-on requests (R600) C/No vs the R1200/T1200 bursts in the next 2 min:');
for (const x of out.logon_requests) console.log(' ', x.t, x.reg, 'req C/No', String(x.cno).padStart(6), 'Rx', String(x.rx).padStart(7), ' after', x.next_r1200_cno_median, `(n ${x.n_after})`);
console.log('\nC. MH370 bursts 19:00-01:00 and the geometry under each heading family:');
if (out.cold_starts) {
  console.log('\nD. antenna per session:', JSON.stringify(out.gain_summary));
  console.log('   restarts (INITIAL after 10+ min idle, or INITIAL in the same region while still logged on):');
  for (const x of out.cold_starts) console.log('  ', x.start, x.reg, x.gain.padEnd(9), x.cls, x.eirp, 'dBW  idle', x.idle_min, 'min  until', x.end, x.reason);
}
for (const h of out.handshakes) console.log(' ', h.t, h.kind.padEnd(5), 'C/No', String(h.cno).padStart(6), 'Rx', String(h.rx).padStart(7), 'el', h.el, '| S', JSON.stringify(h.south), '| N', JSON.stringify(h.north));
