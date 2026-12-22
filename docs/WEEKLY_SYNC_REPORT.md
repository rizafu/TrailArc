# TrailArc Weekly Data Sync Report

> Generated automatically on `2026-12-22` via `npm run sync:weekly`.
> Policy: Non-destructive deterministic sync from public APIs & official sites only. Instagram and ITRA (JS-challenged) are listed below for quick manual review.

## 1. Source Health

| Source | Status | Details |
| :--- | :--- | :--- |
| Ayolari Trail Calendar (`ayolari.id`) | ✅ OK | 50 trail listings parsed (30 not in catalog). |
| StrideIn API (`stridein.id`) | ✅ OK | 3 trail events checked (0 new upcoming). |
| UTMB Search API (`api.utmb.world`) | ✅ OK | 40 Indonesia + 200 Asia upcoming races polled (28 fields enriched, 4 new ID events). |
| ITRA (`itra.run`) | ⚠️ Notice | Protected by JS challenge (HTTP 202) — check ITRA links manually in Section 5. |
| Instagram | ⚠️ Notice | Requires authenticated browser — check official IG links in Section 5 for latest posters/dates. |
| Official Organizer GPX Watch | ✅ OK | 0 auto-downloaded, 1 multi-link detections, 0 unreachable URL(s). |

## 2. Automated Catalog Changes

- **Past races transitioned to `done`:** 1
  - `roof-of-tulungagung-2026` (Roof of Tulungagung 2026, ended 2026-12-20): `closed` → `done`
- **UTMB API non-destructive enrichments:** 28
  - `tahura-trail-2027` / `tahura-trail-2027-10k`: filled utmbUrl, race.utmbUrl
  - `tahura-trail-2027` / `tahura-trail-2027-42k`: filled utmbUrl
  - `merumatta-coast-trail-2027` / `merumatta-2027-50k`: filled utmbUrl, race.utmbUrl
  - `merumatta-coast-trail-2027` / `merumatta-2027-25k`: filled utmbUrl, elevationGainM=1590
  - `tahura-trail-2027` / `tahura-trail-2027-25k`: filled utmbUrl
  - `tahura-trail-2027` / `tahura-trail-2027-17k`: filled utmbUrl
  - `butterfly-night-race-2027` / `butterfly-2027-50k`: filled utmbUrl, elevationGainM=2958, race.utmbUrl
  - `butterfly-night-race-2027` / `butterfly-2027-22k`: filled utmbUrl, elevationGainM=1027
  - `forest-adventure-trail-2027` / `forest-adventure-2027-50k`: filled utmbUrl, race.utmbUrl
  - `forest-adventure-trail-2027` / `forest-adventure-2027-30k`: filled utmbUrl
  - `rinjani100-2027` / `rinjani100-2027-60k`: filled utmbUrl
  - `rinjani100-2027` / `rinjani100-2027-36k`: filled utmbUrl
  - `rinjani100-2027` / `rinjani100-2027-100k`: filled utmbUrl
  - `rinjani100-2027` / `rinjani100-2027-27k`: filled utmbUrl
  - `merbabu-skyrace-2027` / `merbabu-skyrace-2027-50k`: filled utmbUrl, race.utmbUrl
  - `merbabu-skyrace-2027` / `merbabu-skyrace-2027-20k`: filled utmbUrl
  - `merbabu-skyrace-2027` / `merbabu-skyrace-2027-10k`: filled utmbUrl
  - `trail-of-the-kings-toba-2027` / `totk-toba-2027-60k`: filled elevationGainM=3236
  - `trail-of-the-kings-toba-2027` / `totk-toba-2027-28k`: filled elevationGainM=1293
  - `trail-of-the-kings-toba-2027` / `totk-toba-2027-100k`: filled elevationGainM=4197
  - `vmm-2027` / `vmm-2027-70k`: filled utmbUrl, race.utmbUrl
  - `vmm-2027` / `vmm-2027-50k`: filled utmbUrl
  - `vmm-2027` / `vmm-2027-21k`: filled utmbUrl, elevationGainM=1200
  - `dalat-ultra-trail-2027` / `dut-2027-160k`: filled utmbUrl, elevationGainM=7123, race.utmbUrl
  - `dalat-ultra-trail-2027` / `dut-2027-110k`: filled utmbUrl, elevationGainM=4348
  - `dalat-ultra-trail-2027` / `dut-2027-75k`: filled utmbUrl, elevationGainM=3414
  - `dalat-ultra-trail-2027` / `dut-2027-50k`: filled utmbUrl
  - `dalat-ultra-trail-2027` / `dut-2027-21k`: filled utmbUrl, elevationGainM=1331
- **Official GPX auto-downloaded & verified:** 0

## 3. Official GPX Links Detected (Needs Category Mapping)

- **https://vietnammtbseries.com/en/event/dalat-ultra-trail-2027** (dalat-ultra-trail-2027/dut-2027-160k, dalat-ultra-trail-2027/dut-2027-110k, dalat-ultra-trail-2027/dut-2027-75k, dalat-ultra-trail-2027/dut-2027-50k, dalat-ultra-trail-2027/dut-2027-21k): https://drive.google.com/file/d/1Oyyidi0453A3GEevadULC5A4Acdil7k-/view

## 4. Newly Discovered Upcoming Events (Not Yet in `races.json`)

### 4a. UTMB Index / World Series API — Indonesia (4)
| Start Date | Event | Location | Categories | Link |
| :--- | :--- | :--- | :--- | :--- |
| 2026-12-26 | **POSRUNNERS CISADON 100** | BOGOR, Indonesia | CISADON 100K (98K +3500m) | [Source](https://posrunners.com) |
| 2027-04-03 | **Kerinci100** | Kerinci, Indonesia | 70 KM (75K +3778m), 100 KM (103K +5210m), 30 KM (30K +2300m), 12 KM (13K +190m) | [Source](https://fonesport.id/kerinci100) |
| 2027-04-04 | **TABANGA TRAILRUN** | Gowa, Indonesia | THE TRAIL (26K +1302m), THE FUN (11K +458m) | [Source](https://www.instagram.com/tabangatrailrun/) |
| 2027-08-07 | **Merapi Merbabu de Trail** | Selo - Boyolali, Indonesia | 30k (30K +3222m), 5k (6K +575m), 15k (17K +1650m) | [Source](https://merapimerbabudetrail.com/) |

### 4b. StrideIn Public API — Indonesia Trail (0)
_No new trail events discovered on StrideIn._

### 4c. Ayolari.id Trail Calendar (30)
- **Wirokerten Trace Fun Trail Run 2026** — https://ayolari.id/events/detail/wirokerten-trace-2026/
- **Society Trail Run 2027** — https://ayolari.id/events/detail/society-trail-run-2027/
- **HPL Infinity Trail Run 2027** — https://ayolari.id/events/detail/hpl-infinity-trail-run-2027/
- **Saujana Nagari Trail Run 2027** — https://ayolari.id/events/detail/saujana-nagari-trail-run-2027/
- **RAW AND RUN Cirebon Fun Trail Run 2027** — https://ayolari.id/events/detail/raw-and-run-cirebon-fun-trail-run-2027/
- **Fitbar Ambalat Trail Run Vol. 2 2027** — https://ayolari.id/events/detail/fitbar-ambalat-trail-run-vol-2-2027/
- **Sentul Ultra Lebarun 2027** — https://ayolari.id/events/detail/sentul-ultra-lebarun-2027/
- **Carabao Mountain Run 2027** — https://ayolari.id/events/detail/carabao-mountain-run-2027/
- **Kerinci100 2027** — https://ayolari.id/events/detail/kerinci100-2027/
- **Tabanga Trailrun 2027** — https://ayolari.id/events/detail/tabanga-trail-run-2027/
- **Wujil Semarang Mountain Race 2027** — https://ayolari.id/events/detail/wujil-semarang-mountain-race-2027/
- **Menoreh International Trail Run 2027** — https://ayolari.id/events/detail/menoreh-international-trail-run-2027/
- **Malabar Trail Run 2027** — https://ayolari.id/events/detail/malabar-trail-run-2027/
- **Ala Ala Trail 2027** — https://ayolari.id/events/detail/ala-ala-trail-2027/
- **Wanitrail 2027** — https://ayolari.id/events/detail/wanitrail-2027/
- **Batu Ridge Run 2027** — https://ayolari.id/events/detail/batu-ridge-run-2027/
- **The Bali Hope Ultra 2027** — https://ayolari.id/events/detail/the-bali-hope-ultra-2027/
- **Gede Pangrango Ultra Marathon 2027** — https://ayolari.id/events/detail/gede-pangrango-ultra-marathon-2027/
- **Merapi Merbabu De Trail 2027** — https://ayolari.id/events/detail/merapi-merbabu-de-trail-2027/
- **Bromo Marathon 2027** — https://ayolari.id/events/detail/bromo-marathon-2027/
- **Gunung Kawi Ridge Run (GKRR) 2026** — https://ayolari.id/events/detail/gunung-kawi-ridge-run-2026/
- **Jember Trail Run 2026** — https://ayolari.id/events/detail/jember-trail-run-2026/
- **Nyaman Jiwo Pacitan Beach Run 2026** — https://ayolari.id/events/detail/nyaman-jiwo-beach-run-2026/
- **Pine Run 2026** — https://ayolari.id/events/detail/pine-run-2026/
- **Royal Trail Run 2026** — https://ayolari.id/events/detail/royal-trail-run-2026/

## 5. Manual Review Queue — Upcoming Next 90 Days (Instagram / Official Site / ITRA)

| Date | Race | Gaps | Quick Links |
| :--- | :--- | :--- | :--- |
| 2026-12-25 | **Gede Pangrango 100 (GP100)** (`gp100-2026`) | verification=partial, 4/4 missing GPX, 4 missing COT, 4 missing fee | [IG](https://www.instagram.com/gedepangrango100) · [ITRA](https://itra.run/Races/RaceCalendar) |
| 2027-01-10 | **Syalana Trail Run 2027** (`syalana-trail-run-2027`) | verification=partial, 3/3 missing GPX | — |
| 2027-01-16 | **Lelono by Mantra 2027** (`lelono-by-mantra-2027`) | 4/4 missing GPX, 4 missing fee | [IG](https://www.instagram.com/mantra116) · [Web](https://ayolari.id/en/events/detail/lelono-by-mantra-2027/) |
| 2027-01-17 | **Lintas Sentul Trail Run 2027** (`lintas-sentul-2027`) | 4/4 missing GPX | [Web](https://ayolari.id/events/detail/lintas-sentul-trail-run-2027/) · [ITRA](https://itra.run/Races/RaceCourse/LINTAS.SENTUL.Gembira.21K/2027/123897) |
| 2027-01-30 | **Tahura Trail Running Race 2027** (`tahura-trail-2027`) | 4/4 missing GPX | [IG](https://www.instagram.com/tahuratrailrunning) · [Web](https://trailruntahura.com/) · [ITRA](https://itra.run/Races/RaceDetails/113478) |
| 2027-01-31 | **Merumatta Coast Trail 2027** (`merumatta-coast-trail-2027`) | verification=partial, 1 missing COT, 2 missing fee | [Web](https://ayolari.id/en/events/detail/merumatta-coast-trail-2027/) |
| 2027-02-20 | **Coast to Coast Night Trail Ultra (CTC) 2027** (`ctc-night-trail-2027`) | status=unclear, verification=partial | [IG](https://www.instagram.com/ctc.ultra/) · [Web](https://ctcultra.com/) · [ITRA](https://itra.run/Races/RaceDetails/COAST.TO.COAST.NIGHT.TRAIL.ULTRA..80K/2026/110255) |
| 2027-03-19 | **Dalat Ultra Trail 2027** (`dalat-ultra-trail-2027`) | verification=partial, 5/5 missing GPX, 4 missing COT, 5 missing fee | [Web](https://vietnammtbseries.com/en/event/dalat-ultra-trail-2027) |
| 2027-03-20 | **Butterfly Night Race 2027** (`butterfly-night-race-2027`) | verification=partial, 2/2 missing GPX, 2 missing COT, 2 missing fee | — |
