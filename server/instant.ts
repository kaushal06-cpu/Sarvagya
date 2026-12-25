const WMO_DESCRIPTIONS: Record<number, string> = {
  0: 'Clear sky',
  1: 'Mainly clear',
  2: 'Partly cloudy',
  3: 'Overcast',
  45: 'Fog',
  48: 'Depositing rime fog',
  51: 'Light drizzle',
  53: 'Drizzle',
  55: 'Dense drizzle',
  61: 'Slight rain',
  63: 'Moderate rain',
  65: 'Heavy rain',
  71: 'Slight snow',
  73: 'Moderate snow',
  75: 'Heavy snow',
  80: 'Rain showers',
  81: 'Moderate showers',
  82: 'Violent showers',
  95: 'Thunderstorm',
};

export async function resolveCityGeo(city: string): Promise<{
  name: string;
  country?: string;
  latitude: number;
  longitude: number;
  timezone: string;
} | null> {
  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&format=json`;
  const res = await fetch(url);
  if (!res.ok) return null;
  const json = (await res.json()) as {
    results?: Array<{
      name?: string;
      country?: string;
      latitude?: number;
      longitude?: number;
      timezone?: string;
    }>;
  };
  const first = json.results?.[0];
  if (!first || typeof first.latitude !== 'number' || typeof first.longitude !== 'number') return null;
  return {
    name: first.name || city,
    country: first.country,
    latitude: first.latitude,
    longitude: first.longitude,
    timezone: first.timezone || 'UTC',
  };
}

export async function fetchWeather(city?: string, coords?: { lat: number; lon: number }) {
  let lat = coords?.lat;
  let lon = coords?.lon;
  let placeLabel = city?.trim() || 'Current location';
  let timezone = 'auto';

  if (city?.trim()) {
    const geo = await resolveCityGeo(city.trim());
    if (!geo) {
      throw new Error(`Could not find location "${city}".`);
    }
    lat = geo.latitude;
    lon = geo.longitude;
    placeLabel = geo.country ? `${geo.name}, ${geo.country}` : geo.name;
    timezone = geo.timezone;
  }

  if (typeof lat !== 'number' || typeof lon !== 'number') {
    throw new Error('Specify a city name or allow location access.');
  }

  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
    `&current=temperature_2m,relative_humidity_2m,apparent_temperature,wind_speed_10m,weather_code` +
    `&daily=temperature_2m_max,temperature_2m_min,weather_code&forecast_days=4&timezone=${encodeURIComponent(timezone)}`;

  const res = await fetch(url);
  if (!res.ok) throw new Error(`Weather service returned HTTP ${res.status}.`);
  const data = (await res.json()) as {
    timezone?: string;
    current?: {
      temperature_2m?: number;
      relative_humidity_2m?: number;
      apparent_temperature?: number;
      wind_speed_10m?: number;
      weather_code?: number;
    };
    daily?: {
      time?: string[];
      temperature_2m_max?: number[];
      temperature_2m_min?: number[];
      weather_code?: number[];
    };
  };

  const c = data.current ?? {};
  const code = c.weather_code ?? 0;
  return {
    location: placeLabel,
    timezone: data.timezone || timezone,
    temperatureC: c.temperature_2m ?? null,
    feelsLikeC: c.apparent_temperature ?? null,
    humidity: c.relative_humidity_2m ?? null,
    windKmh: c.wind_speed_10m ?? null,
    condition: WMO_DESCRIPTIONS[code] || 'Clear',
    daily: (data.daily?.time ?? []).slice(0, 4).map((date, i) => ({
      date,
      maxC: data.daily?.temperature_2m_max?.[i] ?? null,
      minC: data.daily?.temperature_2m_min?.[i] ?? null,
      condition: WMO_DESCRIPTIONS[data.daily?.weather_code?.[i] ?? 0] || 'Clear',
    })),
    source: 'Open-Meteo',
  };
}

export async function fetchCurrency(amount: number, from: string, to: string) {
  const safeAmt = Number.isFinite(amount) && amount > 0 ? amount : 1;
  const f = from.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3);
  const t = to.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3);
  const url = `https://api.frankfurter.app/latest?amount=${encodeURIComponent(String(safeAmt))}&from=${f}&to=${t}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Currency pair ${f} → ${t} is unavailable.`);
  const data = (await res.json()) as {
    amount?: number;
    base?: string;
    date?: string;
    rates?: Record<string, number>;
  };
  const converted = data.rates?.[t];
  if (typeof converted !== 'number') throw new Error(`No rate returned for ${f} → ${t}.`);
  return {
    amount: safeAmt,
    from: f,
    to: t,
    converted,
    rate: converted / safeAmt,
    date: data.date,
    source: 'Frankfurter (ECB)',
  };
}

export async function fetchDictionary(word: string) {
  const clean = word.trim().toLowerCase().replace(/[^a-z'-]/g, '').slice(0, 40);
  if (!clean) throw new Error('Enter a valid word.');
  const res = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(clean)}`);
  if (res.status === 404) throw new Error(`No dictionary entry found for "${clean}".`);
  if (!res.ok) throw new Error(`Dictionary returned HTTP ${res.status}.`);
  const entries = (await res.json()) as Array<{
    word?: string;
    phonetic?: string;
    meanings?: Array<{
      partOfSpeech?: string;
      definitions?: Array<{ definition?: string; example?: string }>;
    }>;
  }>;
  const first = entries?.[0];
  if (!first) throw new Error(`No definition found for "${clean}".`);
  return {
    word: first.word || clean,
    phonetic: first.phonetic || '',
    meanings: (first.meanings ?? []).slice(0, 3).map((m) => ({
      partOfSpeech: m.partOfSpeech || '',
      definitions: (m.definitions ?? []).slice(0, 2).map((d) => ({
        definition: d.definition || '',
        example: d.example || '',
      })),
    })),
    source: 'Free Dictionary API',
  };
}
