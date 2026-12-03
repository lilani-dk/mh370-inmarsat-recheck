// Phase 2a/2b: calibrate BTO and BFO from the raw log ourselves, and test the calibration on the known part of the flight.
// Geometry: Inmarsat-3F1 ephemeris (JON Table 4) and the Perth GES position (JON Table 2), via src/model.js. The published bias (-495,679 us) and the published
// BFO bias (150 Hz) are NOT used: they are what we re-derive.
//   node src/calib.js   -> data/calib.json
'use strict';
const fs = require('fs'), path = require('path');
const R = path.join(__dirname, '..');
const M = require('./model'), IN = M.IN;
const BIAS_JON = IN.constants.bto_bias_us.value;
const LOG = JSON.parse(fs.readFileSync(path.join(R, 'data', 'log.json'), 'utf8'));
const sec = t => { const d = new Date(t); return (d - Date.UTC(2014, 2, 7)) / 1000; };   // seconds after 7 Mar 00:00 UTC
const geomBto = M.geometry;   // pure round-trip geometry, us
const mean = a => a.reduce((x, y) => x + y, 0) / a.length, sd = a => { const m = mean(a); return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length - 1)); };

// positions. Ground: KLIA aerodrome reference point (AIP Malaysia: 02 44 33 N 101 42 38 E), the aircraft at stand C1 then
// taxiing (within ~3 km). Flight: the six ACARS samples (SIR Table 1.9A; 16:51:43 longitude printed "01.988" = 101.988).
const KLIA = { lat: 2 + 44 / 60 + 33 / 3600, lon: 101 + 42 / 60 + 38 / 3600, h: 0.02 };
// Three printed values are corrected (2026-12-03), each a single-digit misprint:
//  - 16:41:43 latitude 2.667 -> 2.767: 2.667 is 9 km south of runway 32R, which the aircraft had just left (103 ft);
//    2.767 is the runway's north end.
//  - 17:01:43 longitude 102.434 -> 102.534 and 17:06:43 102.713 -> 102.813: the printed points lie 10.2 and 10.4 km off the
//    straight track through 16:46:43 and 16:56:43 (headings 26-28 deg throughout), the corrected ones 0.2 and 0.4 km.
// The raw ACARS downlinks in the full log read the corrected values.
const AC = [['16:41:43', 2.767, 101.715, 103], ['16:46:43', 3.074, 101.760, 10582], ['16:51:43', 3.553, 101.988, 21193], ['16:56:43', 4.109, 102.251, 28938],
  ['17:01:43', 4.708, 102.534, 34998], ['17:06:43', 5.299, 102.813, 35004]].map(([t, lat, lon, ft]) => { const [h, m, s] = t.split(':').map(Number); return { s: h * 3600 + m * 60 + s, lat, lon, h: ft * 0.3048 / 1000 }; });
function acPos(s) {   // linear between ACARS samples; velocity from the segment
  let i = 0; while (i < AC.length - 2 && AC[i + 1].s <= s) i++;
  const a = AC[i], b = AC[i + 1], f = (s - a.s) / (b.s - a.s), lat = a.lat + f * (b.lat - a.lat), lon = a.lon + f * (b.lon - a.lon), h = a.h + f * (b.h - a.h);
  const dn = (b.lat - a.lat) * 111.32e3, de = (b.lon - a.lon) * 111.32e3 * Math.cos(lat * Math.PI / 180), dt = b.s - a.s;
  return { lat, lon, h, track: (Math.atan2(de, dn) * 180 / Math.PI + 360) % 360, gs: Math.hypot(dn, de) / dt, vs: (b.h - a.h) * 1000 / dt, extrap: s < a.s || s > b.s };
}

const out = { ground: {}, flight: {}, notes: [] };
// ---- BTO ----
const rch = LOG.filter(r => r.ch === 'R' && r.bto != null);
const isR1200 = r => /R1200/.test(r.channel);
const ground = rch.filter(r => isR1200(r) && sec(r.t) < 16 * 3600 + 40 * 60);
const gB = ground.map(r => { const s = sec(r.t); return { t: r.t.slice(11, 19), s, bto: r.bto, bias: r.bto - geomBto(s, KLIA.lat, KLIA.lon, KLIA.h) }; });
out.ground.bto = { n: gB.length, bias_mean_us: +mean(gB.map(x => x.bias)).toFixed(1), bias_sd_us: +sd(gB.map(x => x.bias)).toFixed(1), jon_bias_us: BIAS_JON,
  values_us: [...new Set(gB.map(x => x.bto))].sort((a, b) => a - b) };
const BIAS = out.ground.bto.bias_mean_us;
// in flight with known positions (16:41:43 - 17:06:43)
const fl = rch.filter(r => isR1200(r) && sec(r.t) >= AC[0].s && sec(r.t) <= AC[AC.length - 1].s + 60);
const fB = fl.map(r => { const s = sec(r.t), p = acPos(s), pred = geomBto(s, p.lat, p.lon, p.h) + BIAS; return { t: r.t.slice(11, 19), bto: r.bto, pred: Math.round(pred), res: Math.round(r.bto - pred), km: +((r.bto - pred) / 2 * 0.299792458).toFixed(1) }; });
out.flight.bto = { n: fB.length, res_mean_us: +mean(fB.map(x => x.res)).toFixed(1), res_sd_us: +sd(fB.map(x => x.res)).toFixed(1), rows: fB };
// ---- BFO ----
const gF = LOG.filter(r => r.ch === 'R' && r.bfo != null && isR1200(r) && sec(r.t) < 16 * 3600 + 27 * 60).map(r => { const s = sec(r.t), parts = ({ sum: M.bfoMotion(s, KLIA.lat, KLIA.lon, KLIA.h, 0, 0, 0) }); return { t: r.t.slice(11, 19), bfo: r.bfo, bias: r.bfo - parts.sum, safc_extrapolated: s < 16.5 * 3600 }; });
out.ground.bfo = { n: gF.length, bias_mean_hz: +mean(gF.map(x => x.bias)).toFixed(1), bias_sd_hz: +sd(gF.map(x => x.bias)).toFixed(1), jon_bias_hz: 150,
  note: 'at the stand before push-back (16:00-16:27); the satellite+AFC term before 16:30 is held at its 16:30 value (JON Table 9 starts at 16:30)' };
// JON Table 4 starts at 16:30; before that the cubic Hermite is extrapolated and bends sharply (~0.8 Hz/min against ~0.2 Hz/min
// inside the table). Alternative: hold the 16:30-16:45 slope of the satellite terms linear back to 16:00.
const T0 = 16.5 * 3600, T1 = 16.75 * 3600, f0 = M.bfoMotion(T0, KLIA.lat, KLIA.lon, KLIA.h, 0, 0, 0), k0 = (M.bfoMotion(T1, KLIA.lat, KLIA.lon, KLIA.h, 0, 0, 0) - f0) / (T1 - T0);
const gL = gF.map(x => { const s = (Date.parse(LOG.find(r => r.t.slice(11, 19) === x.t).t) - Date.UTC(2014, 2, 7)) / 1000; return x.bfo - (s < T0 ? f0 + k0 * (s - T0) : M.bfoMotion(s, KLIA.lat, KLIA.lon, KLIA.h, 0, 0, 0)); });
out.ground.bfo_linear_satellite_before_1630 = { bias_mean_hz: +mean(gL).toFixed(1), bias_sd_hz: +sd(gL).toFixed(1) };
const BB = out.ground.bfo.bias_mean_hz;
const fF = LOG.filter(r => r.ch === 'R' && r.bfo != null && isR1200(r) && sec(r.t) >= AC[0].s && sec(r.t) <= AC[AC.length - 1].s + 60).map(r => {
  const s = sec(r.t), p = acPos(s), parts = ({ sum: M.bfoMotion(s, p.lat, p.lon, p.h, p.track, p.gs, p.vs) }); return { t: r.t.slice(11, 19), bfo: r.bfo, pred: Math.round(parts.sum + BB), res: Math.round(r.bfo - parts.sum - BB), gs_kt: Math.round(p.gs / 0.514444), vs_fpm: Math.round(p.vs * 196.85) }; });
out.flight.bfo = { n: fF.length, res_mean_hz: +mean(fF.map(x => x.res)).toFixed(1), res_sd_hz: +sd(fF.map(x => x.res)).toFixed(1), rows: fF };
fs.writeFileSync(path.join(R, 'data', 'calib.json'), JSON.stringify(out, null, 1) + '\n');
console.log('GROUND BTO  n', out.ground.bto.n, 'bias', out.ground.bto.bias_mean_us, '+/-', out.ground.bto.bias_sd_us, 'us  (JON', BIAS_JON, ') values', out.ground.bto.values_us.join(','));
console.log('FLIGHT BTO  n', out.flight.bto.n, 'residual', out.flight.bto.res_mean_us, '+/-', out.flight.bto.res_sd_us, 'us');
for (const x of fB) console.log('   ', x.t, x.bto, x.pred, x.res, 'us', x.km, 'km');
console.log('GROUND BFO  n', out.ground.bfo.n, 'bias', out.ground.bfo.bias_mean_hz, '+/-', out.ground.bfo.bias_sd_hz, 'Hz  (JON 150)');
console.log('GROUND BFO  with the satellite term held linear before 16:30:', out.ground.bfo_linear_satellite_before_1630.bias_mean_hz, '+/-', out.ground.bfo_linear_satellite_before_1630.bias_sd_hz, 'Hz');
console.log('FLIGHT BFO  n', out.flight.bfo.n, 'residual', out.flight.bfo.res_mean_hz, '+/-', out.flight.bfo.res_sd_hz, 'Hz');
for (const x of fF) console.log('   ', x.t, x.bfo, x.pred, x.res, 'Hz', x.gs_kt, 'kt', x.vs_fpm, 'fpm');
