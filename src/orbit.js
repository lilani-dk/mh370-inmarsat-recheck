// Phase 3: Inmarsat-3F1's published ephemeris (JON Table 4) against an independent orbit record: US Space Force TLEs from
// Space-Track (NORAD 23839), propagated with SGP4 (satellite.js 5.0.0) and rotated from TEME to Earth-fixed (GMST).
// TLE accuracy for a geostationary satellite is a few km, so agreement at that level supports the published ephemeris.
//   node src/orbit.js   -> data/orbit-check.json
'use strict';
const fs = require('fs'), path = require('path'), sat = require('satellite.js');
const R = path.join(__dirname, '..');
const IN = require('../inputs/jon-inputs.json');
const lines = fs.readFileSync(path.join(R, 'src', '3le.txt'), 'utf8').split(/\r?\n/).filter(Boolean);
const tles = []; for (let i = 0; i + 2 < lines.length + 1; i += 3) if (lines[i + 1] && lines[i + 1].startsWith('1 ')) { const rec = sat.twoline2satrec(lines[i + 1], lines[i + 2]);
  const yy = +lines[i + 1].slice(18, 20), doy = +lines[i + 1].slice(20, 32); rec._epoch = Date.UTC(2000 + yy, 0, 1) + (doy - 1) * 864e5; tles.push(rec); }
const uniq = [...new Map(tles.map(t => [t._epoch, t])).values()].sort((a, b) => a._epoch - b._epoch);
const secs = t => { const [h, m, s] = t.split(':').map(Number); return h * 3600 + m * 60 + s; };
const when = t => { const s = secs(t); return new Date(Date.UTC(2014, 2, 7) + s * 1000); };   // 24:10 = 00:10 on 8 March
function ecef(rec, d) { const pv = sat.propagate(rec, d), g = sat.gstime(d), p = sat.eciToEcf(pv.position, g);
  // velocity: numerical, Earth-fixed
  const d2 = new Date(d.getTime() + 1000), p2 = sat.eciToEcf(sat.propagate(rec, d2).position, sat.gstime(d2));
  return { p: [p.x, p.y, p.z], v: [p2.x - p.x, p2.y - p.y, p2.z - p.z] }; }
const norm = a => Math.hypot(...a), sub = (a, b) => a.map((x, i) => x - b[i]);
const G = IN.constants.perth_ges_ecef_km.value, C = 299792.458;
const rows = [], res = {};
for (const rec of uniq.filter(r => Math.abs(r._epoch - Date.UTC(2014, 2, 7, 20)) < 4 * 864e5)) {
  const ep = new Date(rec._epoch).toISOString().slice(0, 16), out = [];
  for (const r of IN.satellite_table4.rows) {
    const d = when(r[0]), mine = ecef(rec, d), jp = r.slice(1, 4), jv = r.slice(4, 7);
    const dp = norm(sub(mine.p, jp)), dv = norm(sub(mine.v, jv)) * 1000;   // m/s
    // what the difference does to a BTO: the GES leg changes by the projection on the GES direction; the aircraft leg at most
    // by the full difference; bound the round-trip effect as 2*(|dGES| + |dp|)/c
    const dGes = norm(sub(mine.p, G)) - norm(sub(jp, G));
    out.push({ t: r[0], d_pos_km: +dp.toFixed(2), d_vel_ms: +dv.toFixed(3), d_ges_range_km: +dGes.toFixed(2), bto_effect_max_us: +((2 * (Math.abs(dGes) + dp)) / C * 1e6).toFixed(1),
      jon_lat: +(Math.asin(jp[2] / norm(jp)) * 180 / Math.PI).toFixed(3), tle_lat: +(Math.asin(mine.p[2] / norm(mine.p)) * 180 / Math.PI).toFixed(3) });
  }
  res[ep] = { epoch_hours_from_7mar20utc: +((rec._epoch - Date.UTC(2014, 2, 7, 20)) / 36e5).toFixed(1), max_d_pos_km: Math.max(...out.map(o => o.d_pos_km)), mean_d_pos_km: +(out.reduce((a, o) => a + o.d_pos_km, 0) / out.length).toFixed(2), rows: out };
}
fs.writeFileSync(path.join(R, 'data', 'orbit-check.json'), JSON.stringify(res, null, 1) + '\n');
for (const [ep, r] of Object.entries(res)) console.log(`TLE epoch ${ep} (${r.epoch_hours_from_7mar20utc} h from 20 UTC): position difference mean ${r.mean_d_pos_km} km, max ${r.max_d_pos_km} km`);
const best = Object.values(res).sort((a, b) => Math.abs(a.epoch_hours_from_7mar20utc) - Math.abs(b.epoch_hours_from_7mar20utc))[0];
console.log('\nclosest TLE, per time:'); for (const o of best.rows) console.log(' ', o.t, 'dpos', o.d_pos_km, 'km  dvel', o.d_vel_ms, 'm/s  GES-range diff', o.d_ges_range_km, 'km  lat JON', o.jon_lat, 'TLE', o.tle_lat, ' BTO effect <=', o.bto_effect_max_us, 'us');
