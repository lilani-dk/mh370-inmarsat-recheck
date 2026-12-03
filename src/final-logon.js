// Idea 1 (2026-12-03): the two bursts of the 00:19 log-on, measured against every other log-on of 9M-MRO in the full log.
// Needs data/full-su.json (src/fullcheck.js, from the leaked log; local only). Output data/final-logon.json stays local
// (rows derived from the leaked log); the summary goes into README.
//  A. The R600 log-on request BTO offset (DSTG: about +4,600 us): its size and scatter over every log-on with normal
//     R1200 bursts close in time (the reference is interpolated between the nearest normal bursts before and after).
//  B. The R1200 log-on acknowledge offset: N x 7,820 us. How exact is the multiple (the residual after N x 7,820)?
//  C. Applied to 00:19:29 (R600, 23,000 us) and 00:19:37 (acknowledge, 49,660 us): which N is physically possible, the two
//     corrected ranges, their difference and what it can and cannot say about the motion in those 8 seconds.
//  D. The BFO of log-on bursts against the settled BFO after them, sorted by how long the terminal had been off.
//   node src/final-logon.js
'use strict';
const fs = require('fs'), path = require('path');
const R = path.join(__dirname, '..'), SU_PATH = path.join(R, 'data', 'full-su.json');
if (!fs.existsSync(SU_PATH)) { console.log('needs data/full-su.json: run src/fullcheck.js first (see README)'); process.exit(0); }
const SU = JSON.parse(fs.readFileSync(SU_PATH, 'utf8')).map(r => ({ ...r, ms: Date.parse(r.t) }));
const RX = SU.filter(r => /^R-Channel/.test(r.type) && r.bto != null);
const STEP = 7820;
const stats = a => { const n = a.length, m = a.reduce((x, y) => x + y, 0) / n, sd = Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / (n - 1));
  const s = [...a].sort((x, y) => x - y); return { n, mean: +m.toFixed(1), sd: +sd.toFixed(1), median: s[n >> 1], min: s[0], max: s[n - 1] }; };
const isAck = r => /^0x15/.test(r.su || ''), isReq = r => /^0x10/.test(r.su || '');
// normal R1200 bursts of the same ocean region (no log-on bursts), for a reference BTO and BFO
const normal = RX.filter(r => /R1200/.test(r.ch) && !isAck(r) && !isReq(r));
function refBto(r, maxS = 300) {
  const reg = r.ch.slice(0, 3), nb = normal.filter(x => x.ch.slice(0, 3) === reg && Math.abs(x.ms - r.ms) < maxS * 1000);
  const bef = nb.filter(x => x.ms < r.ms).at(-1), aft = nb.find(x => x.ms > r.ms);
  if (bef && aft) return { bto: bef.bto + (aft.bto - bef.bto) * (r.ms - bef.ms) / (aft.ms - bef.ms), gap: Math.max(r.ms - bef.ms, aft.ms - r.ms) / 1000, both: true };
  const x = bef || aft; return x ? { bto: x.bto, gap: Math.abs(x.ms - r.ms) / 1000, both: false } : null;
}
const out = { r600: [], ack: [], bfo: [] };

// A + B: the offsets, with the reference no more than 30 s away (the aircraft moves < 0.2 us/s on the ground or in cruise)
for (const r of RX) {
  if (!isReq(r) && !isAck(r)) continue;
  if (!/R600/.test(r.ch) && isReq(r)) continue;
  const ref = refBto(r, 30); if (!ref) continue;
  const d = r.bto - ref.bto;
  if (isReq(r)) out.r600.push({ t: r.t.slice(0, 19), bto: r.bto, ref: Math.round(ref.bto), offset: Math.round(d), gap_s: Math.round(ref.gap) });
  else if (/R1200/.test(r.ch)) { const N = Math.round(d / STEP); out.ack.push({ t: r.t.slice(0, 19), bto: r.bto, ref: Math.round(ref.bto), offset: Math.round(d), N, residual: Math.round(d - N * STEP), gap_s: Math.round(ref.gap) }); }
}
const r600 = stats(out.r600.map(x => x.offset));
const ackOff = out.ack.filter(x => x.N > 0), ackRes = stats(ackOff.map(x => x.residual)), ackZero = out.ack.filter(x => x.N === 0);
// is the step 7,820 exactly? fit step = sum(N d) / sum(N^2) over the offset acknowledges
const fitStep = ackOff.reduce((s, x) => s + x.N * x.offset, 0) / ackOff.reduce((s, x) => s + x.N * x.N, 0);
out.summary = { r600_offset: r600, ack_offset_residual: ackRes, ack_N_counts: Object.fromEntries([0, 1, 2, 3, 4, 5].map(n => [n, out.ack.filter(x => x.N === n).length])),
  ack_step_fit_us: +fitStep.toFixed(1), ack_unshifted_residual: ackZero.length > 1 ? stats(ackZero.map(x => x.residual)) : null };

// C: the final log-on
const req = RX.find(r => r.t.startsWith('2014-03-08T00:19:29')), ack = RX.find(r => r.t.startsWith('2014-03-08T00:19:37'));
const cands = [2, 3, 4, 5, 6].map(N => ({ N, bto: ack.bto - N * STEP, change_us: ack.bto - N * STEP - (req.bto - r600.mean) }));
const kmPerUs = 0.299792458 / 2;   // a change of 1 us in the round trip = 150 m in the one-way slant range
out.final = {
  request: { bto: req.bto, corrected: Math.round(req.bto - r600.mean), sd_us: r600.sd },
  acknowledge: { bto: ack.bto, candidates: cands.map(c => ({ ...c, slant_change_km_in_8s: +(c.change_us * kmPerUs).toFixed(1) })) },
};
const N4 = cands.find(c => c.N === 4);
const sdDiff = Math.sqrt(r600.sd ** 2 + ackRes.sd ** 2);
out.final.range_rate = { change_us: Math.round(N4.change_us), sd_us: +sdDiff.toFixed(1), slant_rate_m_s: Math.round(N4.change_us * kmPerUs * 1000 / 8), sd_m_s: Math.round(sdDiff * kmPerUs * 1000 / 8) };
// the best 7th-arc value: both bursts, weighted by their scatter
const w1 = 1 / r600.sd ** 2, w2 = 1 / ackRes.sd ** 2;
out.final.arc7 = { combined_bto: Math.round((w1 * (req.bto - r600.mean) + w2 * N4.bto) / (w1 + w2)), sd_us: +(1 / Math.sqrt(w1 + w2)).toFixed(1), r600_only_sd_us: r600.sd };

// D: BFO of log-on bursts against the settled BFO (median of normal R1200 bursts 60-600 s after), by the time off before
for (const r of RX.filter(r => isReq(r) || isAck(r))) {
  if (r.bfo == null) continue;
  const reg = r.ch.slice(0, 3), later = normal.filter(x => x.ch.slice(0, 3) === reg && x.bfo != null && x.ms > r.ms + 60e3 && x.ms < r.ms + 600e3).map(x => x.bfo).sort((a, b) => a - b);
  out.bfo.push({ t: r.t.slice(0, 19), kind: isReq(r) ? 'request' : 'ack', ch: r.ch.split('-')[1], bfo: r.bfo, settled: later.length ? later[later.length >> 1] : null, n_later: later.length,
    diff: later.length ? r.bfo - later[later.length >> 1] : null });
}
fs.writeFileSync(path.join(R, 'data', 'final-logon.json'), JSON.stringify(out, null, 1) + '\n');
console.log('A. R600 request offset:', JSON.stringify(r600));
console.log('B. acknowledge N counts', JSON.stringify(out.summary.ack_N_counts), 'step fit', out.summary.ack_step_fit_us, 'residual after N x 7820:', JSON.stringify(ackRes));
console.log('   unshifted acknowledges (N = 0) residual:', JSON.stringify(out.summary.ack_unshifted_residual));
console.log('C. 00:19:29 corrected', out.final.request.corrected, '| 00:19:37 candidates:', cands.map(c => `N${c.N}: ${c.bto} (${Math.round(c.change_us)} us)`).join(', '));
console.log('   with N = 4:', JSON.stringify(out.final.range_rate), ' 7th arc:', JSON.stringify(out.final.arc7));
console.log('D. log-on BFO minus settled BFO:');
for (const b of out.bfo) console.log('  ', b.t, b.kind.padEnd(7), b.ch.padEnd(5), String(b.bfo).padStart(5), 'settled', String(b.settled).padStart(5), 'diff', b.diff);
