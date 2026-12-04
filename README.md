# MH370 Inmarsat log: an independent re-check

I started from the raw satellite log that Malaysia published in May 2014, not from anyone's derived numbers. I wanted to see
whether I reach the same arcs, what else the log shows, and whether there are signs that it was altered or made up.

I re-derived the calibration from the aircraft's own bursts at the gate, using only the published satellite ephemeris and
ground-station position. I checked that ephemeris against US Space Force orbit records. I compared Malaysia's readable log
line by line with the full log that leaked in 2017.

Part of the [MH370 Open Search Map](https://lilani-dk.github.io/mh370-open-search-map/) project. Earlier side study:
[WSPR blind test](https://github.com/lilani-dk/mh370-wspr-test).

## Results in short

**The arcs: same result.**
- My BTO bias from 54 bursts at the gate is **−495,675 ± 30 µs**. The published value (Ashton et al. 2015) is −495,679 µs.
- The 4 µs difference moves every arc by about 0.6 km.
- With my bias, the 23 bursts during the climb-out match the ACARS positions to **−14 ± 22 µs** (about ±3 km), after
  correcting three misprinted ACARS positions (item 7); with the printed positions it was +2 ± 38 µs.
- My BFO bias in cruise is **151 Hz**; the published value is 150 Hz.

**No sign of falsification.** Every test I could build passes:
- The **two copies agree exactly.** Malaysia's readable log (1,115 messages) and the full log (7,196 bursts) were obtained by
  different routes. 1,111 messages appear in both at the same millisecond on the same channel.
  - All **597 BFO** and **517 BTO** values are identical.
  - The 4 that don't match are 8 March ground-station messages that the readable version rounded to whole seconds
    (00:10:57.907 → "00:10:58.000").
- **An independent orbit record confirms the satellite's position.** US Space Force orbit data (TLEs) for Inmarsat-3F1,
  propagated with SGP4, matches the published ephemeris that every analysis depends on:
  - **2.0–3.8 km** in position and **0.09–0.22 m/s** in velocity at all 11 published times;
  - the latitude swing to 0.003°.
- **The physics is right in places a forger would have to think of:**
  - The parked aircraft's BTO rises **3.91 µs/min**; the satellite's motion predicts **3.92 µs/min**.
  - The BFO noise drifts from burst to burst like an oscillator (lag-1 autocorrelation 0.72). The BTO noise doesn't (−0.40).
  - All 517 BTOs are whole multiples of 20 µs.
  - Burst times sit in half-second slots.
- **The protocol logic holds:**
  - All 20 access requests got a channel assignment, 19 of them after 0.5 s.
  - The five answered hourly log-on interrogations were acknowledged after 1.9–2.0 s.
  - From 17:08 to 18:25 only the ground station transmits (72 messages, none from the aircraft).

**What the log shows beyond the arcs:**
1. **A second channel confirms 18:28.** The T-channel bursts carry their own BTO on an offset scale. The offset is
   **4,985 ± 28 µs**, measured over 12 minutes on the ground and in the climb. On that scale, the six T-channel bursts at
   18:28 give **12,525 µs**, between the R-channel's 12,500 and 12,480 µs. The 18:28 range is measured twice, on separate
   channels.
2. **The terminal's cold start, measured.** At 12:50:19 the terminal powered up at the gate after almost 4 hours off.
   - The BFO started at **473 Hz** and fell 468 → 457 → 436 → 427 Hz over 30 s.
   - It settled at **346 Hz** within about 3 minutes: about +125 Hz of start-up excess.
   - This is the same terminal and the same kind of event as the power-ups at 18:25 and 00:19.
3. **What that suggests for the final two bursts (00:19).** The 00:19 log-on came after a short power-off, so 18:25 is the
   closer analogue: there the first burst (the log-on request) looked normal and the second (log-on acknowledge) was about
   +130 Hz off. By that pattern:
   - the 00:19:29 value is the better founded (182 Hz: about −70 Hz from level flight, roughly −3,500 ft/min on the rule
     of thumb in the Malaysian Safety Investigation Report);
   - the 00:19:37 value (−2 Hz) comes from the type of burst that was wrong at 18:25.
   This is consistent with the oscillator warm-up caveat in that report and in DSTG's book. It doesn't overturn the
   end-of-flight analysis, but it says which of the two numbers stands on firmer ground.
4. **The BFO changed level at log-ons while the aircraft stood still.** Parked at the gate on the Pacific region satellite,
   the BFO held one flat level per log-on session:
   - **346 Hz** from 12:53 to 15:55;
   - **333 Hz** after the 15:55:58 renewal;
   - **177 Hz** after the 15:57:50 log-on.
   The 156 Hz step happened across a log-off/log-on, on the same ground channel unit, with no movement. After the switch
   to the Indian Ocean satellite at 15:59:56, the BFO read 103 Hz for 10 s and then 86 Hz: a 17 Hz step, also parked.
   I did not find these gate levels discussed in the sources I searched. They don't contradict the published flight
   analysis: on IOR from 16:00 the level was steady, and the published fits after 18:25 indicate that the bias held across
   that log-on. They are a reason to treat any BFO right around a log-on with care.
5. **Log-on BTO offsets in the full log.** 22 of 25 log-on acknowledge bursts with an odd BTO are off by a whole multiple of
   **7,820 µs** (mostly 3× and 5×), including 15:57:56 (5×) and 18:25:34 (5×). This is the pattern DSTG described from
   earlier flights of this aircraft, now counted across the full log.
6. **The BFO jumps at log-ons happened on the ground; the 18:25 log-on in flight did not shift the bias.**
   - The burst-level log starts on 7 March, so only log-ons from that day can be measured. Five of them stayed on the same
     satellite and have bursts on both sides. In all five the aircraft was on the ground (flat BTO), and the BFO level
     changed by **0, +12, +47, −10 and −156 Hz** (`src/logon-steps.js`). The mechanism is unknown.
   - There is no measurable in-flight log-on in the public log, so I tested MH370's own 18:25 log-on with the route fit of
     the [open search map](https://github.com/lilani-dk/mh370-open-search-map) (`src/flight-paths.js --recheck`). With the
     BFO bias left free for everything after 18:25, the flight data prefer **148.9–150.1 Hz** in all five autopilot modes.
     Holding it 10 Hz away makes the fit clearly worse (χ² up by about 13), so the data pin it to about **±3 Hz**. Before
     take-off it was 151 Hz. So across the 18:25 power-up in flight, the bias did not move by more than about 5 Hz.
   - For the final log-on at 00:19 (also in flight, after a power cut), 18:25 is the closest example, and it argues
     against a large jump. This assumes the aircraft flew one of the standard autopilot modes after the turn.
   - Using my own BTO calibration instead of the published one moves the fitted end points by at most 4 km.
7. **Misprints in the official ACARS table.** The Malaysian report's Table 1.9A prints the 16:51:43 longitude as "01.988"
   (meaning 101.988), and three more values are off by one digit:
   - 16:41:43 latitude **2.667** should be **2.767**: 2.667 is 9 km south of runway 32R, which the aircraft had just left
     (103 ft); 2.767 is the runway's north end.
   - 17:01:43 longitude **102.434** should be **102.534**, and 17:06:43 **102.713** should be **102.813**. The aircraft flew
     a steady 026-028° heading from 16:46 on. The printed points lie 10.2 and 10.4 km off the straight track through
     16:46:43 and 16:56:43; the corrected ones lie 0.2 and 0.4 km off. The raw ACARS downlinks in the full log read the
     corrected values.
   With the corrected positions the BTO residuals at 17:06-17:07 drop from +30 to +90 µs to −21 to +38 µs. The readable
   log also rounds the 8 March ground-station times.

**Added 3 December 2026: three more tests** (scripts `src/final-logon.js`, `src/acars.js`, `src/signal.js`,
`src/bfo-terminal.js`; they need the full log, and their outputs stay local):
8. **The second burst of the final log-on (00:19:37) as a second distance.** Its BTO is off by a whole multiple of
   7,820 µs like 21 other log-on acknowledges (residual after the multiple −8 ± 39 µs); only one multiple is physically
   possible. The log-on request offset is +4,578 ± 96 µs over 54 requests.
   - Both bursts together put the 7th arc at **18,386 ± 36 µs** (about ±7 km instead of ±18 km from the request alone),
     2.7 km nearer the satellite than the 18,400 µs commonly used.
   - The two distances 8 s apart can't measure the descent: their difference (−42 ± 103 µs) is far larger than any dive
     could make it (~3 µs).
   - In 32 other log-ons the two bursts' BFOs agree within 6 Hz. Only the two in-flight power-ups break that: 18:25
     (+131 Hz) and 00:19 (−184 Hz). Every other log-on artefact in the log is positive; 00:19:37 is negative.
9. **The previous flight as a calibration set.** The full log contains the aircraft's ACARS position reports every
   5 minutes, with altitude, speed, wind and true heading: the whole previous flight (MH371 Beijing to Kuala Lumpur,
   7 March 01:34-07:24) and MH370's first 25 minutes. That gives thousands of bursts with a known position and heading.
10. **Signal strength can't tell north from south.** On a given arc the satellite stands at the same elevation for a
    northern and a southern route, so only the aircraft antenna's left/right pattern could separate them. No flight in
    the log covers the needed directions in cruise, and the flight phase alone moves the signal by ~2 dB. MH370's hourly
    handshakes (C/No 40.9-44.6 dB-Hz) fit every calibrated geometry. The weak 18:25 log-on request (30.3 dB-Hz) is not
    special: MH371 had one too (31.2 dB-Hz at 04:03:36), with normal received power.
11. **Which antenna the terminal used.** The full log records the antenna of every log-on session (5-8 March, 95 sessions).
    - Every restart on the ground after a long gap began on the **low-gain** antenna (data-only class). The high-gain
      antenna came later, e.g. at 15:57:50 on 7 March, about when the crew would have aligned the navigation system.
    - Both of MH370's restarts in flight, **18:25:27 and 00:19:29, came up on the high-gain antenna** (data + voice class)
      at the first burst. The high-gain antenna is steered with the aircraft's navigation data, so the terminal very
      likely had valid navigation data at both restarts. The same data drive its frequency correction, which supports
      reading the 00:19 BFOs as real aircraft motion rather than a correction fault.
    - Caveat: the low-gain-at-ground-start rule is inferred from 4 cases.
12. **This terminal's BFO error, measured on MH371.** Over 670 bursts in level cruise the burst-to-burst BFO error is
    **2.4 Hz** (never above 7.6 Hz); bursts more than 10 s apart are nearly independent. DSTG used 7 Hz (4.3 Hz measured
    on earlier flights). The satellite term for the morning is not published, so slow drift (bias + satellite) can't be
    measured this way.
    - **Vertical speed is not compensated** by the terminal: during MH370's climb (1,549 ft/min, straight) the published
      model gives a bias of 155.0 Hz against 154.6 Hz level and 156 Hz on the ground; if the terminal had removed the
      vertical Doppler it would read 186 Hz. The steep-descent reading of 00:19 relies on this.
    - Refitting the route modes of the [open search map](https://github.com/lilani-dk/mh370-open-search-map) with 2.5 Hz
      instead of 7 Hz keeps the same best modes and moves the 7th-arc crossing about 0.5° north (37.2-37.6°S). But every
      best path then misses two values by about 7 Hz (3 sigma): the 19:41 handshake and the 23:14 call. Either the
      satellite correction carries errors of that size at those times, the call channel has its own offset, or the
      route before 19:41 was more complex than one turn and a steady course.

**Limits:**
- I re-checked the published inputs; I can't check Inmarsat's internal processing at the ground station.
- The full log is the copy that leaked. That it matches the official copy line for line is the strongest evidence for both.
- My position model during the climb is a straight line between ACARS reports 5 minutes apart. That is why the first
  BFOs after take-off fit less well (the aircraft was turning).
- Before 16:30 the published ephemeris has to be extrapolated. With a cubic extrapolation, the ground BFO bias comes out
  167 Hz; holding the satellite term linear gives 156 Hz, close to the cruise value. The gap comes from the extrapolation,
  not the log.

## Scripts

`npm install`, then:

| Script | What it does | Output |
|---|---|---|
| `src/parse.js` | Parses the official log (from `src/log.txt`) into 1,115 rows | `data/log.json`, `data/log.csv` |
| `src/calib.js` | BTO and BFO bias from the gate; residuals during the climb-out | `data/calib.json` |
| `src/checks.js` | Resolution, slots, protocol, noise, gate BTO trend, T-channel, bursts after each log-on | `data/checks.json` |
| `src/orbit.js` | Published ephemeris against Space-Track TLEs (needs `src/3le.txt`) | `data/orbit-check.json` |
| `src/fullcheck.js` | Official log against the full log (needs `src/full/full-log.xlsx`) | `data/fullcheck.json` |
| `src/logons.js` | Every log-on in the full log, the 12:50 cold start, gate levels, log-on BTO offsets | local only |
| `src/logon-steps.js` | BFO level before and after every same-satellite log-on, and whether the aircraft was moving | local only |
| `src/final-logon.js` | The two bursts of the 00:19 log-on against every other log-on: offsets, 7th arc, BFO | local only |
| `src/acars.js` | ACARS downlinks of the full log: position reports with heading and wind (MH371, MH370) | local only |
| `src/signal.js` | Signal strength against satellite geometry; antenna per log-on session | local only |
| `src/bfo-terminal.js` | This terminal's BFO error on MH371; vertical-speed test on MH370's climb | local only |
| `src/model.js` | The BTO/BFO model (Ashton et al. 2015) from `inputs/jon-inputs.json` | |

## Files you fetch yourself

- **The official log:** Ministry of Transport Malaysia, "MH370 Data Communication Logs" (47 pages, 23 May 2014),
  https://www.mot.gov.my/en/Laporan%20MH%20370/MH370%20Data%20Communication%20Logs.pdf, SHA-256
  `f6450fa13ae0da776f5fa7ba225acd7daf6f311f136f0f7207c3d4efe4fb8f9b`. Its extracted text (pdftotext) is in `src/log.txt`.
- **The full log:** sent by Malaysia Airlines to a passenger's relative, published by Victor Iannello on 12 June 2017:
  https://mh370.radiantphysics.com/2017/06/12/the-unredacted-inmarsat-satellite-data-for-mh370/. The file is
  "35200217 Logs for SITA 08Mar2014(p).xlsx", SHA-256 `61e662fe79687748222473ea3e9ba2ebb4691ea225e9285614c1e47632dce38b`;
  save it as `src/full/full-log.xlsx`. It is linked, not hosted here.
- **Orbit data:** Space-Track.org (free account), GP history for NORAD 23839, 1–15 March 2014, 3LE format, saved as
  `src/3le.txt`. Not redistributed here (user agreement).

## Sources

- Ashton, Shuster Bruce, Colledge, Dickinson (2015), "The Search for MH370", *Journal of Navigation* 68(1): model, ephemeris
  (Table 4), satellite/AFC term (Table 9), published biases.
- Davey, Gordon, Holland, Rutten, Williams (2016), *Bayesian Methods in the Search for MH370*, DSTG: noise, log-on offsets.
- Holland (2017), "MH370 Burst Frequency Offset Analysis and Implications on Descent Rate at End-of-Flight",
  [arXiv:1702.02432](https://arxiv.org/abs/1702.02432).
- Malaysian ICAO Annex 13 Safety Investigation Team (2018), Safety Investigation Report MH370: ACARS positions (Table 1.9A),
  BFO notes.
- AIP Malaysia: KLIA aerodrome reference point.

Code MIT, results CC BY 4.0: see [LICENSE](LICENSE) and [LICENSE-DATA.md](LICENSE-DATA.md). Contact: the [MH370 Open Search Map Discord server](https://discord.gg/q5pMdAAwxy).
