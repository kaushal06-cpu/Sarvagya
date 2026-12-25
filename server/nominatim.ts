import type { MapPlace } from '../src/lib/types';
import type { SarvagyaDB } from './db';

const NOMINATIM_BASE = 'https://nominatim.openstreetmap.org';
const OSRM_BASE = 'https://router.project-osrm.org';
const MAP_CACHE_TTL_MS = 24 * 3600 * 1000;

let lastNominatimCallMs = 0;
let queueChain: Promise<void> = Promise.resolve();

function getNominatimUserAgent(): string {
  const email = process.env.NOMINATIM_CONTACT_EMAIL?.trim();
  return email
    ? `Sarvagya/2.0 (${email})`
    : 'Sarvagya/2.0 (+https://openstreetmap.org)';
}

/**
 * Enforces strict Nominatim usage policy: max 1 request per second globally.
 */
function enqueueNominatim<T>(task: () => Promise<T>): Promise<T> {
  const resultPromise = new Promise<T>((resolve, reject) => {
    queueChain = queueChain.then(async () => {
      const elapsed = Date.now() - lastNominatimCallMs;
      if (elapsed < 1100) {
        await new Promise((r) => setTimeout(r, 1100 - elapsed));
      }
      lastNominatimCallMs = Date.now();
      try {
        resolve(await task());
      } catch (err) {
        reject(err);
      }
    });
  });
  return resultPromise;
}

export async function searchNominatimPlaces(
  query: string,
  db: SarvagyaDB,
  near?: { lat: number; lon: number },
): Promise<{ places: MapPlace[]; cached: boolean; error?: string }> {
  const clean = query.trim().slice(0, 140);
  if (!clean) return { places: [], cached: false };

  const nearKey = near ? `${near.lat.toFixed(2)},${near.lon.toFixed(2)}` : 'global';
  const cacheKey = `nom|search|${nearKey}|${clean.toLowerCase()}`;
  const cachedRaw = db.getCached(cacheKey);
  if (cachedRaw) {
    try {
      return { places: JSON.parse(cachedRaw) as MapPlace[], cached: true };
    } catch {
      // continue
    }
  }

  try {
    const places = await enqueueNominatim(async () => {
      const url = new URL(`${NOMINATIM_BASE}/search`);
      url.searchParams.set('q', clean);
      url.searchParams.set('format', 'jsonv2');
      url.searchParams.set('addressdetails', '1');
      url.searchParams.set('limit', '10');
      if (near) {
        // Bounded viewbox (~0.35 deg) gently biases "near me" queries without cutting results off completely
        const d = 0.35;
        url.searchParams.set(
          'viewbox',
          `${near.lon - d},${near.lat + d},${near.lon + d},${near.lat - d}`,
        );
        url.searchParams.set('bounded', '0');
      }

      const res = await fetch(url.toString(), {
        headers: {
          'User-Agent': getNominatimUserAgent(),
          Accept: 'application/json',
        },
      });
      if (!res.ok) {
        throw new Error(`OpenStreetMap Nominatim returned HTTP ${res.status}.`);
      }
      const rows = (await res.json()) as Array<{
        place_id?: number;
        display_name?: string;
        name?: string;
        lat?: string;
        lon?: string;
        type?: string;
        category?: string;
        address?: Record<string, string>;
      }>;

      const mapped: Array<MapPlace | null> = rows.map((r) => {
        const lat = Number(r.lat);
        const lon = Number(r.lon);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
        const display = r.display_name || '';
        const place: MapPlace = {
          id: `osm-${r.place_id ?? `${lat}-${lon}`}`,
          name: r.name || display.split(',')[0] || 'Place',
          displayName: display,
          lat,
          lon,
          ...(r.type ? { type: r.type } : {}),
          ...(r.category ? { category: r.category } : {}),
          ...(r.address ? { address: r.address } : {}),
        };
        return place;
      });
      return mapped.filter((x): x is MapPlace => x !== null);
    });

    db.setCached(cacheKey, JSON.stringify(places), MAP_CACHE_TTL_MS);
    return { places, cached: false };
  } catch (err) {
    return {
      places: [],
      cached: false,
      error: err instanceof Error ? err.message : 'Unable to reach OpenStreetMap Nominatim.',
    };
  }
}

export async function reverseGeocodeNominatim(
  lat: number,
  lon: number,
  db: SarvagyaDB,
): Promise<{ place: MapPlace | null; error?: string }> {
  const cacheKey = `nom|rev|${lat.toFixed(3)},${lon.toFixed(3)}`;
  const cachedRaw = db.getCached(cacheKey);
  if (cachedRaw) {
    try {
      return { place: JSON.parse(cachedRaw) as MapPlace };
    } catch {
      // ignore
    }
  }

  try {
    const place = await enqueueNominatim(async () => {
      const url = new URL(`${NOMINATIM_BASE}/reverse`);
      url.searchParams.set('lat', String(lat));
      url.searchParams.set('lon', String(lon));
      url.searchParams.set('format', 'jsonv2');
      url.searchParams.set('addressdetails', '1');
      const res = await fetch(url.toString(), {
        headers: {
          'User-Agent': getNominatimUserAgent(),
          Accept: 'application/json',
        },
      });
      if (!res.ok) throw new Error(`Reverse geocoding returned HTTP ${res.status}.`);
      const r = (await res.json()) as {
        place_id?: number;
        display_name?: string;
        name?: string;
        address?: Record<string, string>;
      };
      if (!r.display_name) return null;
      return {
        id: `osm-rev-${r.place_id ?? `${lat}-${lon}`}`,
        name: r.name || r.display_name.split(',')[0] || 'My location',
        displayName: r.display_name,
        lat,
        lon,
        address: r.address,
      } satisfies MapPlace;
    });

    if (place) db.setCached(cacheKey, JSON.stringify(place), MAP_CACHE_TTL_MS);
    return { place };
  } catch (err) {
    return { place: null, error: err instanceof Error ? err.message : 'Reverse geocoding failed.' };
  }
}

export async function fetchOsrmRoute(
  from: { lat: number; lon: number },
  to: { lat: number; lon: number },
): Promise<{
  coordinates: Array<[number, number]>;
  distanceMeters: number;
  durationSeconds: number;
  error?: string;
}> {
  try {
    const url = `${OSRM_BASE}/route/v1/driving/${from.lon},${from.lat};${to.lon},${to.lat}?overview=full&geometries=geojson`;
    const res = await fetch(url, {
      headers: { 'User-Agent': getNominatimUserAgent() },
    });
    if (!res.ok) {
      return { coordinates: [], distanceMeters: 0, durationSeconds: 0, error: `Routing returned HTTP ${res.status}.` };
    }
    const data = (await res.json()) as {
      routes?: Array<{
        distance?: number;
        duration?: number;
        geometry?: { coordinates?: Array<[number, number]> };
      }>;
    };
    const route = data.routes?.[0];
    if (!route?.geometry?.coordinates) {
      return { coordinates: [], distanceMeters: 0, durationSeconds: 0, error: 'No driving route found between these points.' };
    }
    // Convert GeoJSON [lon, lat] to Leaflet [lat, lon]
    const coords = route.geometry.coordinates.map(([lon, lat]) => [lat, lon] as [number, number]);
    return {
      coordinates: coords,
      distanceMeters: Math.round(route.distance ?? 0),
      durationSeconds: Math.round(route.duration ?? 0),
    };
  } catch (err) {
    return {
      coordinates: [],
      distanceMeters: 0,
      durationSeconds: 0,
      error: err instanceof Error ? err.message : 'Could not fetch directions.',
    };
  }
}
