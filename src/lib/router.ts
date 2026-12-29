export type NavTab = 'home' | 'calendar' | 'studio' | 'compare' | 'debrief' | 'race-day' | 'season';

export type AppRoute =
  | { tab: 'home' }
  | { tab: 'calendar'; raceId: string | null; categoryId: string | null }
  | { tab: 'studio'; raceId: string | null; categoryId: string | null }
  | { tab: 'compare'; aKey: string | null; bKey: string | null }
  | { tab: 'debrief'; planId: string | null }
  | { tab: 'race-day'; planId: string | null }
  | { tab: 'season' };

function safeDecode(segment: string | undefined): string | null {
  if (!segment) return null;
  try {
    const decoded = decodeURIComponent(segment).trim();
    return decoded.length > 0 ? decoded : null;
  } catch {
    return segment.trim() || null;
  }
}

/**
 * Resolves a public asset URL (such as `./gpx/rinjani100-36k.gpx` or `./data/races.json`)
 * to a root-relative path (`/gpx/...`) so fetches work from nested routes like
 * `/studio/rinjani100-2027/60k` or `/race/rinjani100-2027`.
 */
export function resolvePublicAssetUrl(rawPath: string): string {
  const trimmed = rawPath.trim();
  if (!trimmed) return trimmed;
  if (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('/')
  ) {
    return trimmed;
  }
  if (trimmed.startsWith('./')) {
    return `/${trimmed.slice(2)}`;
  }
  return `/${trimmed}`;
}

/**
 * Parses pathname + query + hash into a typed AppRoute.
 * Supports clean paths (`/`, `/calendar`, `/race/:id/:cat?`, `/studio/:id?/:cat?`, `/compare`, `/debrief`, `/season`)
 * and remains 100% backward-compatible with legacy `#home`, `#calendar`, `#studio`, `#season`, and `?race=&cat=`.
 */
export function parseRoute(pathname: string, search = '', hash = ''): AppRoute {
  const cleanPath = (pathname || '/').replace(/\/+$/, '') || '/';
  const segments = cleanPath === '/' ? [] : cleanPath.slice(1).split('/').filter(Boolean);
  const first = segments[0]?.toLowerCase() ?? '';
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);

  if (first === 'studio') {
    return {
      tab: 'studio',
      raceId: safeDecode(segments[1]) ?? safeDecode(params.get('race') ?? undefined),
      categoryId: safeDecode(segments[2]) ?? safeDecode(params.get('cat') ?? undefined),
    };
  }

  if (first === 'compare') {
    return {
      tab: 'compare',
      aKey: safeDecode(params.get('a') ?? undefined),
      bKey: safeDecode(params.get('b') ?? undefined),
    };
  }

  if (first === 'debrief') {
    return {
      tab: 'debrief',
      planId: safeDecode(params.get('plan') ?? undefined),
    };
  }

  if (first === 'race-day') {
    return {
      tab: 'race-day',
      planId: safeDecode(params.get('plan') ?? undefined),
    };
  }

  if (first === 'season') {
    return { tab: 'season' };
  }

  if (first === 'race') {
    return {
      tab: 'calendar',
      raceId: safeDecode(segments[1]),
      categoryId: safeDecode(segments[2]),
    };
  }

  if (first === 'calendar') {
    return {
      tab: 'calendar',
      raceId: safeDecode(params.get('race') ?? undefined),
      categoryId: safeDecode(params.get('cat') ?? undefined),
    };
  }

  // Root `/` or `/home`: check legacy hash tabs and legacy `?race=` query links
  if (first === '' || first === 'home') {
    if (hash === '#studio') {
      return { tab: 'studio', raceId: null, categoryId: null };
    }
    if (hash === '#compare') {
      return {
        tab: 'compare',
        aKey: safeDecode(params.get('a') ?? undefined),
        bKey: safeDecode(params.get('b') ?? undefined),
      };
    }
    if (hash === '#debrief') {
      return {
        tab: 'debrief',
        planId: safeDecode(params.get('plan') ?? undefined),
      };
    }
    if (hash === '#race-day') {
      return {
        tab: 'race-day',
        planId: safeDecode(params.get('plan') ?? undefined),
      };
    }
    if (hash === '#season') {
      return { tab: 'season' };
    }
    if (hash === '#calendar' || params.has('race')) {
      return {
        tab: 'calendar',
        raceId: safeDecode(params.get('race') ?? undefined),
        categoryId: safeDecode(params.get('cat') ?? undefined),
      };
    }
    return { tab: 'home' };
  }

  // Unknown path falls back cleanly to home
  return { tab: 'home' };
}

/**
 * Builds a clean root-relative URL for an AppRoute.
 */
export function buildRouteUrl(
  route: AppRoute,
  options?: { search?: string; hash?: string },
): string {
  let path = '/';
  let builtSearch = '';

  if (route.tab === 'home') {
    path = '/';
  } else if (route.tab === 'season') {
    path = '/season';
  } else if (route.tab === 'compare') {
    path = '/compare';
    const sp = new URLSearchParams();
    if (route.aKey) sp.set('a', route.aKey);
    if (route.bKey) sp.set('b', route.bKey);
    const qs = sp.toString();
    if (qs) builtSearch = `?${qs}`;
  } else if (route.tab === 'debrief') {
    path = '/debrief';
    if (route.planId) {
      const sp = new URLSearchParams();
      sp.set('plan', route.planId);
      builtSearch = `?${sp.toString()}`;
    }
  } else if (route.tab === 'race-day') {
    path = '/race-day';
    if (route.planId) {
      const sp = new URLSearchParams();
      sp.set('plan', route.planId);
      builtSearch = `?${sp.toString()}`;
    }
  } else if (route.tab === 'studio') {
    if (route.raceId) {
      path = `/studio/${encodeURIComponent(route.raceId)}`;
      if (route.categoryId) {
        path += `/${encodeURIComponent(route.categoryId)}`;
      }
    } else {
      path = '/studio';
    }
  } else if (route.raceId) {
    path = `/race/${encodeURIComponent(route.raceId)}`;
    if (route.categoryId) {
      path += `/${encodeURIComponent(route.categoryId)}`;
    }
  } else {
    path = '/calendar';
  }

  const rawSearch = options?.search?.trim() ?? '';
  const search = builtSearch || (rawSearch ? (rawSearch.startsWith('?') ? rawSearch : `?${rawSearch}`) : '');
  const rawHash = options?.hash?.trim() ?? '';
  const hash = rawHash ? (rawHash.startsWith('#') ? rawHash : `#${rawHash}`) : '';
  return `${path}${search}${hash}`;
}
