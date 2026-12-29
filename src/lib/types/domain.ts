/**
 * Core TrailArc domain schemas (PLAN.md Section 5 & Modules 1–6).
 */

export type RaceRegion = 'indonesia' | 'asia_utmb' | 'asia_regional';

export type RaceSeries =
  | 'utmb_world_series'
  | 'world_trail_majors'
  | 'asia_trail_master'
  | 'skyrunner_world_series'
  | 'independent';

export type RaceStatus =
  | 'open'
  | 'closed'
  | 'done'
  | 'rescheduled'
  | 'canceled'
  | 'unclear';

export type Currency =
  | 'IDR'
  | 'THB'
  | 'MYR'
  | 'JPY'
  | 'HKD'
  | 'USD'
  | 'KRW'
  | 'CNY'
  | 'VND'
  | 'SGD'
  | 'PHP'
  | 'TWD';

export type UtmbIndexBucket = '20K' | '50K' | '100K' | '100M';

export type WaypointType = 'water' | 'aid' | 'drop_bag' | 'crew' | 'checkpoint';

export type RacePriority = 'A' | 'B' | 'C';

export type CotStatus = 'safe' | 'tight' | 'missed' | 'none';

export type ReadinessLevel = 'ready' | 'stretch' | 'risk' | 'unknown';

export type AltitudeAcclimatization = 'lowland' | 'acclimatized' | 'off';

export type RaceSourceType =
  | 'official'
  | 'instagram'
  | 'itra'
  | 'utmb'
  | 'registration'
  | 'community';

export interface RaceSource {
  type: RaceSourceType;
  label: string;
  url: string;
}

export type DataVerificationStatus = 'verified' | 'partial' | 'unverified';

export interface OfficialWaypoint {
  name: string;
  km: number;
  type: WaypointType;
  cotMin: number | null;
  defaultRestSec: number;
}

export interface PrevYearStats {
  year: number;
  finishers: number | null;
  dnf: number | null;
}

export interface RaceCategory {
  id: string;
  label: string;
  distanceKm: number | null;
  elevationGainM: number | null;
  summitElevationM?: number | null;
  baseElevationM?: number | null;
  flagOffTime?: string | null;
  overallCotMinutes: number | null;
  mtLevel?: number | null;
  itraPoints?: number | null;
  utmbIndex?: UtmbIndexBucket | null;
  fee?: number | null;
  minItraScore?: number | null;
  prevYearStats?: PrevYearStats | null;
  gpxUrl?: string | null;
  gpxSourceUrl?: string | null;
  itraUrl?: string | null;
  utmbUrl?: string | null;
  officialWaypoints?: OfficialWaypoint[];
}

export interface Race {
  id: string;
  name: string;
  region: RaceRegion;
  series?: RaceSeries | null;
  status: RaceStatus;
  startDate: string;
  endDate: string;
  location: string;
  province: string;
  coords: [number, number];
  currency: Currency;
  registrationUrl?: string | null;
  instagramUrl?: string | null;
  itraUrl?: string | null;
  utmbUrl?: string | null;
  sources?: RaceSource[];
  verificationStatus?: DataVerificationStatus;
  lastVerifiedAt?: string | null;
  verificationNote?: string | null;
  categories: RaceCategory[];
}

export interface PersonalGradeCalibration {
  enabled: boolean;
  /** Scales uphill grade cost deviation (M_grade - 1); 1.0 = generic Minetti, >1.0 = slower climber, <1.0 = stronger climber */
  uphillScale: number;
  /** Scales downhill grade cost deviation (M_grade - 1) on technical/steep descents; 1.0 = generic trail braking */
  downhillScale: number;
  /** Empirical climbing VAM (m/hr on >=8% climbs) averaged across uploaded recordings */
  avgClimbingVamMPerHr: number | null;
  /** Empirical descent speed (m/hr on <=-8% descents) */
  avgDescentMPerHr: number | null;
  /** Empirical flat reference pace (sec/km on -5%..+5%) */
  flatPaceSecPerKm: number | null;
  /** Empirical ultra fade drift suggested from recordings >= 20 km */
  suggestedFatigueDrift: number | null;
  sampleCount: number;
  totalSampleKm: number;
  sourceFileNames: string[];
  updatedAt: string;
}

export interface RunnerProfile {
  itraIndex: number | null;
  comfortEffortPerHr: number | null;
  source?: 'itra' | 'road-estimate';
  marathonEquivalentMinutes?: number;
  altitudeAcclimatization?: AltitudeAcclimatization;
  personalCalibration?: PersonalGradeCalibration | null;
  roadPr?: {
    distanceKm: number;
    timeSeconds: number;
    experience: 'road-only' | 'occasional-trail' | 'mountain-experienced';
  };
}

export interface NutritionTargets {
  carbsPerHr: number;
  fluidsMlPerHr: number;
  /** Target sodium intake in mg/hr (defaults to 600 mg/hr; ~215 mg per SaltStick cap) */
  sodiumMgPerHr?: number;
  /** Fraction of carbs substituted with solid/real food at aid stations (0 to 0.7) */
  solidFoodShare?: number;
}

export interface PlanWaypoint {
  id: string;
  name: string;
  km: number;
  type: WaypointType;
  restSec: number;
  cotMin: number | null;
  note?: string;
}

export interface SegmentOverride {
  fromKm: number;
  toKm: number;
  /** Terrain difficulty multiplier: 1.00 Road/Gravel, 1.15 Singletrack, 1.30–1.40 Technical */
  terrainMult: number;
  /** Optional locked pace in sec/km (overrides GAP solver for this span) */
  lockedPaceSecPerKm: number | null;
}

export interface PacePlan {
  raceId: string | null;
  categoryId: string | null;
  planName: string;
  startTimeISO: string | null;
  targetTotalSec: number;
  fatigueDrift: number;
  altitudeAcclimatization?: AltitudeAcclimatization;
  nutritionTargets: NutritionTargets;
  waypoints: PlanWaypoint[];
  segmentOverrides: SegmentOverride[];
}

export interface SavedPacePlan {
  /** Deterministic key: hosted `${raceId}:${categoryId}` or custom `custom:${slug}` */
  id: string;
  source: 'hosted' | 'custom';
  raceId: string | null;
  categoryId: string | null;
  planName: string;
  gpxFileName?: string | null;
  distanceKm: number | null;
  elevationGainM: number | null;
  raceDateISO: string | null;
  flagOffTime: string;
  targetTotalSec: number;
  fatigueDrift: number;
  altitudeAcclimatization: AltitudeAcclimatization;
  nutritionTargets: NutritionTargets;
  waypoints: PlanWaypoint[];
  segmentOverrides: SegmentOverride[];
  updatedAt: string;
}

export interface SeasonRace {
  raceId: string;
  categoryId: string;
  priority: RacePriority;
}

export interface TrailArcBackup {
  version: 2;
  runnerProfile: RunnerProfile;
  activePlan: PacePlan | null;
  seasonRaces: SeasonRace[];
  savedPlans?: SavedPacePlan[];
}

/* ── GPX & Track Preprocessing Types ─────────────────────────────────── */

export interface RawTrackPoint {
  lat: number;
  lon: number;
  ele: number | null;
  time?: string;
}

export interface ExtractedGpxWaypoint {
  id: string;
  name: string;
  desc?: string;
  sym?: string;
  lat: number;
  lon: number;
  ele: number | null;
  /** Snapped cumulative distance along the track in km */
  km: number;
  /** Horizontal distance from the waypoint coordinate to the nearest track point in meters */
  snapDistMeters: number;
  type: WaypointType;
  defaultRestSec: number;
  cotMin: number | null;
}

export interface ParsedGpx {
  name: string;
  description: string | null;
  trackPoints: RawTrackPoint[];
  waypoints: ExtractedGpxWaypoint[];
  rawDistanceKm: number;
  hasElevation: boolean;
}

export interface ResampledPoint {
  index: number;
  lat: number;
  lon: number;
  /** Raw interpolated elevation before smoothing (meters) */
  rawEle: number | null;
  /** 200m centered moving-average smoothed elevation (meters) */
  ele: number | null;
  /** Distance from previous resampled point (meters) */
  distMeters: number;
  /** Cumulative horizontal distance from start (meters) */
  cumDistMeters: number;
  /** Fractional grade g_i = (e_i - e_{i-1}) / distMeters, clamped to [-0.45, 0.45] */
  grade: number;
}

export type SegmentKind = 'climb' | 'descent' | 'flat';

export interface CourseSegment {
  index: number;
  kind: SegmentKind;
  fromKm: number;
  toKm: number;
  distMeters: number;
  gainM: number;
  lossM: number;
  avgGrade: number;
}

export type ItraCategory = 'XXS' | 'XS' | 'S' | 'M' | 'L' | 'XL' | 'XXL';

export type CourseShape = 'loop' | 'out_and_back' | 'point_to_point';

export type GradeBucketId =
  | 'steep_descent'
  | 'descent'
  | 'gentle_descent'
  | 'flat'
  | 'gentle_climb'
  | 'climb'
  | 'steep_climb';

export interface GradeDistributionBucket {
  id: GradeBucketId;
  label: string;
  shortLabel: string;
  rangeLabel: string;
  color: string;
  distKm: number;
  pct: number;
}

export interface TopClimb {
  rank: number;
  tag: string;
  fromKm: number;
  toKm: number;
  distKm: number;
  gainM: number;
  lossM: number;
  avgGrade: number;
  startElevationM: number | null;
  peakElevationM: number | null;
}

export interface FixedIntervalSplit {
  index: number;
  fromKm: number;
  toKm: number;
  distKm: number;
  gainM: number;
  lossM: number;
  avgGrade: number;
  splitSec: number;
  cumElapsedSec: number;
  avgPaceSecPerKm: number | null;
}

export type FuelingClimatePreset = 'cool' | 'warm' | 'hot';

export interface HourlyFuelingSlot {
  hourIndex: number;
  fromMin: number;
  toMin: number;
  clockLabel: string | null;
  carbsGrams: number;
  gelsCount: number;
  solidServings: number;
  fluidsMl: number;
  sodiumMg: number;
  saltCapsCount: number;
  cumCarbsGrams: number;
  cumFluidsMl: number;
  cumSodiumMg: number;
}

export type WatchSourceFormat = 'gpx' | 'tcx' | 'fit';

export interface RecordedActivityStats {
  elapsedSec: number;
  movingSec: number;
  stoppedSec: number;
  distanceKm: number;
  avgElapsedPaceSecPerKm: number | null;
  avgMovingPaceSecPerKm: number | null;
  /** Grade-Adjusted Pace (GAP) across moving intervals using Minetti/trail curve */
  actualGapSecPerKm: number | null;
  /** Vertical ascent speed (m/hr) on moving climbs >= 8% grade */
  climbingVamMPerHr: number | null;
  climbingDistKm: number;
  /** Vertical descent speed (m/hr) on moving descents <= -8% grade */
  descentMPerHr: number | null;
  descentDistKm: number;
  recordedStartISO: string | null;
}

export interface PreprocessedCourse {
  name: string;
  description: string | null;
  points: ResampledPoint[];
  waypoints: ExtractedGpxWaypoint[];
  segments: CourseSegment[];
  gradeDistribution?: GradeDistributionBucket[];
  topClimbs?: TopClimb[];
  courseShape?: CourseShape;
  sourceFormat?: WatchSourceFormat;
  activityStats?: RecordedActivityStats | null;
  distanceKm: number;
  elevationGainM: number;
  elevationLossM: number;
  minElevationM: number | null;
  maxElevationM: number | null;
  hasElevation: boolean;
}

/* ── Pace Strategy Solver Types ──────────────────────────────────────── */

export interface PaceStrategyInput {
  points: ResampledPoint[];
  targetTotalSec: number;
  /** Positive split drift (e.g. 0.08 = +8% slower at end vs start), 0 = even, negative = negative split */
  fatigueDrift?: number;
  /** Hypoxic slowdown mode above 1,500 m (Bassett 1999); defaults to 'lowland' */
  altitudeAcclimatization?: AltitudeAcclimatization;
  /** Optional empirical uphill/downhill curve calibration from past trail recordings */
  personalCalibration?: PersonalGradeCalibration | null;
  waypoints?: PlanWaypoint[];
  segmentOverrides?: SegmentOverride[];
  startTimeISO?: string | null;
}

export interface SolvedInterval {
  fromMeters: number;
  toMeters: number;
  distMeters: number;
  grade: number;
  gradeMult: number;
  terrainMult: number;
  fatigueMult: number;
  altitudeMult: number;
  isLocked: boolean;
  timeSec: number;
  paceSecPerKm: number | null;
  cumElapsedSec: number;
}

export interface SolvedWaypoint {
  id: string;
  name: string;
  km: number;
  type: WaypointType;
  restSec: number;
  arrivalSec: number;
  departureSec: number;
  cotSec: number | null;
  cotMarginSec: number | null;
  cotStatus: CotStatus;
  note?: string;
}

export interface SolvedLeg {
  index: number;
  fromName: string;
  toName: string;
  waypointId: string | null;
  waypointType: WaypointType | 'finish';
  fromKm: number;
  toKm: number;
  distKm: number;
  gainM: number;
  lossM: number;
  avgGrade: number;
  movingSec: number;
  restSec: number;
  avgPaceSecPerKm: number | null;
  arrivalSec: number;
  departureSec: number;
  cotSec: number | null;
  cotMarginSec: number | null;
  cotStatus: CotStatus;
  hasLockedOverride: boolean;
  avgTerrainMult: number;
}

export interface PaceStrategyResult {
  feasible: boolean;
  warnings: string[];
  totalDistKm: number;
  totalGainM: number;
  totalLossM: number;
  targetTotalSec: number;
  projectedTotalSec: number | null;
  totalMovingSec: number | null;
  totalRestSec: number;
  lockedMovingSec: number;
  baseFlatPaceSecPerKm: number | null;
  avgMovingPaceSecPerKm: number | null;
  avgOverallPaceSecPerKm: number | null;
  worstCotMarginSec: number | null;
  worstCotStatus: CotStatus;
  altitudeAcclimatization: AltitudeAcclimatization;
  /** Extra moving seconds attributable to altitude (> 1,500 m) at the solved sea-level base effort */
  altitudePenaltySec: number;
  /** Percentage (0..100) of route distance above 1,500 m */
  highAltitudePct: number;
  /** Hypoxic multiplier at the highest point on the route */
  peakAltitudeMultiplier: number;
  /** Effort-weighted whole-course altitude multiplier (ratio of effDistWithAlt / effDistNoAlt) */
  courseAltitudeMultiplier: number;
  legs: SolvedLeg[];
  waypoints: SolvedWaypoint[];
  intervals: SolvedInterval[];
}

/* ── Derived Trail Difficulty & Value Metrics ────────────────────────── */

export interface TrailDifficultyMetrics {
  effortKm: number | null;
  effortPerHr: number | null;
  verticalDensity: number | null;
  dnfRatePercent: number | null;
  feePerEffortKm: number | null;
  feePerCotHr: number | null;
}
