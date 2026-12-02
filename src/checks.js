// Phase 3/4: authenticity and consistency checks on Malaysia's readable log (data/log.json) only.
//   node src/checks.js   -> data/checks.json
'use strict';
const fs = require('fs'), path = require('path');
const R = path.join(__dirname, '..'), M = require('./model');
const LOG = JSON.parse(fs.readFileSync(path.join(R, 'data', 'log.json'), 'utf8'));
const ms = r => Date.parse(r.t), sec = r => (ms(r) - Date.UTC(2014, 2, 7)) / 1000, hm = r => r.t.slice(11, 19);
const mean = a => a.reduce((x, y) => x + y, 0) / a.length, sd = a => { const m = mean(a); return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length - 1)); };
const lag1 = a => { const m = mean(a); let n = 0, d = 0; for (let i = 0; i < a.length; i++) { d += (a[i] - m) ** 2; if (i) n += (a[i] - m) * (a[i - 1] - m); } return n / d; };
const slope = (xs, ys) => { const mx = mean(xs), my = mean(ys); let n = 0, d = 0; xs.forEach((x, i) => { n += (x - mx) * (ys[i] - my); d += (x - mx) ** 2; }); return n / d; };
const r1 = v => +v.toFixed(1), r2 = v => +v.toFixed(2);
const out = {};

// 1. BTO resolution and burst timing
const bto = LOG.filter(r => r.bto != null);
out.bto_resolution = { n: bto.length, multiples_of_20us: bto.filter(r => r.bto % 20 === 0).length };
const r1200 = LOG.filter(r => /R1200/.test(r.channel));
const frac = {}; for (const r of r1200) { const f = r.t.slice(20, 23); frac[f] = (frac[f] || 0) + 1; }
out.r1200_millisecond_parts = Object.fromEntries(Object.entries(frac).sort((a, b) => b[1] - a[1]));

// 2. Protocol: every Access Request answered by a T-Channel Assignment; every Log-on Interrogation acknowledged
const P = LOG.filter(r => r.ch === 'P');
out.access_requests = LOG.filter(r => r.ch === 'R' && /^0x22/.test(r.su)).map(r => {
  const a = P.find(p => /^0x51/.test(p.su) && ms(p) >= ms(r) && ms(p) - ms(r) < 10000); return { t: hm(r), assignment_after_s: a ? r2((ms(a) - ms(r)) / 1000) : null }; });
out.logon_interrogations = P.filter(r => /^0x14/.test(r.su)).map(r => {
  const a = LOG.find(x => x.ch === 'R' && /^0x15/.test(x.su) && ms(x) >= ms(r) && ms(x) - ms(r) < 10000); return { t: r.t.slice(0, 19), ack_after_s: a ? r2((ms(a) - ms(r)) / 1000) : null }; });
const quiet = LOG.filter(r => sec(r) > 17 * 3600 + 8 * 60 && sec(r) < 18 * 3600 + 25 * 60);
out.gap_1708_1825 = { messages: quiet.length, from_aircraft: quiet.filter(r => r.dir === 'RX').length, from_ground: quiet.filter(r => r.dir === 'TX').length };

// 3. Noise at the gate (R1200, 16:00:30-16:27, aircraft parked): BFO wanders (oscillator), BTO does not (independent timing)
const gate = r1200.filter(r => r.bto != null && r.bfo != null && sec(r) >= 16 * 3600 + 30 && sec(r) < 16 * 3600 + 27 * 60);
const KLIA = { lat: 2 + 44 / 60 + 33 / 3600, lon: 101 + 42 / 60 + 38 / 3600, h: 0.02 };
const gs = gate.map(sec);
out.gate_noise = { n: gate.length, bfo_lag1_autocorrelation: r2(lag1(gate.map(r => r.bfo))), bto_lag1_autocorrelation: r2(lag1(gate.map(r => r.bto))),
  bto_trend_us_per_min_measured: r2(slope(gs, gate.map(r => r.bto)) * 60),
  bto_trend_us_per_min_satellite_model: r2(slope(gs, gs.map(s => M.geometry(s, KLIA.lat, KLIA.lon, KLIA.h))) * 60),
  fixed_point_bto_range_over_night_us: (() => { const v = []; for (let s = 16 * 3600 + 1800; s <= 24 * 3600 + 19 * 60; s += 300) v.push(M.geometry(s, KLIA.lat, KLIA.lon, KLIA.h)); return Math.round(Math.max(...v) - Math.min(...v)); })() };

// 4. T-channel: offset to the R-channel scale from minutes with both (before the 17:08 silence), then the 18:28 T-channel bursts
const min = r => r.t.slice(0, 16), byMin = (rows) => rows.reduce((a, r) => ((a[min(r)] = a[min(r)] || []).push(r), a), {});
const Rm = byMin(r1200.filter(r => r.bto != null && sec(r) < 17 * 3600 + 8 * 60)), Tm = byMin(LOG.filter(r => r.ch === 'T' && r.bto != null && sec(r) < 17 * 3600 + 8 * 60));
const pairs = Object.keys(Rm).filter(k => Tm[k]).map(k => ({ minute: k.slice(11), r_minus_t_bto: mean(Rm[k].map(r => r.bto)) - mean(Tm[k].map(r => r.bto)),
  r_minus_t_bfo: mean(Rm[k].filter(r => r.bfo != null).map(r => r.bfo)) - mean(Tm[k].filter(r => r.bfo != null).map(r => r.bfo)) }));
const off = mean(pairs.map(p => p.r_minus_t_bto));
const t1828 = LOG.filter(r => r.ch === 'T' && r.bto != null && sec(r) >= 18 * 3600 + 28 * 60 && sec(r) < 18 * 3600 + 29 * 60);
out.t_channel = { minutes: pairs.length, r_minus_t_bto_us: r1(off), sd_us: r1(sd(pairs.map(p => p.r_minus_t_bto))), r_minus_t_bfo_hz_median: r1(pairs.map(p => p.r_minus_t_bfo).filter(Number.isFinite).sort((a, b) => a - b)[Math.floor(pairs.length / 2)]),
  pairs: pairs.map(p => ({ minute: p.minute, r_minus_t_bto: r1(p.r_minus_t_bto), r_minus_t_bfo: r1(p.r_minus_t_bfo) })),
  t_1828: { n: t1828.length, bto: [...new Set(t1828.map(r => r.bto))], bfo: [...new Set(t1828.map(r => r.bfo))], on_r_scale_us: Math.round(mean(t1828.map(r => r.bto)) + off) },
  r_1828: r1200.filter(r => r.bto != null && sec(r) >= 18 * 3600 + 28 * 60 && sec(r) < 18 * 3600 + 29 * 60).map(r => ({ t: hm(r), bto: r.bto, bfo: r.bfo })) };

// 5. The bursts after each log-on in this log (16:00 at the gate, 18:25, 00:19)
const win = (a, b) => LOG.filter(r => r.ch === 'R' && r.bfo != null && ms(r) >= Date.parse(a) && ms(r) <= Date.parse(b)).map(r => ({ t: hm(r), channel: r.channel.split('-')[1], su: r.su.slice(0, 40), bfo: r.bfo, bto: r.bto }));
out.after_logon = { '16:00 (gate, parked)': win('2014-03-07T16:00:00Z', '2014-03-07T16:01:30Z'), '18:25': win('2014-03-07T18:25:00Z', '2014-03-07T18:28:20Z'), '00:19': win('2014-03-08T00:19:00Z', '2014-03-08T00:20:00Z') };
const b = (a, c) => out.after_logon['16:00 (gate, parked)'].filter(r => r.t >= a && r.t <= c).map(r => r.bfo);
out.gate_step_hz = { first_10s: r1(mean(b('16:00:13', '16:00:23'))), after: r1(mean(b('16:00:27', '16:01:30'))), // satellite change over the same 77 s, measured inside the ephemeris table (16:30) because before 16:30 it is extrapolated
  satellite_change_in_77s_hz: r2(M.bfoMotion(16.5 * 3600 + 77, KLIA.lat, KLIA.lon, KLIA.h, 0, 0, 0) - M.bfoMotion(16.5 * 3600, KLIA.lat, KLIA.lon, KLIA.h, 0, 0, 0)) };

fs.writeFileSync(path.join(R, 'data', 'checks.json'), JSON.stringify(out, null, 1) + '\n');
console.log('BTO multiples of 20 us:', out.bto_resolution.multiples_of_20us + '/' + out.bto_resolution.n, '| R1200 ms parts:', JSON.stringify(out.r1200_millisecond_parts));
console.log('access requests answered:', out.access_requests.filter(a => a.assignment_after_s != null).length + '/' + out.access_requests.length, 'delays', out.access_requests.map(a => a.assignment_after_s).join(' '));
console.log('log-on interrogations:', out.logon_interrogations.map(i => i.t.slice(11) + ' ' + (i.ack_after_s ?? 'no answer')).join(' | '));
console.log('17:08-18:25:', JSON.stringify(out.gap_1708_1825));
console.log('gate noise:', JSON.stringify(out.gate_noise));
console.log('T-channel: R-T', out.t_channel.r_minus_t_bto_us, '+/-', out.t_channel.sd_us, 'us over', out.t_channel.minutes, 'minutes; BFO R-T median', out.t_channel.r_minus_t_bfo_hz_median, 'Hz');
console.log('  18:28 T:', JSON.stringify(out.t_channel.t_1828), '| R:', JSON.stringify(out.t_channel.r_1828));
console.log('gate step:', JSON.stringify(out.gate_step_hz));
for (const [k, v] of Object.entries(out.after_logon)) console.log(k, v.map(r => r.t + ' ' + r.channel + ' ' + r.bfo + '/' + r.bto).join(' | '));
