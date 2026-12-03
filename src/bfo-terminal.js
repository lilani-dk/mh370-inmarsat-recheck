// Idea 3 (2026-12-03): a BFO error model for this one terminal (9M-MRO's SDU), from the flights in the full log with known
// positions: MH371 ZBAA-WMKK on 7 March (ACARS position reports every 5 min, data/acars.json from src/acars.js) and the first
// 25 minutes of MH370. Only IOR bursts (the MH370 satellite, Inmarsat-3F1); its position and velocity from the Space-Track
// TLE closest in time (SGP4; velocity good to ~0.2 m/s, see src/orbit.js) because JON Table 4 starts at 16:30.
// The combined satellite translation + Perth AFC term (JON Table 9, 16:30-00:19) is not known for the morning, so every BFO
// is split into  measured = modelled motion terms + B(t) + e,  with B(t) a slow curve (bias + satellite/AFC, running median
// over +-15 min of the residuals of the same flight). The fast part e is what this terminal adds to a BFO in the minutes
// scale: its spread per burst type, its correlation in time, and its size in turns and climbs. And: does the published
// compensation model (DSTG p.29: nominal satellite 64.5 E at 35,788 + 422 km, aircraft at zero altitude, horizontal
// velocity only) fit a second flight better than the variants (no +422 km; altitude included; vertical speed compensated)?
// Output data/bfo-terminal.json stays local (rows derived from the leaked log).
//   node src/bfo-terminal.js
'use strict';
const fs = require('fs'), path = require('path'), SJ = require('satellite.js');
const R = path.join(__dirname, '..');
for (const f of ['data/full-su.json', 'data/acars.json', 'src/3le.txt']) if (!fs.existsSync(path.join(R, f))) { console.log('needs', f, '(see README)'); process.exit(0); }
const M = require('./model'), IN = M.IN, K = Object.fromEntries(Object.entries(IN.constants).map(([k, v]) => [k, v.value]));
const C = K.c_km_s, G = K.perth_ges_ecef_km, FUP = K.f_uplink_mhz * 1e6, FDN = K.f_downlink_mhz * 1e6, rad = Math.PI / 180, A = 6378.137, E2 = 6.69437999014e-3;
const SU = JSON.parse(fs.readFileSync(path.join(R, 'data', 'full-su.json'), 'utf8')).map(r => ({ ...r, ms: Date.parse(r.t) }));
const TR = JSON.parse(fs.readFileSync(path.join(R, 'data', 'acars.json'), 'utf8')).track.map(p => ({ ...p, ms: Date.parse(p.t) }));
const ecef = (lat, lon, h) => { const sl = Math.sin(lat * rad), N = A / Math.sqrt(1 - E2 * sl * sl); return [(N + h) * Math.cos(lat * rad) * Math.cos(lon * rad), (N + h) * Math.cos(lat * rad) * Math.sin(lon * rad), (N * (1 - E2) + h) * sl]; };
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], norm = a => Math.hypot(a[0], a[1], a[2]);
const L = fs.readFileSync(path.join(R, 'src', '3le.txt'), 'utf8').split(/\r?\n/).filter(Boolean), TLE = [];
for (let i = 0; i + 2 < L.length + 1; i += 3) if (L[i + 1] && L[i + 1].startsWith('1 ')) { const rec = SJ.twoline2satrec(L[i + 1], L[i + 2]); rec._ep = Date.UTC(2000 + +L[i + 1].slice(18, 20), 0, 1) + (+L[i + 1].slice(20, 32) - 1) * 864e5; TLE.push(rec); }
// TLE epochs with a known bad fit (orbit.js: 2014-03-06 13:40, 17 km off) are skipped
const GOOD = TLE.filter(r => Math.abs(r._ep - Date.UTC(2014, 2, 6, 13, 40)) > 30 * 60e3);
function satState(ms) {
  const rec = GOOD.reduce((b, x) => Math.abs(x._ep - ms) < Math.abs(b._ep - ms) ? x : b);
  const f = t => { const d = new Date(t), p = SJ.eciToEcf(SJ.propagate(rec, d).position, SJ.gstime(d)); return [p.x, p.y, p.z]; };
  const p = f(ms), p1 = f(ms - 500), p2 = f(ms + 500); return { p, v: [0, 1, 2].map(k => p2[k] - p1[k]) };   // km, km/s
}
// the motion terms of one burst; variant = which compensation model the terminal is assumed to use
function motion(ms, a, variant = 'dstg') {
  const S = satState(ms), P = ecef(a.lat, a.lon, a.h);
  const sp = Math.sin(a.lat * rad), cp = Math.cos(a.lat * rad), sl = Math.sin(a.lon * rad), cl = Math.cos(a.lon * rad);
  const n = [-sp * cl, -sp * sl, cp], e = [-sl, cl, 0], up = [cp * cl, cp * sl, sp];
  const vh = [0, 1, 2].map(k => (a.gs * Math.cos(a.trk * rad) * n[k] + a.gs * Math.sin(a.trk * rad) * e[k]) / 1000), va = [0, 1, 2].map(k => vh[k] + a.vs / 1000 * up[k]);
  const u = sub(S.p, P), uh = u.map(x => x / norm(u)), g = sub(S.p, G);
  const upAircraft = FUP / C * dot(va, uh), upSat = -FUP / C * dot(S.v, uh), down = -FDN / C * dot(S.v, g) / norm(g);
  const alt = variant === 'no422' ? 35788.12 : 36210.12, nom = [(A + alt) * Math.cos(64.5 * rad), (A + alt) * Math.sin(64.5 * rad), 0];
  const from = variant === 'withalt' ? P : ecef(a.lat, a.lon, 0), vc = variant === 'withvs' ? va : vh;
  const un = sub(nom, from), comp = -FUP / C * dot(vc, un) / norm(un);
  return { upAircraft, upSat, down, comp, sum: upAircraft + upSat + down + comp };
}
// aircraft state at a time: position linear between ACARS samples, velocity from the centred difference of the samples
// (track and ground speed of the 5-min leg the burst is in, blended towards the next leg), vertical speed of the leg
function stateAt(ms) {
  const i = TR.findIndex(p => p.ms > ms); if (i <= 0) return null;
  const a = TR[i - 1], b = TR[i]; if (a.flight !== b.flight || b.ms - a.ms > 330e3) return null;
  const f = (ms - a.ms) / (b.ms - a.ms), lat = a.lat + f * (b.lat - a.lat), lon = a.lon + f * (b.lon - a.lon);
  const dn = (b.lat - a.lat) * 111.2e3, de = (b.lon - a.lon) * 111.2e3 * Math.cos(lat * rad), dt = (b.ms - a.ms) / 1000;
  const ha = a.thdg != null ? (a.thdg + 360) % 360 : null, hb = b.thdg != null ? (b.thdg + 360) % 360 : null;
  const dh = ha != null && hb != null ? Math.abs(((hb - ha + 540) % 360) - 180) : null;
  return { flight: a.flight, lat, lon, h: (a.alt_ft + f * (b.alt_ft - a.alt_ft)) * 0.3048e-3, trk: (Math.atan2(de, dn) / rad + 360) % 360, gs: Math.hypot(dn, de) / dt,
    vs: (b.alt_ft - a.alt_ft) * 0.3048 / dt, alt_ft: a.alt_ft + f * (b.alt_ft - a.alt_ft), dhdg: dh, f };
}
const kind = r => /R600/.test(r.ch) ? 'R600' : /R1200/.test(r.ch) ? 'R1200' : /T1200/.test(r.ch) ? 'T1200' : 'C';
const isLogon = r => /^0x1[05]/.test(r.su || '');
const stats = a => { if (!a.length) return null; const n = a.length, m = a.reduce((x, y) => x + y, 0) / n, s = [...a].sort((x, y) => x - y);
  return { n, mean: +m.toFixed(2), sd: n > 1 ? +Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / (n - 1)).toFixed(2) : 0, median: s[n >> 1], p05: s[Math.floor(n * 0.05)], p95: s[Math.floor(n * 0.95)], absmax: Math.max(...a.map(Math.abs)) }; };

const out = { variants: {}, by_kind: {}, by_phase: {}, turns: [], autocorr: {}, slow: [] };
const base = SU.filter(r => r.ch.startsWith('IOR') && r.bfo != null && /RX/.test(r.type) && !/^C-/.test(r.type)).map(r => ({ r, a: stateAt(r.ms) })).filter(x => x.a);
function run(variant) {
  const rows = base.map(({ r, a }) => { const m = motion(r.ms, a, variant); return { t: r.t.slice(0, 19), ms: r.ms, flight: a.flight, kind: kind(r), logon: isLogon(r), bfo: r.bfo, model: m.sum, res: r.bfo - m.sum,
    alt_ft: Math.round(a.alt_ft), vs_fpm: Math.round(a.vs * 196.85), gs_kt: Math.round(a.gs / 0.514444), trk: +a.trk.toFixed(1), dhdg: a.dhdg }; });
  // slow curve per flight: running median of the residuals (not log-on bursts) within +-15 min
  // (from level bursts when there are any within +-15 min, so a climb or descent does not pull the curve)
  for (const x of rows) { const near = rows.filter(y => y.flight === x.flight && !y.logon && Math.abs(y.ms - x.ms) <= 15 * 60e3), lv = near.filter(y => Math.abs(y.vs_fpm) < 300 && (y.dhdg ?? 0) < 10);
    const w = (lv.length >= 10 ? lv : near).map(y => y.res).sort((p, q) => p - q); x.slow = w.length ? w[w.length >> 1] : null; x.e = x.slow == null ? null : x.res - x.slow; }
  return rows;
}
// the variants are compared where they differ: level flight with a heading change in the 5-min leg (the compensation term
// changes with the track; a wrong model leaves a step that the slow curve cannot follow) and climbs/descents
for (const v of ['dstg', 'no422', 'withalt', 'withvs']) {
  const rows = run(v), use = rows.filter(x => !x.logon && x.e != null);
  out.variants[v] = { all: stats(use.map(x => x.e)), level: stats(use.filter(x => Math.abs(x.vs_fpm) < 300).map(x => x.e)), turning: stats(use.filter(x => (x.dhdg ?? 0) >= 10).map(x => x.e)),
    climb_descent: stats(use.filter(x => Math.abs(x.vs_fpm) >= 1000).map(x => x.e)) };
  if (v === 'dstg') out.rows = rows;
}
const rows = out.rows, use = rows.filter(x => !x.logon && x.e != null);
for (const k of ['R1200', 'T1200', 'R600']) out.by_kind[k] = stats(use.filter(x => x.kind === k && Math.abs(x.vs_fpm) < 300).map(x => x.e));
out.by_kind.logon_bursts = stats(rows.filter(x => x.logon && x.e != null).map(x => x.e));
const phases = { 'cruise (level, < 300 fpm, > 20,000 ft)': x => Math.abs(x.vs_fpm) < 300 && x.alt_ft > 20000, 'climb (> +1,000 fpm)': x => x.vs_fpm > 1000, 'descent (< -1,000 fpm)': x => x.vs_fpm < -1000, 'below 10,000 ft': x => x.alt_ft < 10000 };
for (const [k, f] of Object.entries(phases)) out.by_phase[k] = stats(use.filter(f).map(x => x.e));
// one value per 5-min leg (median of the leg's T1200 bursts), to separate burst noise from what stays for minutes
const legs = new Map(); for (const x of use) { const k = x.flight + x.t.slice(0, 15); if (!legs.has(k)) legs.set(k, []); legs.get(k).push(x); }
out.legs = [...legs.entries()].map(([k, a]) => { const s = a.map(x => x.e).sort((p, q) => p - q); return { leg: k, n: a.length, e_median: +s[s.length >> 1].toFixed(1), e_sd: +(stats(s).sd).toFixed(1), vs_fpm: a[0].vs_fpm, dhdg: a[0].dhdg, slow: +a[0].slow.toFixed(1), trk: a[0].trk, gs_kt: a[0].gs_kt }; });
// correlation of e between bursts by time lag (level flight)
const lvl = use.filter(x => Math.abs(x.vs_fpm) < 300).sort((a, b) => a.ms - b.ms), m0 = stats(lvl.map(x => x.e)).mean, v0 = lvl.reduce((s, x) => s + (x.e - m0) ** 2, 0) / lvl.length;
for (const [lo, hi] of [[0, 2], [2, 10], [10, 60], [60, 300], [300, 900]]) { let s = 0, n = 0; for (let i = 0; i < lvl.length; i++) for (let j = i + 1; j < lvl.length && lvl[j].ms - lvl[i].ms <= hi * 1000; j++) if (lvl[j].ms - lvl[i].ms > lo * 1000) { s += (lvl[i].e - m0) * (lvl[j].e - m0); n++; }
  out.autocorr[`${lo}-${hi} s`] = n ? { r: +(s / n / v0).toFixed(2), pairs: n } : null; }
// the slow curve itself: bias + satellite/AFC, every 10 minutes (to compare its range with JON Table 9's 16:30-00:19 range)
for (const x of rows.filter((x, i, a) => i === 0 || x.ms - a[i - 1].ms > 0)) { const k = x.t.slice(0, 15); if (!out.slow.length || out.slow.at(-1).t !== k) out.slow.push({ t: k, flight: x.flight, slow: x.slow == null ? null : +x.slow.toFixed(1) }); }
// the level of the residual (bias + slow satellite/AFC term) around MH371's descent: level cruise before it, the descent
// legs, and on the ground at KLIA after landing (VS 0; taxi speed ignored, the terminal compensates horizontal motion anyway).
// If the descent legs sit above both the cruise before and the ground after, the descent itself raised the BFO (= vertical
// speed partly compensated); if the ground after matches the descent, the slow term drifted.
const KLIA = { lat: 2 + 44 / 60 + 33 / 3600, lon: 101 + 42 / 60 + 38 / 3600, h: 0.02, trk: 0, gs: 0, vs: 0 };
const lvlRef = new Map();
for (const r of SU.filter(r => r.ch.startsWith('IOR') && r.bfo != null && /R1200|T1200/.test(r.ch) && !isLogon(r) && r.t >= '2014-03-07T06:00' && r.t < '2014-03-07T09:05')) {
  const air = TR.find(p => p.flight === 'MH371' && p.ms > r.ms) && r.ms < Date.UTC(2014, 2, 7, 7, 24, 5), a = air ? stateAt(r.ms) : (r.t >= '2014-03-07T07:33' ? KLIA : null);
  if (!a) continue;
  const k = r.t.slice(11, 15) + 'x', res = r.bfo - motion(r.ms, a, 'dstg').sum, resVs = r.bfo - motion(r.ms, a, 'withvs').sum;
  if (!lvlRef.has(k)) lvlRef.set(k, { n: 0, res: [], resVs: [], vs: [], where: air ? 'air' : 'ground' }); const g = lvlRef.get(k); g.n++; g.res.push(res); g.resVs.push(resVs); g.vs.push(a.vs * 196.85);
}
const med = a => { const s = [...a].sort((p, q) => p - q); return s[s.length >> 1]; };
out.descent_check = [...lvlRef.entries()].map(([k, g]) => ({ t: k, where: g.where, n: g.n, vs_fpm: Math.round(med(g.vs)), res_dstg: +med(g.res).toFixed(1), res_if_vs_compensated: +med(g.resVs).toFixed(1) }));
// MH370's climb with the published satellite terms (JON Tables 4 and 9 via src/model.js): the clean test of vertical speed
const sec = ms => (ms - Date.UTC(2014, 2, 7)) / 1000;
out.mh370_climb = [];
for (const r of SU.filter(r => r.ch.startsWith('IOR') && r.bfo != null && /R1200|T1200/.test(r.ch) && !isLogon(r) && r.ms >= Date.UTC(2014, 2, 7, 16, 46, 43) && r.ms <= Date.UTC(2014, 2, 7, 17, 8))) {
  const a = stateAt(r.ms); if (!a) continue;
  out.mh370_climb.push({ t: r.t.slice(11, 19), vs_fpm: Math.round(a.vs * 196.85), bias_vs_not_compensated: r.bfo - M.bfoMotion(sec(r.ms), a.lat, a.lon, a.h, a.trk, a.gs, a.vs), bias_vs_compensated: r.bfo - M.bfoMotion(sec(r.ms), a.lat, a.lon, a.h, a.trk, a.gs, 0) });
}
const climbing = out.mh370_climb.filter(x => x.vs_fpm > 1000), level = out.mh370_climb.filter(x => Math.abs(x.vs_fpm) < 100);
out.mh370_climb_summary = { climbing: { n: climbing.length, vs_fpm: climbing.length ? med(climbing.map(x => x.vs_fpm)) : null, bias_vs_not_compensated: climbing.length ? +med(climbing.map(x => x.bias_vs_not_compensated)).toFixed(1) : null, bias_vs_compensated: climbing.length ? +med(climbing.map(x => x.bias_vs_compensated)).toFixed(1) : null },
  level: { n: level.length, bias: level.length ? +med(level.map(x => x.bias_vs_not_compensated)).toFixed(1) : null } };
fs.writeFileSync(path.join(R, 'data', 'bfo-terminal.json'), JSON.stringify(out, null, 1) + '\n');

console.log('IOR bursts with a known aircraft state:', rows.length, '(log-on bursts', rows.filter(x => x.logon).length + ')');
console.log('\ncompensation model variants, fast residual e (Hz):');
for (const [k, v] of Object.entries(out.variants)) console.log(' ', k.padEnd(8), 'all sd', v.all.sd, '| level sd', v.level.sd, '| heading change >= 10 deg in the leg: mean', v.turning?.mean, 'sd', v.turning?.sd, `(n ${v.turning?.n})`, '| climb/descent: mean', v.climb_descent?.mean, 'sd', v.climb_descent?.sd, `(n ${v.climb_descent?.n})`);
console.log('\nby burst type (level):'); for (const [k, v] of Object.entries(out.by_kind)) console.log(' ', k.padEnd(13), JSON.stringify(v));
console.log('\nby flight phase:'); for (const [k, v] of Object.entries(out.by_phase)) console.log(' ', k.padEnd(40), JSON.stringify(v));
console.log('\ncorrelation of e by lag (level):', JSON.stringify(out.autocorr));
console.log('\n5-min legs (e median, slow curve):');
for (const l of out.legs) console.log(' ', l.leg.padEnd(20), 'n', String(l.n).padStart(3), 'e', String(l.e_median).padStart(6), '±', String(l.e_sd).padStart(5), ' slow', String(l.slow).padStart(7), ' trk', String(l.trk).padStart(6), 'gs', l.gs_kt, 'vs', String(l.vs_fpm).padStart(6), 'dhdg', l.dhdg);
console.log('\nresidual level around MH371\'s descent (Hz; DSTG model / if VS were compensated):');
for (const x of out.descent_check) console.log(' ', x.t, x.where.padEnd(6), 'n', String(x.n).padStart(4), 'vs', String(x.vs_fpm).padStart(6), ' res', x.res_dstg, '/', x.res_if_vs_compensated);
console.log('\nMH370 climb with the published satellite terms:', JSON.stringify(out.mh370_climb_summary));
