# TrailArc Weekly Data Sync Report

> Generated automatically on `2026-12-25` via `npm run sync:weekly`.
> Policy: Non-destructive deterministic sync from public APIs & official sites only. Newly discovered upcoming Indonesian events are auto-added to `races.json` as `partial` (UTMB) or `unverified` (StrideIn/Ayolari) for review. Instagram and ITRA (JS-challenged) are listed below for quick manual review.

## 1. Source Health

| Source | Status | Details |
| :--- | :--- | :--- |
| Ayolari Trail Calendar (`ayolari.id`) | ✅ OK | 50 trail listings parsed (28 detail pages checked, 18 auto-added). |
| StrideIn API (`stridein.id`) | ✅ OK | 3 trail events checked (1 auto-added). |
| UTMB Search API (`api.utmb.world`) | ✅ OK | 40 Indonesia + 200 Asia upcoming races polled (0 fields enriched, 4 auto-added). |
| ITRA (`itra.run`) | ⚠️ Notice | Protected by JS challenge (HTTP 202) — check ITRA links manually in Section 5. |
| Instagram | ⚠️ Notice | Requires authenticated browser — check official IG links in Section 5 for latest posters/dates. |
| Official Organizer GPX Watch | ✅ OK | 0 auto-downloaded, 2 multi-link detections, 0 unreachable URL(s). |

## 2. Automated Catalog Changes

- **Past races transitioned to `done`:** 0
- **New upcoming events auto-added to `races.json`:** 23
  - `posrunners-cisadon-100-2026` — **Posrunners Cisadon 100 2026** (2026-12-26, BOGOR, 1 cat, `partial`, via UTMB API)
  - `kerinci100-2027` — **Kerinci100 2027** (2027-04-03, Kerinci, 4 cat, `partial`, via UTMB API)
  - `tabanga-trailrun-2027` — **Tabanga Trailrun 2027** (2027-04-04, Gowa, 2 cat, `partial`, via UTMB API)
  - `merapi-merbabu-de-trail-2027` — **Merapi Merbabu de Trail 2027** (2027-08-07, Selo - Boyolali, 3 cat, `partial`, via UTMB API)
  - `road-to-fat-x-tahura-mangkunagoro-2026` — **Road To Fat X Tahura Mangkunagoro 2026** (2026-12-27, Tahura Mangkunagoro I, Karanganyar, 1 cat, `unverified`, via StrideIn API)
  - `wirokerten-trace-fun-trail-run-2026` — **Wirokerten Trace Fun Trail Run 2026** (2026-12-26, Kawasan Timur Kampung Glondong, Bantul, 1 cat, `unverified`, via Ayolari.id)
  - `no-mercy-latber-dtr-x-slove-vol-2-2027` — **No Mercy: Latber DTR x Slove Vol. 2 2027** (2027-01-03, D'alas Coffee Sumber Awan, Malang, 1 cat, `unverified`, via Ayolari.id)
  - `society-trail-run-2027` — **Society Trail Run 2027** (2027-01-10, Gunung Sanggabuana, Karawang, 1 cat, `unverified`, via Ayolari.id)
  - `hpl-infinity-trail-run-2027` — **HPL Infinity Trail Run 2027** (2027-01-17, Hutan Pinus Limpakuwus, Baturraden, Banyumas, 2 cat, `unverified`, via Ayolari.id)
  - `saujana-nagari-trail-run-2027` — **Saujana Nagari Trail Run 2027** (2027-01-24, Simarasok, Agam, 2 cat, `unverified`, via Ayolari.id)
  - `raw-and-run-cirebon-fun-trail-run-2027` — **RAW AND RUN Cirebon Fun Trail Run 2027** (2027-01-30, Keandra Sky View, Cirebon, 1 cat, `unverified`, via Ayolari.id)
  - `fitbar-ambalat-trail-run-vol-2-2027` — **Fitbar Ambalat Trail Run Vol. 2 2027** (2027-02-07, Vila Ambalat 119, Balikpapan, 1 cat, `unverified`, via Ayolari.id)
  - `sentul-ultra-lebarun-2027` — **Sentul Ultra Lebarun 2027** (2027-03-20, The HD Land, Bogor, 1 cat, `unverified`, via Ayolari.id)
  - `carabao-mountain-run-2027` — **Carabao Mountain Run 2027** (2027-03-28, Taman Rekreasi Selecta, Batu, 2 cat, `unverified`, via Ayolari.id)
  - `wujil-semarang-mountain-race-2027` — **Wujil Semarang Mountain Race 2027** (2027-04-09, The Wujil Resort & Conventions, Semarang, 5 cat, `unverified`, via Ayolari.id)
  - `menoreh-international-trail-run-2027` — **Menoreh International Trail Run 2027** (2027-04-11, Kulon Progo, Kulon Progo, 2 cat, `unverified`, via Ayolari.id)
  - `malabar-trail-run-2027` — **Malabar Trail Run 2027** (2027-04-18, Gunung Puntang, Bandung, 4 cat, `unverified`, via Ayolari.id)
  - `ala-ala-trail-2027` — **Ala Ala Trail 2027** (2027-04-24, Sentul Ultra HD Land, Bogor, 1 cat, `unverified`, via Ayolari.id)
  - `wanitrail-2027` — **Wanitrail 2027** (2027-04-25, Agrowisata Gunung Mas, Bogor, 4 cat, `unverified`, via Ayolari.id)
  - `batu-ridge-run-2027` — **Batu Ridge Run 2027** (2027-05-09, Jambuluwuk Batu, Batu, 3 cat, `unverified`, via Ayolari.id)
  - `the-bali-hope-ultra-2027` — **The Bali Hope Ultra 2027** (2027-05-22, Start The Lovina, finish Munggu Beach, Seseh, Buleleng, 1 cat, `unverified`, via Ayolari.id)
  - `gede-pangrango-ultra-marathon-2027` — **Gede Pangrango Ultra Marathon 2027** (2027-06-05, Selabintana Conference Resort, Sukabumi, 3 cat, `unverified`, via Ayolari.id)
  - `bromo-marathon-2027` — **Bromo Marathon 2027** (2027-09-05, Plataran Bromo, Tosari, Pasuruan, 5 cat, `unverified`, via Ayolari.id)
- **UTMB API non-destructive enrichments:** 0
- **Official GPX auto-downloaded & verified:** 0

## 3. Official GPX Links Detected (Needs Category Mapping)

- **https://vietnammtbseries.com/en/event/dalat-ultra-trail-2027** (dalat-ultra-trail-2027/dut-2027-160k, dalat-ultra-trail-2027/dut-2027-110k, dalat-ultra-trail-2027/dut-2027-75k, dalat-ultra-trail-2027/dut-2027-50k, dalat-ultra-trail-2027/dut-2027-21k): https://drive.google.com/file/d/1Oyyidi0453A3GEevadULC5A4Acdil7k-/view
- **https://merapimerbabudetrail.com/** (merapi-merbabu-de-trail-2027/merapi-merbabu-de-trail-2027-30k, merapi-merbabu-de-trail-2027/merapi-merbabu-de-trail-2027-17k, merapi-merbabu-de-trail-2027/merapi-merbabu-de-trail-2027-6k): https://drive.google.com/file/d/1BJ6R4BU93zeJovx3frrajl9cBfpqY6Ly/view, https://drive.google.com/file/d/1JiJJiy2dsKWiXstmQwnExSW9kMwlZhAi/view, https://drive.google.com/file/d/1MmFYRZH3CK6tmisAeBjjtOQArmYokwhH/view, https://drive.google.com/file/d/1w4-dfPB2Kn8GOcT3RUFNcxAAlCMJpwRL/view

## 4. Discovered Events Needing Manual Entry (Could Not Auto-Add)

_All newly discovered upcoming events were auto-added cleanly._

## 5. Manual Review Queue — Upcoming Next 90 Days (Instagram / Official Site / ITRA)

| Date | Race | Gaps | Quick Links |
| :--- | :--- | :--- | :--- |
| 2026-12-25 | **Gede Pangrango 100 (GP100)** (`gp100-2026`) | verification=partial, 4/4 missing GPX, 4 missing COT, 4 missing fee | [IG](https://www.instagram.com/gedepangrango100) · [ITRA](https://itra.run/Races/RaceCalendar) |
| 2026-12-26 | **Posrunners Cisadon 100 2026** (`posrunners-cisadon-100-2026`) | status=unclear, verification=partial, 1/1 missing GPX, 1 missing COT, 1 missing fee | [Web](https://posrunners.com) |
| 2026-12-26 | **Wirokerten Trace Fun Trail Run 2026** (`wirokerten-trace-fun-trail-run-2026`) | verification=unverified, 1/1 missing GPX, 1 missing COT | [Web](https://festival365immg.netlify.app/daftar-trace/) |
| 2026-12-27 | **Road To Fat X Tahura Mangkunagoro 2026** (`road-to-fat-x-tahura-mangkunagoro-2026`) | verification=unverified, 1/1 missing GPX | [Web](https://stridein.id/events/road-to-fat-x-tahura-mangkunagoro) |
| 2027-01-03 | **No Mercy: Latber DTR x Slove Vol. 2 2027** (`no-mercy-latber-dtr-x-slove-vol-2-2027`) | verification=unverified, 1/1 missing GPX, 1 missing COT | [Web](https://latberdtrxsloveteamvol2.netlify.app/) |
| 2027-01-10 | **Syalana Trail Run 2027** (`syalana-trail-run-2027`) | verification=partial, 3/3 missing GPX | — |
| 2027-01-10 | **Society Trail Run 2027** (`society-trail-run-2027`) | verification=unverified, 1/1 missing GPX, 1 missing COT | [Web](https://forms.gle/ZubcwyxnYHhop9Xv6) |
| 2027-01-16 | **Lelono by Mantra 2027** (`lelono-by-mantra-2027`) | 4/4 missing GPX, 4 missing fee | [IG](https://www.instagram.com/mantra116) · [Web](https://ayolari.id/en/events/detail/lelono-by-mantra-2027/) |
| 2027-01-17 | **Lintas Sentul Trail Run 2027** (`lintas-sentul-2027`) | 4/4 missing GPX | [Web](https://ayolari.id/events/detail/lintas-sentul-trail-run-2027/) · [ITRA](https://itra.run/Races/RaceCourse/LINTAS.SENTUL.Gembira.21K/2027/123897) |
| 2027-01-17 | **HPL Infinity Trail Run 2027** (`hpl-infinity-trail-run-2027`) | verification=unverified, 2/2 missing GPX, 2 missing COT, 2 missing fee | [Web](https://hplfest.sobat.id/) |
| 2027-01-24 | **Saujana Nagari Trail Run 2027** (`saujana-nagari-trail-run-2027`) | verification=unverified, 2/2 missing GPX, 2 missing COT, 2 missing fee | [Web](https://event.atourin.com/saujana-nagari-trail-run) |
| 2027-01-30 | **Tahura Trail Running Race 2027** (`tahura-trail-2027`) | 4/4 missing GPX | [IG](https://www.instagram.com/tahuratrailrunning) · [Web](https://trailruntahura.com/) · [ITRA](https://itra.run/Races/RaceDetails/113478) |
| 2027-01-30 | **RAW AND RUN Cirebon Fun Trail Run 2027** (`raw-and-run-cirebon-fun-trail-run-2027`) | verification=unverified, 1/1 missing GPX, 1 missing COT | [Web](https://nusatix.com/event/raw-and-run-cirebon-fun-trail-run) |
| 2027-01-31 | **Merumatta Coast Trail 2027** (`merumatta-coast-trail-2027`) | verification=partial, 1 missing COT, 2 missing fee | [Web](https://ayolari.id/en/events/detail/merumatta-coast-trail-2027/) |
| 2027-02-07 | **Fitbar Ambalat Trail Run Vol. 2 2027** (`fitbar-ambalat-trail-run-vol-2-2027`) | status=unclear, verification=unverified, 1/1 missing GPX, 1 missing COT | [Web](https://ayolari.id/events/detail/fitbar-ambalat-trail-run-vol-2-2027/) |
| 2027-02-20 | **Coast to Coast Night Trail Ultra (CTC) 2027** (`ctc-night-trail-2027`) | status=unclear, verification=partial | [IG](https://www.instagram.com/ctc.ultra/) · [Web](https://ctcultra.com/) · [ITRA](https://itra.run/Races/RaceDetails/COAST.TO.COAST.NIGHT.TRAIL.ULTRA..80K/2026/110255) |
| 2027-03-19 | **Dalat Ultra Trail 2027** (`dalat-ultra-trail-2027`) | verification=partial, 5/5 missing GPX, 4 missing COT, 5 missing fee | [Web](https://vietnammtbseries.com/en/event/dalat-ultra-trail-2027) |
| 2027-03-20 | **Butterfly Night Race 2027** (`butterfly-night-race-2027`) | verification=partial, 2/2 missing GPX, 2 missing COT, 2 missing fee | — |
| 2027-03-20 | **Sentul Ultra Lebarun 2027** (`sentul-ultra-lebarun-2027`) | verification=unverified, 1/1 missing GPX, 1 missing COT | [Web](https://www.sentulultratrailrunningacademy.com/lebarun2024.php) |
