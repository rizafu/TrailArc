<script lang="ts">
  import { localeStore } from '../stores/locale.svelte.ts';

  export type LegalTab = 'privacy' | 'tnc' | 'disclaimer';

  interface Props {
    open: boolean;
    initialTab?: LegalTab;
    onClose: () => void;
  }

  let { open, initialTab = 'privacy', onClose }: Props = $props();

  let activeTab = $state<LegalTab>('privacy');

  $effect(() => {
    if (open) {
      activeTab = initialTab;
    }
  });

  $effect(() => {
    if (!open || typeof document === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  });

  function handleKeydown(e: KeyboardEvent) {
    if (open && e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  }

  const TABS = $derived<Array<{ id: LegalTab; label: string }>>([
    { id: 'privacy', label: localeStore.t('Privacy Policy', 'Privasi') },
    { id: 'tnc', label: localeStore.t('Terms & Conditions', 'Syarat & Ketentuan') },
    { id: 'disclaimer', label: localeStore.t('Disclaimer', 'Disclaimer') },
  ]);
</script>

<svelte:window onkeydown={handleKeydown} />

{#if open}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div
    class="ta-no-print fixed inset-0 z-[70] flex items-end justify-center bg-black/55 p-0 sm:items-center sm:p-4"
    role="dialog"
    aria-modal="true"
    aria-labelledby="legal-modal-title"
    tabindex="-1"
    onclick={(e) => {
      if (e.target === e.currentTarget) onClose();
    }}
  >
    <div
      class="flex max-h-[90dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-lg border-t border-outline-variant bg-sheet sm:rounded-lg sm:border"
    >
      <!-- Header -->
      <div class="flex items-start justify-between gap-3 border-b border-grid-line bg-sheet-alt px-4 py-3.5 sm:px-5">
        <div class="flex items-start gap-2.5 min-w-0">
          <span class="material-symbols-outlined mt-0.5 text-[20px] text-trail-emerald" aria-hidden="true">
            gavel
          </span>
          <div>
            <h2
              id="legal-modal-title"
              class="font-display text-xl font-extrabold uppercase tracking-tight text-ink"
            >
              {localeStore.t('Trust, Privacy & Legal', 'Privasi, Syarat & Disclaimer')}
            </h2>
            <p class="mt-0.5 font-sans text-xs text-ink-muted">
              TrailArc (trailarc.run) · {localeStore.t('100% Static, Zero-Backend Trail Planner', 'Tools Trail 100% Gratis & Tanpa Server')}
            </p>
          </div>
        </div>
        <button
          type="button"
          onclick={onClose}
          aria-label={localeStore.t('Close legal dialog', 'Tutup jendela legal')}
          class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-outline-variant bg-sheet text-ink-muted hover:border-ink/40 hover:text-ink transition-colors duration-100"
        >
          <span class="material-symbols-outlined text-[18px]" aria-hidden="true">close</span>
        </button>
      </div>

      <!-- Segmented Tabs -->
      <div class="border-b border-grid-line bg-sheet px-4 py-2.5 sm:px-5">
        <div
          class="grid grid-cols-3 gap-1 rounded-md border border-outline-variant bg-sheet-alt p-1"
          role="tablist"
          aria-label={localeStore.t('Legal sections', 'Bagian legal')}
        >
          {#each TABS as tab (tab.id)}
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              onclick={() => (activeTab = tab.id)}
              class="rounded px-2 py-1.5 font-sans text-xs font-semibold transition-colors duration-100 {activeTab === tab.id
                ? 'bg-trail-emerald text-white'
                : 'text-ink-muted hover:bg-sheet hover:text-ink'}"
            >
              {tab.label}
            </button>
          {/each}
        </div>
      </div>

      <!-- Body -->
      <div class="flex-1 space-y-4 overflow-y-auto px-4 py-4 font-sans text-xs leading-relaxed text-ink-muted sm:px-5 sm:text-[13px]">
        {#if activeTab === 'privacy'}
          <section class="space-y-1.5">
            <h3 class="font-sans text-xs font-semibold uppercase tracking-wider text-ink">
              {localeStore.t('100% Client-Side & Privacy-First', '100% Jalan di Browser & Jaga Privasi')}
            </h3>
            <p>
              {localeStore.t(
                'TrailArc operates entirely in your browser as a static web application hosted on GitHub Pages. We do not run a backend server or database, do not require accounts or logins, and do not use advertising trackers or behavioral analytics cookies. We use privacy-first, cookie-free Cloudflare Web Analytics solely for anonymous, aggregated pageview and performance metrics — it never identifies you or accesses your GPX files or race plans.',
                'TrailArc jalan penuh di browser kamu (hosted statis di GitHub Pages). Gak ada server backend, gak ada database, gak perlu bikin akun/login, dan gak pakai tracker iklan atau cookie pelacak. Kami cuma pakai Cloudflare Web Analytics yang bebas cookie buat lihat jumlah kunjungan & performa secara anonim — gak pernah tahu identitas kamu atau ngintip file GPX dan race plan kamu.',
              )}
            </p>
          </section>

          <section class="space-y-1.5">
            <h3 class="font-sans text-xs font-semibold uppercase tracking-wider text-ink">
              {localeStore.t('Local Browser Storage & Uploaded GPX Files', 'Penyimpanan Lokal & File GPX Kamu')}
            </h3>
            <p>
              {localeStore.t(
                'Your ITRA/Road readiness profile, Season Arc races, and edited GPX pace plans are stored locally on your device using localStorage and IndexedDB. Any custom .gpx file you drop into Pace Studio is parsed on-device inside a local Web Worker and is never uploaded to any server.',
                'Profil kesiapan ITRA/Road PR, daftar race di Season Arc, dan semua plan GPX kamu disimpen lokal di HP/laptop pakai localStorage dan IndexedDB. File .gpx/.fit/.tcx yang kamu masukin ke Pace Studio diproses langsung di perangkat lewat Web Worker — gak pernah di-upload ke server mana pun.',
              )}
            </p>
          </section>

          <section class="space-y-1.5">
            <h3 class="font-sans text-xs font-semibold uppercase tracking-wider text-ink">
              {localeStore.t('Shareable URL Links & External Requests', 'Link Share & Akses Luar')}
            </h3>
            <p>
              {localeStore.t(
                'When you generate a #plan=, #crew=, or #season= link, your plan data is compressed directly inside the URL fragment (which is never sent to web servers). When viewing interactive maps or fetching route weather, your browser requests public map tiles (OpenTopoMap / Esri World Imagery) or forecasts (Open-Meteo) using only route coordinates.',
                'Pas kamu bikin link #plan=, #crew=, atau #season=, data plan dikompres langsung di dalam URL (gak dikirim ke server). Pas buka peta atau cek cuaca, browser cuma minta tile peta publik (OpenTopoMap / Esri) atau prakiraan cuaca (Open-Meteo) pakai koordinat rute aja.',
              )}
            </p>
          </section>
        {:else if activeTab === 'tnc'}
          <section class="space-y-1.5">
            <h3 class="font-sans text-xs font-semibold uppercase tracking-wider text-ink">
              {localeStore.t('Free & Open Use', 'Gratis & Bebas Dipakai')}
            </h3>
            <p>
              {localeStore.t(
                'TrailArc (trailarc.run) is provided free of charge, “as is” and “as available”, without warranties of any kind. You may freely use, print, export, and share your generated pace plans, OLED lock-screen cards, vest cards, wristbands, and crew sheets for personal race preparation and crewing.',
                'TrailArc (trailarc.run) gratis dipakai “apa adanya” tanpa garansi apa pun. Kamu bebas pakai, print, export, dan share pace plan, wallpaper OLED lock-screen, kartu vest A6, wristband, dan crew sheet buat persiapan race atau bantu nge-crew.',
              )}
            </p>
          </section>

          <section class="space-y-1.5">
            <h3 class="font-sans text-xs font-semibold uppercase tracking-wider text-ink">
              {localeStore.t('Race Catalog, GPX Attribution & Trademarks', 'Data Race, Sumber GPX & Merek')}
            </h3>
            <p>
              {localeStore.t(
                'Event names, logos, ITRA, UTMB, World Trail Majors, Asia Trail Master, and Skyrunner references belong to their respective organizers and federations. TrailArc is an independent community planning tool and is not officially affiliated with or endorsed by any race organizer. Hosted GPX files link directly to official organizer sources.',
                'Nama event, logo, serta referensi ITRA, UTMB, World Trail Majors, Asia Trail Master, dan Skyrunner adalah milik masing-masing panitia & federasi. TrailArc ini tools komunitas independen dan gak terafiliasi resmi dengan penyelenggara mana pun. Semua GPX resmi langsung menyertakan link sumber panitia.',
              )}
            </p>
          </section>

          <section class="space-y-1.5">
            <h3 class="font-sans text-xs font-semibold uppercase tracking-wider text-ink">
              {localeStore.t('Limitation of Liability', 'Batasan Tanggung Jawab')}
            </h3>
            <p>
              {localeStore.t(
                'By using TrailArc, you agree that the authors and contributors are not liable for missed cut-offs, race DNFs, route changes, equipment failures, or personal injury resulting from reliance on computed estimates or third-party data.',
                'Dengan pakai TrailArc, kamu paham bahwa pembuat & kontributor tidak bertanggung jawab atas lewat COT, DNF, perubahan rute, masalah gear, atau cedera akibat mengandalkan estimasi hitungan atau data pihak ketiga.',
              )}
            </p>
          </section>
        {:else}
          <section class="space-y-1.5">
            <h3 class="font-sans text-xs font-semibold uppercase tracking-wider text-ink">
              {localeStore.t('Planning Aid Only — Official Briefings Govern', 'Cuma Alat Bantu — Race Briefing Resmi Tetap Utama')}
            </h3>
            <p>
              {localeStore.t(
                'All predicted splits, cut-off (COT/COP) margins, altitude penalties, and readiness verdicts are mathematical approximations based on GPX elevation geometry and published sports-science models. Race organizers frequently adjust course routing, flag-off times, aid-station locations, and cut-offs due to weather or safety. Always follow the official race briefing and marshal instructions.',
                'Semua hitungan split, margin COT/COP, penalti ketinggian, dan skor kesiapan itu estimasi matematis dari data GPX. Panitia sering ubah rute, jam flag-off, posisi WS, atau COT mendadak karena cuaca & keselamatan. Selalu ikut race briefing resmi dan arahan marshal di lapangan.',
              )}
            </p>
          </section>

          <section class="space-y-1.5">
            <h3 class="font-sans text-xs font-semibold uppercase tracking-wider text-ink">
              {localeStore.t('Mountain Safety & Nutrition Guidance', 'Keselamatan Gunung & Nutrisi')}
            </h3>
            <p>
              {localeStore.t(
                'Trail ultramarathons involve serious environmental risks including altitude illness, hypothermia, lightning, dehydration, and technical terrain. Fueling, hydration, and sodium calculations in Pace Studio are general endurance benchmarks — not medical advice. Adjust for heat, sweat rate, and personal tolerance, and consult a qualified physician or sports dietitian for medical guidance.',
                'Lari ultra di gunung punya risiko serius kayak AMS/ketinggian, hipotermia, petir, dehidrasi, dan jalur teknikal. Hitungan karbo, air, dan natrium di Pace Studio itu patokan umum — bukan saran medis. Tetap sesuaikan sama cuaca, keringat, dan kondisi badan kamu sendiri.',
              )}
            </p>
          </section>

          <section class="space-y-1.5">
            <h3 class="font-sans text-xs font-semibold uppercase tracking-wider text-ink">
              {localeStore.t('Catalog Accuracy & Weather Forecasts', 'Akurasi Data Race & Prakiraan Cuaca')}
            </h3>
            <p>
              {localeStore.t(
                'Event dates, fees, ITRA/UTMB points, and historical DNF% are compiled from public organizer sources and carry verification timestamps, but may change without notice. Open-Meteo alpine forecasts are model-based estimates and cannot replace local mountain weather advisories.',
                'Tanggal race, biaya daftar, poin ITRA/UTMB, dan DNF% dikumpulin dari info publik panitia beserta tanggal cek terakhir, tapi bisa berubah sewaktu-waktu. Prakiraan cuaca Open-Meteo juga berbasis model — tetap pantau info cuaca resmi gunung setempat.',
              )}
            </p>
          </section>
        {/if}
      </div>

      <!-- Footer -->
      <div class="flex items-center justify-between border-t border-grid-line bg-sheet-alt px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:px-5">
        <span class="font-mono text-[11px] text-ink-muted">
          {localeStore.t('100% Free · Zero Login · Local-Only', '100% Gratis · Tanpa Login · Lokal')}
        </span>
        <button
          type="button"
          onclick={onClose}
          class="rounded-md bg-trail-emerald px-4 py-1.5 font-sans text-xs font-semibold text-white hover:bg-primary-hover transition-colors duration-100"
        >
          {localeStore.t('Got It', 'Siap, Paham')}
        </button>
      </div>
    </div>
  </div>
{/if}
