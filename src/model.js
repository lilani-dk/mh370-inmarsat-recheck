// BTO/BFO measurement model (Ashton et al. 2015, "The Search for MH370", J. Navigation 68, "JON"), from published inputs only
// (inputs/jon-inputs.json: JON Tables 2, 4, 9 and constants, each with its source). The published biases are in the inputs
// file but the checks in this repo re-derive them; geometry() and bfoMotion() return the parts without any bias.
// Same code as mh370-search-map/src/flight-paths.js (validated there against JON Table 9 to 3.7 Hz).
'use strict';
const path = require('path');
const IN = require(path.join(__dirname, '..', 'inputs', 'jon-inputs.json'));
const K = Object.fromEntries(Object.entries(IN.constants).map(([k, v]) => [k, v.value]));
const C = K.c_km_s, G = K.perth_ges_ecef_km, FUP = K.f_uplink_mhz * 1e6, FDN = K.f_downlink_mhz * 1e6, rad = Math.PI / 180;
const secs = t => { const [h, m, s] = t.split(':').map(Number); return h * 3600 + m * 60 + s; };   // seconds after 7 Mar 00:00 UTC
const A = 6378.137, E2 = 6.69437999014e-3;
const ecef = (lat, lon, h) => { const sl = Math.sin(lat * rad), N = A / Math.sqrt(1 - E2 * sl * sl);
  return [(N + h) * Math.cos(lat * rad) * Math.cos(lon * rad), (N + h) * Math.cos(lat * rad) * Math.sin(lon * rad), (N * (1 - E2) + h) * sl]; };
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], norm = a => Math.hypot(a[0], a[1], a[2]);
const enu = (lat, lon) => { const sp = Math.sin(lat * rad), cp = Math.cos(lat * rad), sl = Math.sin(lon * rad), cl = Math.cos(lon * rad); return { n: [-sp * cl, -sp * sl, cp], e: [-sl, cl, 0] }; };
// satellite: cubic Hermite through JON Table 4 positions and velocities (ECEF km, km/s)
const T4 = IN.satellite_table4.rows.map(r => ({ t: secs(r[0]), p: r.slice(1, 4), v: r.slice(4, 7) }));
function sat(t) {
  let i = 0; while (i < T4.length - 2 && T4[i + 1].t <= t) i++;
  const a = T4[i], b = T4[i + 1], h = b.t - a.t, s = (t - a.t) / h;
  const h00 = 2 * s ** 3 - 3 * s ** 2 + 1, h10 = s ** 3 - 2 * s ** 2 + s, h01 = -2 * s ** 3 + 3 * s ** 2, h11 = s ** 3 - s ** 2;
  const d00 = (6 * s ** 2 - 6 * s) / h, d10 = 3 * s ** 2 - 4 * s + 1, d01 = (-6 * s ** 2 + 6 * s) / h, d11 = 3 * s ** 2 - 2 * s;
  return { p: [0, 1, 2].map(k => h00 * a.p[k] + h10 * h * a.v[k] + h01 * b.p[k] + h11 * h * b.v[k]), v: [0, 1, 2].map(k => d00 * a.p[k] + d10 * a.v[k] + d01 * b.p[k] + d11 * b.v[k]) };
}
const SAFC = IN.sat_afc_hz.rows.map(([t, v]) => [secs(t), v]);
const satAfc = t => { for (let i = 0; i < SAFC.length - 1; i++) if (t <= SAFC[i + 1][0]) { const [t0, v0] = SAFC[i], [t1, v1] = SAFC[i + 1]; return v0 + (v1 - v0) * Math.max(0, (t - t0) / (t1 - t0)); } return SAFC.at(-1)[1]; };
const NOMSAT = (() => { const r = A + IN.constants.aes_comp_nominal_satellite.altitude_km, l = IN.constants.aes_comp_nominal_satellite.lon_deg * rad; return [r * Math.cos(l), r * Math.sin(l), 0]; })();
// round-trip geometry in microseconds (GES -> satellite -> aircraft -> satellite -> GES), no bias
const geometry = (t, lat, lon, hKm) => { const S = sat(t).p; return 2 * (norm(sub(S, G)) + norm(sub(S, ecef(lat, lon, hKm)))) / C * 1e6; };
// BFO without the terminal bias (JON Eq. 2): aircraft and satellite Doppler, downlink, terminal compensation, satellite+AFC
function bfoMotion(t, lat, lon, hKm, trackDeg, gsMs, vsMs = 0) {
  const S = sat(t), P = ecef(lat, lon, hKm), { n, e } = enu(lat, lon);
  const up = [Math.cos(lat * rad) * Math.cos(lon * rad), Math.cos(lat * rad) * Math.sin(lon * rad), Math.sin(lat * rad)];
  const vh = [0, 1, 2].map(k => (gsMs * Math.cos(trackDeg * rad) * n[k] + gsMs * Math.sin(trackDeg * rad) * e[k]) / 1000);
  const va = [0, 1, 2].map(k => vh[k] + vsMs / 1000 * up[k]);
  const u = sub(S.p, P), uh = u.map(x => x / norm(u)), g = sub(S.p, G);
  const upAircraft = FUP / C * dot(va, uh), upSat = -FUP / C * dot(S.v, uh), down = -FDN / C * dot(S.v, g) / norm(g);
  const un = sub(NOMSAT, ecef(lat, lon, 0)), comp = -FUP / C * dot(vh, un) / norm(un);
  return upAircraft + upSat + down + comp + satAfc(t);
}
module.exports = { geometry, bfoMotion, sat, secs, IN, G, C };
