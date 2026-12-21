<script lang="ts">
  import type { NutritionTargets, PlanWaypoint, SolvedLeg } from '../types/domain.ts';
  import { computeNutritionPlan, formatMetric } from '../engine/index.ts';

  interface Props {
    legs: SolvedLeg[];
    waypoints: PlanWaypoint[];
    nutritionTargets: NutritionTargets;
    embedded?: boolean;
    onUpdateTargets: (targets: NutritionTargets) => void;
    onEditWaypoint: (waypointId: string) => void;
  }

  let {
    legs,
    waypoints,
    nutritionTargets,
    embedded = false,
    onUpdateTargets,
    onEditWaypoint,
  }: Props = $props();

  const summary = $derived(computeNutritionPlan(legs, nutritionTargets));
  const gearNotes = $derived(
    waypoints.filter((wp) => Boolean(wp.note && wp.note.trim().length > 0)),
  );
</script>

<div class="grid grid-cols-1 md:grid-cols-2 {embedded ? 'divide-y divide-ink/25 md:divide-y-0 md:divide-x' : 'lg:gap-4'}">
  <!-- Per-Leg Nutrition & Hydration Card -->
  <section class="bg-sheet p-4 {embedded ? '' : 'border-b border-ink lg:rounded-[2px] lg:border'}">
    <div class="flex items-center justify-between gap-2 border-b border-dashed border-ink/25 pb-2.5">
      <div class="flex items-center gap-2">
        <span class="material-symbols-outlined text-[18px] text-trail-emerald" aria-hidden="true">
          water_drop
        </span>
        <h2 class="font-display text-lg font-bold uppercase tracking-wide text-ink">
          Nutrition &amp; Hydration
        </h2>
      </div>
      <span class="font-mono text-xs font-semibold tabular-nums text-trail-emerald">
        {summary.totalGels} gels · {(summary.totalFluidsMl / 1000).toFixed(1)} L
      </span>
    </div>

    <div class="mt-3 grid grid-cols-2 gap-2">
      <label class="rounded-[2px] border border-grid-line bg-sheet-alt p-2.5">
        <span class="block font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">Carbs (g/hr)</span>
        <input
          type="number"
          min="0"
          max="140"
          step="5"
          value={nutritionTargets.carbsPerHr}
          oninput={(e) =>
            onUpdateTargets({
              ...nutritionTargets,
              carbsPerHr: Math.max(0, Number((e.currentTarget as HTMLInputElement).value) || 0),
            })}
          class="mt-1 w-full rounded-[2px] border border-ink/40 bg-sheet px-2 py-1 text-right font-mono text-xs font-semibold tabular-nums text-ink focus:border-ink focus:outline-none"
        />
      </label>

      <label class="rounded-[2px] border border-grid-line bg-sheet-alt p-2.5">
        <span class="block font-sans text-[10px] font-semibold uppercase tracking-wider text-ink-muted">Fluids (ml/hr)</span>
        <input
          type="number"
          min="0"
          max="1500"
          step="50"
          value={nutritionTargets.fluidsMlPerHr}
          oninput={(e) =>
            onUpdateTargets({
              ...nutritionTargets,
              fluidsMlPerHr: Math.max(0, Number((e.currentTarget as HTMLInputElement).value) || 0),
            })}
          class="mt-1 w-full rounded-[2px] border border-ink/40 bg-sheet px-2 py-1 text-right font-mono text-xs font-semibold tabular-nums text-ink focus:border-ink focus:outline-none"
        />
      </label>
    </div>

    {#if summary.legs.length > 0}
      <div class="mt-3 max-h-[190px] overflow-y-auto divide-y divide-dashed divide-ink/20">
        {#each summary.legs as leg (leg.legIndex)}
          <div class="flex items-center justify-between py-1.5 text-xs">
            <span class="truncate pr-2 font-sans text-ink">
              Leg {leg.legIndex + 1} → {leg.toName.replace(/\s*\(KM\s*[\d.]+\)/i, '')}
            </span>
            <span class="shrink-0 font-mono text-xs tabular-nums text-ink">
              {leg.gelsCount}× gel ({leg.carbsGrams}g) · {leg.flasksCount}×500ml
            </span>
          </div>
        {/each}
      </div>
    {/if}
  </section>

  <!-- Drop-Bag & Mandatory Gear Notes Card -->
  <section class="bg-sheet p-4 {embedded ? '' : 'border-b border-ink md:border-l lg:rounded-[2px] lg:border'}">
    <div class="flex items-center justify-between gap-2 border-b border-dashed border-ink/25 pb-2.5">
      <div class="flex items-center gap-2">
        <span class="material-symbols-outlined text-[18px] text-summit-orange" aria-hidden="true">
          backpack
        </span>
        <h2 class="font-display text-lg font-bold uppercase tracking-wide text-ink">
          Drop-Bag &amp; Gear Checklist
        </h2>
      </div>
      <span class="font-mono text-xs tabular-nums text-ink-muted">
        {gearNotes.length} notes
      </span>
    </div>

    {#if gearNotes.length > 0}
      <ul class="mt-3 max-h-[240px] space-y-2 overflow-y-auto">
        {#each gearNotes as wp (wp.id)}
          <li
            class="flex items-start justify-between gap-2 rounded-[2px] border border-ink/30 bg-sheet-alt p-2.5"
          >
            <div>
              <div class="flex items-center gap-1.5">
                <span class="rounded-[2px] bg-ink px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-white dark:bg-white dark:text-slate-950">
                  KM {formatMetric(wp.km, 1)}
                </span>
                <span class="font-sans text-xs font-semibold text-ink">
                  {wp.name.replace(/\s*\(KM\s*[\d.]+\)/i, '')}
                </span>
              </div>
              <p class="mt-1 font-sans text-xs text-ink-muted">{wp.note}</p>
            </div>
            <button
              type="button"
              onclick={() => onEditWaypoint(wp.id)}
              aria-label={`Edit note for ${wp.name}`}
              class="shrink-0 rounded-[2px] p-1 text-ink-muted hover:text-ink"
            >
              <span class="material-symbols-outlined text-[16px]">edit</span>
            </button>
          </li>
        {/each}
      </ul>
    {:else}
      <div
        class="mt-3 rounded-[2px] border border-dashed border-ink/30 p-4 font-sans text-xs text-ink-muted"
      >
        No drop-bag or gear notes yet. Edit any checkpoint in the roadbook to add reminders (e.g. <em>pick up poles, headlamp &amp; dry socks</em>). They also print on the back of your 2-Sided Race Card.
      </div>
    {/if}
  </section>
</div>
