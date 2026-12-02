// Phase 5b: log-ons in the full (leaked) log. Needs src/full/full-log.xlsx and data/full-su.json (run src/fullcheck.js first).
// For every log-on in the "AES Process" sheet: the R-channel BFO in the first 25 s against 25-240 s after it, and the
// 12:50 cold start at the gate in detail. Output stays local (data/logons.json is not committed; the full log is not ours).
//   node src/logons.js   -> data/logons.json
'use strict';
const fs = require('fs'), path = require('path');
const R = path.join(__dirname, '..'), XLSX_PATH = path.join(R, 'src', 'full', 'full-log.xlsx'), SU_PATH = path.join(R, 'data', 'full-su.json');
if (!fs.existsSync(XLSX_PATH) || !fs.existsSync(SU_PATH)) { console.log('needs src/full/full-log.xlsx and data/full-su.json: see README, then run src/fullcheck.js'); process.exit(0); }
const X = require('xlsx');
const rows = X.utils.sheet_to_json(X.readFile(XLSX_PATH).Sheets['AES Process'], { header: 1, raw: false }), H = rows[0], c = n => H.indexOf(n);
const iso = s => { const m = /^(\d{1,2})\/(\d{2})\/(\d{4}) (\d{2}:\d{2}:\d{2}\.\d{3})$/.exec(s || ''); return m ? Date.parse(`${m[3]}-${m[2]}-${m[1].padStart(2, '0')}T${m[4]}Z`) : null; };
const SU = JSON.parse(fs.readFileSync(SU_PATH, 'utf8')).filter(r => /^R-Channel/.test(r.type) && r.bfo != null).map(r => ({ ...r, ms: Date.parse(r.t) }));
const mean = a => a.length ? +(a.reduce((x, y) => x + y, 0) / a.length).toFixed(1) : null;
const logons = rows.slice(2).filter(r => iso(r[c('Logon Request Time')])).map(r => ({ t: iso(r[c('Logon Request Time')]), end: iso(r[c('Event Time')]), region: r[c('Region')], type: r[c('Logon Type')], logoff: r[c('Logoff Reason')] }))
  .sort((a, b) => a.t - b.t);
const out = { logons: [] };
for (let i = 0; i < logons.length; i++) {
  const L = logons[i], prev = logons[i - 1], off = prev && prev.end ? Math.round((L.t - prev.end) / 1000) : null;
  const w = (a, b) => SU.filter(r => r.ms >= L.t + a * 1000 && r.ms < L.t + b * 1000);
  const early = w(-1, 25), late = w(25, 240);
  out.logons.push({ t: new Date(L.t).toISOString().slice(0, 19), region: L.region, type: L.type, regions: prev ? prev.region + '>' + L.region : L.region,
    off_before_s: off, ended_with: L.logoff, early_n: early.length, early_bfo: mean(early.map(r => r.bfo)), late_n: late.length, late_bfo: mean(late.map(r => r.bfo)),
    step_hz: early.length && late.length ? +(mean(early.map(r => r.bfo)) - mean(late.map(r => r.bfo))).toFixed(1) : null });
}
// the 12:50:19 cold start at KLIA (previous log-off 09:01:59, about 3 h 48 min earlier)
const t0 = Date.parse('2014-03-07T12:50:19Z');
out.warmup_1250 = SU.filter(r => r.ms >= t0 && r.ms < t0 + 900e3).map(r => ({ s: Math.round((r.ms - t0) / 1000), ch: r.ch.split('-')[1], bfo: r.bfo, bto: r.bto, cno: r.cno }));
// the aircraft parked at KLIA, 12:50-16:27: R-channel BFO per log-on session (between one log-on and the next)
const gateL = logons.filter(l => l.t >= Date.parse('2014-03-07T12:50:00Z') && l.t < Date.parse('2014-03-07T16:30:00Z'));
out.gate_sessions = gateL.map((l, i) => { const end = gateL[i + 1] ? gateL[i + 1].t : Date.parse('2014-03-07T16:27:00Z');
  const b = SU.filter(r => r.ms >= l.t - 2000 && r.ms < end - 2000), set = b.filter(r => r.ms >= l.t + 60e3), bfos = (set.length ? set : b).map(r => r.bfo);
  return { logon: new Date(l.t).toISOString().slice(11, 19), region: l.region, type: l.type, n: b.length, first_bfo: b[0] && b[0].bfo, settled_bfo_median: bfos.sort((x, y) => x - y)[bfos.length >> 1],
    channel_units: [...new Set(b.map(r => r.ch.split('-').pop()))].join(' ') }; });
// log-on acknowledge bursts with a BTO far from the bursts around them (the known log-on offset; DSTG: multiples of ~7,820 us)
out.logon_bto_offsets = [];
for (const r of SU.filter(r => /^0x15/.test(r.su || '') && r.bto != null)) {
  const near = SU.filter(x => x !== r && /R1200/.test(x.ch) && x.ch.slice(0, 3) === r.ch.slice(0, 3) && x.bto != null && Math.abs(x.ms - r.ms) < 600e3 && !/^0x15/.test(x.su || ''));
  if (!near.length) continue; const ref = near.map(x => x.bto).sort((a, b) => a - b)[near.length >> 1], d = r.bto - ref;
  if (Math.abs(d) > 1000) out.logon_bto_offsets.push({ t: r.t.slice(0, 19), bto: r.bto, normal: ref, offset: d, over_7820: +(d / 7820).toFixed(2) });
}
fs.writeFileSync(path.join(R, 'data', 'logons.json'), JSON.stringify(out, null, 1) + '\n');
console.log('log-on               regions   type     off(s)  first 25 s   25-240 s   step');
for (const l of out.logons) console.log(l.t, (l.regions + '').padEnd(9), (l.type + '').padEnd(8), String(l.off_before_s ?? '').padStart(6), String(l.early_bfo ?? '-').padStart(8), '(' + l.early_n + ')', String(l.late_bfo ?? '-').padStart(7), '(' + l.late_n + ')', l.step_hz ?? '');
console.log('\n12:50 warm-up (s: bfo):', out.warmup_1250.map(r => r.s + ':' + r.bfo).join('  '));
console.log('\nparked at KLIA, BFO per log-on session:'); for (const g of out.gate_sessions) console.log(' ', g.logon, g.region, g.type.padEnd(8), 'first', g.first_bfo, 'settled', g.settled_bfo_median, 'n', g.n, 'units', g.channel_units);
console.log('\nlog-on acknowledge BTO offsets:'); for (const o of out.logon_bto_offsets) console.log(' ', o.t, o.bto, 'normal', o.normal, 'offset', o.offset, '=', o.over_7820, 'x 7820');
