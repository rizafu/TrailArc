import type { ResampledPoint, SolvedLeg } from '../types/domain.ts';
import { interpolatePointAtKm } from './geoHelpers.ts';
import { formatClockTime } from './format.ts';

export interface WeatherForecastSlot {
  label: string;
  km: number;
  elevationM: number | null;
  arrivalClock: string;
  temperatureC: number | null;
  precipitationProbPct: number | null;
  precipitationMm: number | null;
  windKmh: number | null;
  weatherCode: number | null;
  condition: string;
  icon: string;
}

export interface LegWeatherBadge {
  legIndex: number;
  km: number;
  temperatureC: number | null;
  precipitationProbPct: number | null;
  condition: string;
  icon: string;
}

export interface RouteWeatherResult {
  status: 'ok' | 'out_of_window' | 'error';
  message: string | null;
  forecastDate: string;
  isPreviewDate: boolean;
  slots: WeatherForecastSlot[];
  legSlots?: LegWeatherBadge[];
}

export function describeWmoWeatherCode(code: number | null): { condition: string; icon: string } {
  if (code === null || !Number.isFinite(code)) {
    return { condition: 'Unknown', icon: 'cloud' };
  }
  if (code === 0) return { condition: 'Clear', icon: 'sunny' };
  if (code <= 2) return { condition: 'Partly Cloudy', icon: 'partly_cloudy_day' };
  if (code === 3) return { condition: 'Overcast', icon: 'cloud' };
  if (code === 45 || code === 48) return { condition: 'Mountain Fog', icon: 'foggy' };
  if (code >= 51 && code <= 57) return { condition: 'Drizzle', icon: 'rainy' };
  if (code >= 61 && code <= 67) return { condition: 'Rain', icon: 'rainy' };
  if (code >= 71 && code <= 77) return { condition: 'Snow / Sleet', icon: 'ac_unit' };
  if (code >= 80 && code <= 82) return { condition: 'Rain Showers', icon: 'rainy' };
  if (code >= 95) return { condition: 'Thunderstorm', icon: 'thunderstorm' };
  return { condition: 'Variable', icon: 'cloud' };
}

/**
 * Checks if targetDateISO (YYYY-MM-DD) falls within Open-Meteo's 7-day high-accuracy forecast window.
 */
export function isWithinForecastWindow(
  raceDateISO: string,
  now: Date = new Date(),
  windowDays = 7,
): boolean {
  const parts = raceDateISO.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return false;
  const raceUtc = Date.UTC(parts[0]!, parts[1]! - 1, parts[2]!);
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const diffDays = (raceUtc - todayUtc) / 86_400_000;
  return diffDays >= 0 && diffDays <= windowDays;
}

/**
 * Fetches hourly route weather from Open-Meteo (free, CORS-enabled, zero API keys)
 * matched to projected arrival hour at key sections along the course.
 * Applies standard alpine lapse rate (-6.5 °C / 1000 m) when checkpoint altitude exceeds DEM grid.
 */
export async function fetchRouteWeather(params: {
  points: ResampledPoint[];
  legs: SolvedLeg[];
  startTimeISO: string;
  previewToday?: boolean;
}): Promise<RouteWeatherResult> {
  const { points, legs, startTimeISO, previewToday = false } = params;
  if (points.length < 2) {
    return {
      status: 'error',
      message: 'Load a GPX route first to check mountain weather.',
      forecastDate: '',
      isPreviewDate: false,
      slots: [],
      legSlots: [],
    };
  }

  const raceDate = startTimeISO.slice(0, 10);
  const inWindow = isWithinForecastWindow(raceDate);
  const todayISO = new Date().toISOString().slice(0, 10);

  if (!inWindow && !previewToday) {
    return {
      status: 'out_of_window',
      message: `Race date (${raceDate}) is outside the 7-day Open-Meteo forecast window.`,
      forecastDate: raceDate,
      isPreviewDate: false,
      slots: [],
      legSlots: [],
    };
  }

  const queryDate = inWindow ? raceDate : todayISO;
  const startPt = points[0]!;

  // Sample up to 4 representative checkpoints (Start + key legs / summit + Finish)
  const sampleDefs: Array<{ label: string; km: number; arrivalSec: number }> = [
    { label: 'Start', km: 0, arrivalSec: 0 },
  ];

  if (legs.length > 0) {
    const step = Math.max(1, Math.floor(legs.length / 3));
    for (let i = step - 1; i < legs.length - 1 && sampleDefs.length < 3; i += step) {
      const leg = legs[i]!;
      sampleDefs.push({
        label: leg.toName.replace(/\s*\(KM\s*[\d.]+\)/i, ''),
        km: leg.toKm,
        arrivalSec: leg.arrivalSec,
      });
    }
    const lastLeg = legs[legs.length - 1]!;
    sampleDefs.push({
      label: lastLeg.toName.replace(/\s*\(KM\s*[\d.]+\)/i, ''),
      km: lastLeg.toKm,
      arrivalSec: lastLeg.arrivalSec,
    });
  }

  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${startPt.lat.toFixed(4)}&longitude=${startPt.lon.toFixed(4)}` +
    `&hourly=temperature_2m,precipitation_probability,precipitation,weather_code,wind_speed_10m` +
    `&timezone=auto&forecast_days=8`;

  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Open-Meteo HTTP ${res.status}`);
    const data = (await res.json()) as {
      elevation?: number;
      hourly?: {
        time?: string[];
        temperature_2m?: number[];
        precipitation_probability?: number[];
        precipitation?: number[];
        weather_code?: number[];
        wind_speed_10m?: number[];
      };
    };

    const times = data.hourly?.time ?? [];
    const baseModelEle = typeof data.elevation === 'number' ? data.elevation : null;

    // Extract start hour from startTimeISO
    const match = startTimeISO.match(/T(\d{2}):(\d{2})/);
    const startHourFloat = match ? Number(match[1]) + Number(match[2]) / 60 : 6;

    const baseDateIndex = times.findIndex((t) => t.startsWith(queryDate));
    const day0Idx = baseDateIndex >= 0 ? baseDateIndex : 0;

    const sampleAtKmAndTime = (km: number, arrivalSec: number) => {
      const samplePt = interpolatePointAtKm(points, km);
      const hourOffset = Math.round(startHourFloat + arrivalSec / 3600);
      const idx = Math.max(0, Math.min(times.length - 1, day0Idx + hourOffset));

      let temp = data.hourly?.temperature_2m?.[idx] ?? null;
      // Apply alpine lapse rate (-6.5°C per 1000m elevation delta) for summit realism
      if (
        temp !== null &&
        baseModelEle !== null &&
        samplePt?.ele !== null &&
        samplePt?.ele !== undefined
      ) {
        const eleDeltaM = samplePt.ele - baseModelEle;
        temp = Number((temp - (eleDeltaM / 1000) * 6.5).toFixed(1));
      }

      const code = data.hourly?.weather_code?.[idx] ?? null;
      const { condition, icon } = describeWmoWeatherCode(code);
      return {
        samplePt,
        temp,
        precipProb: data.hourly?.precipitation_probability?.[idx] ?? null,
        precipMm: data.hourly?.precipitation?.[idx] ?? null,
        windKmh: data.hourly?.wind_speed_10m?.[idx] ?? null,
        code,
        condition,
        icon,
      };
    };

    const slots: WeatherForecastSlot[] = sampleDefs.map((def) => {
      const s = sampleAtKmAndTime(def.km, def.arrivalSec);
      return {
        label: def.label,
        km: def.km,
        elevationM: s.samplePt?.ele ?? null,
        arrivalClock: formatClockTime(startTimeISO, def.arrivalSec),
        temperatureC: s.temp,
        precipitationProbPct: s.precipProb,
        precipitationMm: s.precipMm,
        windKmh: s.windKmh,
        weatherCode: s.code,
        condition: s.condition,
        icon: s.icon,
      };
    });

    const legSlots: LegWeatherBadge[] = legs.map((leg) => {
      const s = sampleAtKmAndTime(leg.toKm, leg.arrivalSec);
      return {
        legIndex: leg.index,
        km: leg.toKm,
        temperatureC: s.temp,
        precipitationProbPct: s.precipProb,
        condition: s.condition,
        icon: s.icon,
      };
    });

    return {
      status: 'ok',
      message: null,
      forecastDate: queryDate,
      isPreviewDate: !inWindow,
      slots,
      legSlots,
    };
  } catch (err) {
    return {
      status: 'error',
      message: err instanceof Error ? err.message : 'Unable to fetch Open-Meteo weather.',
      forecastDate: queryDate,
      isPreviewDate: !inWindow,
      slots: [],
      legSlots: [],
    };
  }
}
