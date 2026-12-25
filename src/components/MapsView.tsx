import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import { useEffect, useRef, useState } from 'react';
import { Compass, ExternalLink, LocateFixed, MapPin, Navigation, Search } from 'lucide-react';
import type { MapPlace } from '../lib/types';

function makeMarkerIcon(active = false) {
  return L.divIcon({
    className: 'sarvagya-map-pin',
    html: `<span style="display:block;width:${active ? 18 : 14}px;height:${active ? 18 : 14}px;border-radius:9999px;background:${active ? '#C9A461' : '#141416'};border:2.5px solid ${active ? '#141416' : '#C9A461'};box-shadow:0 2px 8px rgba(0,0,0,0.45);"></span>`,
    iconSize: [active ? 18 : 14, active ? 18 : 14],
    iconAnchor: [active ? 9 : 7, active ? 9 : 7],
  });
}

function makeUserIcon() {
  return L.divIcon({
    className: 'sarvagya-user-pin',
    html: `<span style="display:block;width:14px;height:14px;border-radius:9999px;background:#2563EB;border:2.5px solid #FFFFFF;box-shadow:0 0 0 5px rgba(37,99,235,0.28);"></span>`,
    iconSize: [14, 14],
    iconAnchor: [7, 7],
  });
}

export function MapsView({
  initialQuery = '',
  compact = false,
  onExpandMaps,
}: {
  initialQuery?: string;
  compact?: boolean;
  onExpandMaps?: (query: string) => void;
}) {
  const mapElRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const routeLayerRef = useRef<L.Polyline | null>(null);
  const userMarkerRef = useRef<L.Marker | null>(null);

  const [searchText, setSearchText] = useState(initialQuery);
  const [places, setPlaces] = useState<MapPlace[]>([]);
  const [selected, setSelected] = useState<MapPlace | null>(null);
  const [userCoords, setUserCoords] = useState<{ lat: number; lon: number } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [geoMessage, setGeoMessage] = useState<string | null>(null);
  const [geoBlockedIframe, setGeoBlockedIframe] = useState(false);
  const [routeSummary, setRouteSummary] = useState<{ km: string; min: number } | null>(null);

  // Initialize Leaflet map once
  useEffect(() => {
    if (!mapElRef.current || mapRef.current) return;
    const map = L.map(mapElRef.current, {
      center: [23.0225, 72.5714], // Neutral starting center until user searches or shares location
      zoom: compact ? 11 : 5,
      zoomControl: true,
    });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors',
    }).addTo(map);
    markersLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      markersLayerRef.current = null;
      routeLayerRef.current = null;
      userMarkerRef.current = null;
    };
  }, [compact]);

  async function runPlaceSearch(rawQ: string, near?: { lat: number; lon: number }) {
    const clean = rawQ.trim();
    if (!clean) return;
    setLoading(true);
    setError(null);
    setRouteSummary(null);
    if (routeLayerRef.current && mapRef.current) {
      mapRef.current.removeLayer(routeLayerRef.current);
      routeLayerRef.current = null;
    }

    try {
      const params = new URLSearchParams({ q: clean });
      if (near) {
        params.set('lat', String(near.lat));
        params.set('lon', String(near.lon));
      }
      const res = await fetch(`/api/maps/search?${params.toString()}`);
      const data = (await res.json()) as { places?: MapPlace[]; error?: string };
      if (!res.ok || data.error) {
        setError(data.error || 'Map search failed.');
        setPlaces([]);
      } else {
        const list = data.places ?? [];
        setPlaces(list);
        setSelected(list[0] ?? null);
        if (list.length === 0) setError('No places found for that query.');
      }
    } catch {
      setError('Could not reach OpenStreetMap search service.');
    } finally {
      setLoading(false);
    }
  }

  // Trigger initial submit-only search when query arrives
  useEffect(() => {
    if (initialQuery.trim()) {
      setSearchText(initialQuery);
      runPlaceSearch(initialQuery);
    }
  }, [initialQuery]);

  // Render markers and fit bounds whenever places or selected changes
  useEffect(() => {
    const map = mapRef.current;
    const layer = markersLayerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();
    if (places.length === 0) return;

    const bounds: Array<[number, number]> = [];
    for (const p of places) {
      bounds.push([p.lat, p.lon]);
      const isActive = selected?.id === p.id;
      const m = L.marker([p.lat, p.lon], { icon: makeMarkerIcon(isActive) })
        .addTo(layer)
        .on('click', () => setSelected(p));
      m.bindTooltip(p.name, { direction: 'top', offset: [0, -10] });
    }

    if (selected) {
      map.setView([selected.lat, selected.lon], Math.max(map.getZoom(), compact ? 13 : 13), {
        animate: true,
      });
    } else if (bounds.length === 1) {
      map.setView(bounds[0], 13);
    } else {
      map.fitBounds(bounds, { padding: [36, 36], maxZoom: 14 });
    }
  }, [places, selected, compact]);

  function handleLocateMe(searchNearbyTerm?: string) {
    setGeoMessage(null);
    setGeoBlockedIframe(false);
    if (!window.isSecureContext) {
      setGeoMessage('Location requires HTTPS (secure context).');
      return;
    }
    if (!navigator.geolocation) {
      setGeoMessage('Geolocation is not supported in this browser.');
      return;
    }

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const coords = { lat: pos.coords.latitude, lon: pos.coords.longitude };
        setUserCoords(coords);
        if (mapRef.current) {
          if (userMarkerRef.current) mapRef.current.removeLayer(userMarkerRef.current);
          userMarkerRef.current = L.marker([coords.lat, coords.lon], { icon: makeUserIcon() })
            .addTo(mapRef.current)
            .bindTooltip('Your location');
          mapRef.current.setView([coords.lat, coords.lon], 14);
        }
        if (searchNearbyTerm) {
          setSearchText(searchNearbyTerm);
          await runPlaceSearch(searchNearbyTerm, coords);
        } else {
          try {
            const rev = await fetch(`/api/maps/reverse?lat=${coords.lat}&lon=${coords.lon}`);
            const data = (await rev.json()) as { place?: MapPlace | null };
            if (data.place) setSelected(data.place);
          } catch {
            // reverse lookup optional
          }
        }
      },
      (err) => {
        const inIframe = window.self !== window.top;
        if (err.code === err.PERMISSION_DENIED) {
          if (inIframe || /permissions policy/i.test(err.message)) {
            setGeoBlockedIframe(true);
            setGeoMessage('Location access is blocked inside this embedded frame.');
          } else {
            setGeoMessage('Location permission denied. Allow location in your browser settings.');
          }
        } else {
          setGeoMessage('Unable to determine your current location.');
        }
      },
      { timeout: 8000, enableHighAccuracy: false },
    );
  }

  async function handleDirections(dest: MapPlace) {
    setGeoMessage(null);
    const drawRoute = async (origin: { lat: number; lon: number }) => {
      try {
        const res = await fetch(
          `/api/maps/directions?fromLat=${origin.lat}&fromLon=${origin.lon}&toLat=${dest.lat}&toLon=${dest.lon}`,
        );
        const data = (await res.json()) as {
          coordinates?: Array<[number, number]>;
          distanceMeters?: number;
          durationSeconds?: number;
          error?: string;
        };
        if (!res.ok || data.error || !data.coordinates?.length) {
          setGeoMessage(data.error || 'Could not calculate route preview.');
          return;
        }
        const map = mapRef.current;
        if (map) {
          if (routeLayerRef.current) map.removeLayer(routeLayerRef.current);
          routeLayerRef.current = L.polyline(data.coordinates, {
            color: '#C9A461',
            weight: 4,
            opacity: 0.9,
          }).addTo(map);
          map.fitBounds(routeLayerRef.current.getBounds(), { padding: [40, 40] });
        }
        setRouteSummary({
          km: ((data.distanceMeters ?? 0) / 1000).toFixed(1),
          min: Math.max(1, Math.round((data.durationSeconds ?? 0) / 60)),
        });
      } catch {
        setGeoMessage('Routing service unreachable right now.');
      }
    };

    if (userCoords) {
      await drawRoute(userCoords);
    } else {
      handleLocateMe();
      setGeoMessage('Enable your location first, then click Directions again.');
    }
  }

  if (compact) {
    return (
      <section className="mb-6 border border-[#E5E2DC] dark:border-[#242428] overflow-hidden">
        <div ref={mapElRef} className="w-full h-[220px] z-0" />
        <div className="px-4 py-3 bg-white dark:bg-[#111113] flex items-center justify-between gap-3 text-[13px]">
          <div className="min-w-0 truncate">
            <span className="font-medium text-[#141416] dark:text-[#EDEDEF]">
              {selected?.name || initialQuery}
            </span>
            {selected?.displayName && (
              <span className="ml-2 text-[#7A766E] dark:text-[#7E7D86]">{selected.displayName}</span>
            )}
          </div>
          {onExpandMaps && (
            <button
              type="button"
              onClick={() => onExpandMaps(searchText || initialQuery)}
              className="shrink-0 text-[#9A7432] dark:text-[#C9A461] hover:underline cursor-pointer"
            >
              Open Maps
            </button>
          )}
        </div>
      </section>
    );
  }

  return (
    <div className="py-4 space-y-5 animate-fade-up">
      {/* Submit-only Nominatim Search Bar (NO autocomplete requests) */}
      <div className="flex flex-col sm:flex-row gap-2.5">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            runPlaceSearch(searchText, userCoords ?? undefined);
          }}
          className="flex-1 flex items-center gap-2 px-4 py-2.5 bg-white dark:bg-[#111113] border border-[#DFDBD2] dark:border-[#26262B] focus-within:border-[#9A7432] dark:focus-within:border-[#C9A461]"
        >
          <Search className="w-4 h-4 text-[#8E8A82] shrink-0" />
          <input
            type="text"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Search a place, landmark, or address (press Enter)…"
            aria-label="Search places on map"
            className="flex-1 bg-transparent text-[14.5px] text-[#141416] dark:text-[#EDEDEF] placeholder:text-[#8E8A82] focus:outline-none"
          />
          <button
            type="submit"
            disabled={loading}
            className="text-[13px] font-medium text-[#9A7432] dark:text-[#C9A461] cursor-pointer"
          >
            {loading ? 'Searching…' : 'Search'}
          </button>
        </form>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => handleLocateMe()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-[13px] border border-[#DFDBD2] dark:border-[#26262B] text-[#141416] dark:text-[#EDEDEF] hover:border-[#9A7432] dark:hover:border-[#C9A461] cursor-pointer"
          >
            <LocateFixed className="w-3.5 h-3.5" /> My location
          </button>
          <button
            type="button"
            onClick={() => handleLocateMe('cafe')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-[13px] border border-[#DFDBD2] dark:border-[#26262B] text-[#141416] dark:text-[#EDEDEF] hover:border-[#9A7432] dark:hover:border-[#C9A461] cursor-pointer"
          >
            <Compass className="w-3.5 h-3.5" /> Near me
          </button>
        </div>
      </div>

      {geoMessage && (
        <div className="text-[13px] text-[#9A7432] dark:text-[#C9A461] flex flex-wrap items-center gap-3">
          <span>{geoMessage}</span>
          {geoBlockedIframe && (
            <a
              href={window.location.href}
              target="_blank"
              rel="noopener noreferrer"
              className="underline underline-offset-4 font-medium"
            >
              Open in new tab
            </a>
          )}
        </div>
      )}

      {error && <p className="text-[13.5px] text-[#6A6760] dark:text-[#8E8D96]">{error}</p>}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-8 border border-[#E5E2DC] dark:border-[#242428] overflow-hidden">
          <div ref={mapElRef} className="w-full h-[460px] z-0" />
        </div>

        <div className="lg:col-span-4 space-y-4">
          {selected ? (
            <div className="pb-5 border-b border-[#E5E2DC] dark:border-[#242428] space-y-2.5">
              <p className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-[0.14em] text-[#9A7432] dark:text-[#C9A461]">
                <MapPin className="w-3.5 h-3.5" /> Selected place
              </p>
              <h2 className="font-serif text-[22px] text-[#141416] dark:text-[#EDEDEF] leading-snug">
                {selected.name}
              </h2>
              <p className="text-[13.5px] leading-relaxed text-[#5C5A55] dark:text-[#9E9DA3]">
                {selected.displayName}
              </p>
              <p className="font-mono text-[11.5px] text-[#8E8A82]">
                {selected.lat.toFixed(5)}, {selected.lon.toFixed(5)}
              </p>
              {routeSummary && (
                <p className="text-[13px] text-[#9A7432] dark:text-[#C9A461] font-medium">
                  Estimated route: {routeSummary.km} km · ~{routeSummary.min} min driving
                </p>
              )}
              <div className="pt-2 flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={() => handleDirections(selected)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-[13px] font-medium bg-[#141416] dark:bg-[#EDEDEF] text-[#FAF9F6] dark:text-[#0A0A0B] hover:bg-[#9A7432] dark:hover:bg-[#C9A461] cursor-pointer"
                >
                  <Navigation className="w-3.5 h-3.5" /> Directions
                </button>
                <a
                  href={`https://www.openstreetmap.org/directions?to=${selected.lat}%2C${selected.lon}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-[13px] border border-[#DFDBD2] dark:border-[#2A2A30] text-[#141416] dark:text-[#EDEDEF]"
                >
                  OpenStreetMap <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>
          ) : (
            <p className="text-[13.5px] text-[#7A766E] dark:text-[#7E7D86]">
              Submit a place query or click <strong>My location</strong> to explore OpenStreetMap.
              Requests are limited to 1 per second via Nominatim.
            </p>
          )}

          {places.length > 0 && (
            <ul className="divide-y divide-[#ECE9E1] dark:divide-[#1D1D21] max-h-[280px] overflow-y-auto">
              {places.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => setSelected(p)}
                    className={`w-full text-left py-2.5 px-2 transition-colors cursor-pointer ${
                      selected?.id === p.id
                        ? 'bg-[#9A7432]/[0.08] dark:bg-[#C9A461]/[0.1]'
                        : 'hover:bg-[#F3F1EC] dark:hover:bg-[#17171A]'
                    }`}
                  >
                    <p className="text-[14px] font-medium text-[#141416] dark:text-[#EDEDEF] truncate">
                      {p.name}
                    </p>
                    <p className="text-[12px] text-[#7A766E] dark:text-[#7E7D86] truncate">
                      {p.displayName}
                    </p>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <p className="text-[11.5px] text-[#8E8A82] dark:text-[#6E6D75]">
        Map tiles and geocoding © OpenStreetMap contributors (Nominatim, submit-only, max 1 req/sec).
        Routes powered by OSRM.
      </p>
    </div>
  );
}
