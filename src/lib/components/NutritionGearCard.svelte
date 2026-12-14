<script lang="ts">
  import type { NutritionTargets, PlanWaypoint, SolvedLeg } from '../types/domain.ts';
  import { computeNutritionPlan, formatMetric } from '../engine/index.ts';

  interface Props {
    legs: SolvedLeg[];
    waypoints: PlanWaypoint[];
    nutritionTargets: NutritionTargets;
    onUpdateTargets: (targets: NutritionTargets) => void;
    onEditWaypoint: (waypointId: string) => void;
  }

  let {
    legs,
    waypoints,
    nutritionTargets,
    onUpdateTargets,
    onEditWaypoint,
  }: Props = $props();

  const summary = $derived(computeNutritionPlan(legs, nutritionTargets));
  const gearNotes = $derived(
    waypoints.filter((wp) => Boolean(wp.note && wp.note.trim().length > 0)),
  );
</script>

<div class="grid grid-cols-1 gap-gutter-lg md:grid-cols-2">
  <!-- Per-Leg Nutrition & Hydration Card -->
  <section
    class="rounded-md border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low p-4"
  >
    <div class="flex items-center justify-between gap-2">
      <div class="flex items-center gap-2">
        <span class="material-symbols-outlined text-[20px] text-primary" aria-hidden="true">
          water_drop
        </span>
        <h2 class="text-title-md text-on-surface">Nutrition &amp; Hydration</h2>
      </div>
      <span class="telemetry text-metric-sm text-primary">
        {summary.totalGels} gels · {(summary.totalFluidsMl / 1000).toFixed(1)} L
      </span>
    </div>

    <div class="mt-3 grid grid-cols-2 gap-gutter-sm">
      <label class="rounded bg-surface-container-low dark:bg-surface-container p-2.5">
        <span class="block text-label-sm uppercase text-on-surface-variant">Carbs (g/hr)</span>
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
          class="mt-1 w-full rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high px-2 py-1 text-right telemetry text-metric-sm text-telemetry-ink focus:border-primary focus:outline-none"
        />
      </label>

      <label class="rounded bg-surface-container-low dark:bg-surface-container p-2.5">
        <span class="block text-label-sm uppercase text-on-surface-variant">Fluids (ml/hr)</span>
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
          class="mt-1 w-full rounded border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-high px-2 py-1 text-right telemetry text-metric-sm text-telemetry-ink focus:border-primary focus:outline-none"
        />
      </label>
    </div>

    {#if summary.legs.length > 0}
      <div class="mt-3 max-h-[190px] overflow-y-auto divide-y divide-outline-variant/60">
        {#each summary.legs as leg (leg.legIndex)}
          <div class="flex items-center justify-between py-1.5 text-body-sm">
            <span class="truncate pr-2 text-on-surface">
              Leg {leg.legIndex + 1} → {leg.toName.replace(/\s*\(KM\s*[\d.]+\)/i, '')}
            </span>
            <span class="shrink-0 telemetry text-metric-sm text-telemetry-ink">
              {leg.gelsCount}× gel ({leg.carbsGrams}g) · {leg.flasksCount}×500ml
            </span>
          </div>
        {/each}
      </div>
    {/if}
  </section>

  <!-- Drop-Bag & Mandatory Gear Notes Card -->
  <section
    class="rounded-md border border-outline-variant bg-surface-container-lowest dark:bg-surface-container-low p-4"
  >
    <div class="flex items-center justify-between gap-2">
      <div class="flex items-center gap-2">
        <span class="material-symbols-outlined text-[20px] text-primary" aria-hidden="true">
          backpack
        </span>
        <h2 class="text-title-md text-on-surface">Drop-Bag &amp; Gear Checklist</h2>
      </div>
      <span class="telemetry text-metric-sm text-on-surface-variant">
        {gearNotes.length} notes
      </span>
    </div>

    {#if gearNotes.length > 0}
      <ul class="mt-3 max-h-[240px] space-y-2 overflow-y-auto">
        {#each gearNotes as wp (wp.id)}
          <li
            class="flex items-start justify-between gap-2 rounded border border-outline-variant bg-surface-container-low/50 dark:bg-surface-container p-2.5"
          >
            <div>
              <div class="flex items-center gap-1.5">
                <span class="rounded-sm bg-secondary-container px-1.5 py-0.5 telemetry text-label-sm text-secondary-on-container">
                  KM {formatMetric(wp.km, 1)}
                </span>
                <span class="text-body-sm font-semibold text-on-surface">
                  {wp.name.replace(/\s*\(KM\s*[\d.]+\)/i, '')}
                </span>
              </div>
              <p class="mt-1 text-body-sm text-on-surface-variant">{wp.note}</p>
            </div>
            <button
              type="button"
              onclick={() => onEditWaypoint(wp.id)}
              aria-label={`Edit note for ${wp.name}`}
              class="shrink-0 rounded p-1 text-on-surface-variant hover:text-primary"
            >
              <span class="material-symbols-outlined text-[16px]">edit</span>
            </button>
          </li>
        {/each}
      </ul>
    {:else}
      <div
        class="mt-3 rounded border border-dashed border-outline-variant p-4 text-body-sm text-on-surface-variant"
      >
        No drop-bag or gear notes yet. Edit any checkpoint in the Splits table to add reminders (e.g. <em>pick up poles, headlamp &amp; dry socks</em>). They also print on the back of your 2-Sided Race Card.
      </div>
    {/if}
  </section>
</div>
