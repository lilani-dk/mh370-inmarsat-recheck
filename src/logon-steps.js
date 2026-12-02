// Phase 6: how far can the BFO level move at a log-on? For every log-on in the full log where the satellite stays the same
// (IOR>IOR or POR>POR), compare the R-channel BFO level just before with the level just after, and say whether the aircraft
// was moving (from the spread of BTO and BFO in the bursts around it). Needs data/full-su.json and data/logons.json
// (run src/fullcheck.js and src/logons.js first). Output stays local (derived from the full log).
//   node src/logon-steps.js   -> data/logon-steps.json
'use strict';
const fs = require('fs'), path = require('path');
const R = path.join(__dirname, '..'), SU_PATH = path.join(R, 'data', 'full-su.json'), LO_PATH = path.join(R, 'data', 'logons.json');
if (!fs.existsSync(SU_PATH) || !fs.existsSync(LO_PATH)) { console.log('run src/fullcheck.js and src/logons.js first'); process.exit(0); }
const isLogonBurst = r => /^0x1[0245]/.test(r.su || '') || r.su === '' || r.su == null;
const SU = JSON.parse(fs.readFileSync(SU_PATH, 'utf8')).filter(r => /^R-Channel/.test(r.type) && r.bfo != null).map(r => ({ ...r, ms: Date.parse(r.t) }));
const LO = JSON.parse(fs.readFileSync(LO_PATH, 'utf8')).logons;
const med = a => { const s = [...a].sort((x, y) => x - y); return s.length ? (s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null; };
const out = [];
for (const [i, l] of LO.entries()) {
  const [from, to] = (l.regions || '').split('>'); if (!to || from !== to) continue;
  const t = Date.parse(l.t + 'Z'), region = to, prevT = i ? Date.parse(LO[i - 1].t + 'Z') : 0;   // 'before' stays inside the previous session
  const mine = r => r.ch.startsWith(region) && !isLogonBurst(r) && r.bto != null && Math.abs(r.bto) < 100000;
  const before = SU.filter(r => mine(r) && r.ms < t - 2000 && r.ms >= t - 300e3 && r.ms > prevT + 8000), after = SU.filter(r => mine(r) && r.ms > t + 8000 && r.ms <= t + 120e3);
  if (!before.length || !after.length) { out.push({ t: l.t, region, type: l.type, off_before_s: l.off_before_s, measurable: false }); continue; }
  const lastGap = Math.round((t - before.at(-1).ms) / 1000);
  const b = before.filter(r => r.ms >= before.at(-1).ms - 120e3);   // the last 2 minutes with bursts
  const all = [...b, ...after], btos = all.map(r => r.bto), bfoB = b.map(r => r.bfo), bfoA = after.map(r => r.bfo);
  const btoSpread = Math.max(...btos) - Math.min(...btos), sdB = Math.max(...bfoB) - Math.min(...bfoB), sdA = Math.max(...bfoA) - Math.min(...bfoA);
  // stationary: the round trip changes by less than the GES noise (+/-60 us) and each side's BFO is flat to a few Hz
  const stationary = btoSpread <= 120 && sdB <= 4 && sdA <= 4;
  out.push({ t: l.t, region, type: l.type, off_before_s: l.off_before_s, measurable: true, before_n: b.length, after_n: after.length, last_burst_before_s: lastGap,
    level_before_hz: med(bfoB), level_after_hz: med(bfoA), step_hz: med(bfoA) - med(bfoB), bto_spread_us: btoSpread, bfo_range_before_hz: sdB, bfo_range_after_hz: sdA,
    aircraft: stationary ? 'stationary' : 'moving or unclear' });
}
fs.writeFileSync(path.join(R, 'data', 'logon-steps.json'), JSON.stringify(out, null, 1) + '\n');
console.log('log-on (same satellite)  type     off(s)  last burst  before -> after    step   BTO spread  aircraft');
for (const o of out) console.log(o.t, o.region, (o.type + '').padEnd(8), String(o.off_before_s ?? '').padStart(5), o.measurable ? `${String(o.last_burst_before_s).padStart(7)} s  ${String(o.level_before_hz).padStart(5)} -> ${String(o.level_after_hz).padEnd(5)}  ${String(o.step_hz).padStart(5)}  ${String(o.bto_spread_us).padStart(6)} us  ${o.aircraft}` : '   no bursts on both sides');
