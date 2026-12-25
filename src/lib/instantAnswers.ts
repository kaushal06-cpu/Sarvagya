export type InstantWidgetIntent =
  | { kind: 'clock'; city?: string; timeZone?: string }
  | { kind: 'weather'; city?: string }
  | { kind: 'currency'; amount: number; from: string; to: string }
  | { kind: 'dictionary'; word: string }
  | { kind: 'translate'; text: string; targetLang: string }
  | { kind: 'timer'; seconds: number }
  | { kind: 'stopwatch' }
  | null;

const KNOWN_CITY_TIMEZONES: Record<string, string> = {
  india: 'Asia/Kolkata',
  ist: 'Asia/Kolkata',
  ahmedabad: 'Asia/Kolkata',
  gandhinagar: 'Asia/Kolkata',
  surat: 'Asia/Kolkata',
  vadodara: 'Asia/Kolkata',
  rajkot: 'Asia/Kolkata',
  mumbai: 'Asia/Kolkata',
  bombay: 'Asia/Kolkata',
  delhi: 'Asia/Kolkata',
  'new delhi': 'Asia/Kolkata',
  bengaluru: 'Asia/Kolkata',
  bangalore: 'Asia/Kolkata',
  hyderabad: 'Asia/Kolkata',
  chennai: 'Asia/Kolkata',
  kolkata: 'Asia/Kolkata',
  pune: 'Asia/Kolkata',
  jaipur: 'Asia/Kolkata',
  london: 'Europe/London',
  uk: 'Europe/London',
  paris: 'Europe/Paris',
  berlin: 'Europe/Berlin',
  madrid: 'Europe/Madrid',
  rome: 'Europe/Rome',
  amsterdam: 'Europe/Amsterdam',
  zurich: 'Europe/Zurich',
  moscow: 'Europe/Moscow',
  dubai: 'Asia/Dubai',
  'abu dhabi': 'Asia/Dubai',
  doha: 'Asia/Qatar',
  riyadh: 'Asia/Riyadh',
  singapore: 'Asia/Singapore',
  bangkok: 'Asia/Bangkok',
  jakarta: 'Asia/Jakarta',
  tokyo: 'Asia/Tokyo',
  osaka: 'Asia/Tokyo',
  seoul: 'Asia/Seoul',
  beijing: 'Asia/Shanghai',
  shanghai: 'Asia/Shanghai',
  'hong kong': 'Asia/Hong_Kong',
  sydney: 'Australia/Sydney',
  melbourne: 'Australia/Melbourne',
  auckland: 'Pacific/Auckland',
  'new york': 'America/New_York',
  nyc: 'America/New_York',
  toronto: 'America/Toronto',
  chicago: 'America/Chicago',
  dallas: 'America/Chicago',
  denver: 'America/Denver',
  'los angeles': 'America/Los_Angeles',
  la: 'America/Los_Angeles',
  'san francisco': 'America/Los_Angeles',
  sf: 'America/Los_Angeles',
  seattle: 'America/Los_Angeles',
  vancouver: 'America/Vancouver',
  'mexico city': 'America/Mexico_City',
  'sao paulo': 'America/Sao_Paulo',
  cairo: 'Africa/Cairo',
  nairobi: 'Africa/Nairobi',
  johannesburg: 'Africa/Johannesburg',
  utc: 'UTC',
  gmt: 'UTC',
};

export function resolveKnownTimeZone(city: string): string | undefined {
  const key = city.trim().toLowerCase().replace(/[?.!]+$/g, '');
  if (!key) return undefined;
  return KNOWN_CITY_TIMEZONES[key];
}

export function detectInstantWidgetIntent(rawQuery: string): InstantWidgetIntent {
  const q = rawQuery.trim();
  if (!q) return null;

  // 1. Live clock — English & Hinglish ("what time is it", "time in london", "abhi time kya hua hai", "kitne baje hai", "ahmedabad me time")
  if (
    /^(what(?:'s|\s+is)?\s+(?:the\s+)?(?:current\s+)?time(?:\s+is\s+it)?(?:\s+right\s+now|\s+now)?|what\s+time\s+is\s+it(?:\s+right\s+now|\s+now)?|current\s+time|time\s+now|time\??|abhi\s+time\s+kya\s+hua(?:\s+hai)?|time\s+kya\s+hua(?:\s+hai)?|kitne\s+baje(?:\s+hain|\s+hai)?|abhi\s+kitne\s+baje(?:\s+hain|\s+hai)?|samay\s+kya\s+hua(?:\s+hai)?|समय\s+क्या\s+हुआ|અત્યારે\s+કેટલા\s+વાગ્યા)\??$/i.test(
      q,
    )
  ) {
    return { kind: 'clock' };
  }

  const timeInMatch =
    q.match(/^(?:what(?:'s|\s+is)\s+(?:the\s+)?)?(?:current\s+)?time\s+(?:in|at)\s+([a-z\s'-]{2,40})\??$/i) ||
    q.match(/^([a-z\s'-]{2,40})\s+(?:me|mein|m|ka|ki)\s+(?:abhi\s+)?(?:time|samay|kitne\s+baje)(?:\s+kya\s+hua|\s+kya\s+hai|\s+hai)?\??$/i);
  if (timeInMatch) {
    const city = timeInMatch[1].trim();
    return { kind: 'clock', city, timeZone: resolveKnownTimeZone(city) };
  }

  // 2. Stopwatch
  if (/^(start\s+)?stopwatch$/i.test(q)) {
    return { kind: 'stopwatch' };
  }

  // 3. Timer ("timer 5 min", "set timer for 30 sec", "timer 1h 20m", "2 minute timer")
  const timerA = q.match(/^(?:set\s+)?(?:a\s+)?timer(?:\s+for)?\s+(\d+)\s*(h|hr|hrs|hour|hours|m|min|mins|minute|minutes|s|sec|secs|second|seconds)$/i);
  const timerB = q.match(/^(\d+)\s*(h|hr|hrs|hour|hours|m|min|mins|minute|minutes|s|sec|secs|second|seconds)\s+timer$/i);
  const tm = timerA || timerB;
  if (tm) {
    const n = Number(tm[1]);
    const unit = tm[2].toLowerCase();
    const mult = unit.startsWith('h') ? 3600 : unit.startsWith('m') ? 60 : 1;
    const secs = Math.min(86400, Math.max(1, n * mult));
    return { kind: 'timer', seconds: secs };
  }

  // 4. Currency ("100 usd to inr", "eur to usd", "50 gbp in jpy")
  const currMatch = q.match(/^(\d+(?:\.\d+)?)?\s*([a-z]{3})\s+(?:to|in)\s+([a-z]{3})$/i);
  if (currMatch) {
    const amount = currMatch[1] ? Number(currMatch[1]) : 1;
    const from = currMatch[2].toUpperCase();
    const to = currMatch[3].toUpperCase();
    const CODES = new Set([
      'USD','EUR','GBP','INR','JPY','AUD','CAD','CHF','CNY','HKD','NZD','SEK','KRW',
      'SGD','NOK','MXN','ZAR','BRL','TRY','IDR','MYR','PHP','THB','PLN','DKK','CZK',
      'HUF','ILS','AED','SAR',
    ]);
    if (CODES.has(from) && CODES.has(to) && from !== to) {
      return { kind: 'currency', amount, from, to };
    }
  }

  // 5. Weather ("weather", "weather in ahmedabad", "aaj ka mausam", "mumbai ka mausam")
  if (/^(weather|forecast|aaj\s+ka\s+mausam|mausam|havaman)\??$/i.test(q)) {
    return { kind: 'weather' };
  }
  const weatherMatch =
    q.match(/^(?:weather|forecast|temperature)\s+(?:in|at|for)\s+([a-z\s'-]{2,40})\??$/i) ||
    q.match(/^([a-z\s'-]{2,40})\s+(?:ka\s+mausam|me\s+mausam|weather|temperature|havaman)(?:\s+kaisa\s+hai)?\??$/i);
  if (weatherMatch) {
    return { kind: 'weather', city: weatherMatch[1].trim() };
  }

  // 6. Dictionary ("define ephemeral", "meaning of serendipity", "ubiquitous ka matlab")
  const dictMatch =
    q.match(/^(?:define|definition\s+of|meaning\s+of)\s+([a-z'-]{2,32})\??$/i) ||
    q.match(/^([a-z'-]{2,32})\s+(?:ka\s+matlab|meaning)\??$/i);
  if (dictMatch) {
    return { kind: 'dictionary', word: dictMatch[1].trim().toLowerCase() };
  }

  // 7. Translate ("translate good morning to hindi", "translate namaste to spanish")
  const transMatch = q.match(/^translate\s+(.{1,240}?)\s+(?:to|into|in)\s+([a-z]{3,25})$/i);
  if (transMatch) {
    return { kind: 'translate', text: transMatch[1].trim().replace(/^["']|["']$/g, ''), targetLang: transMatch[2].trim() };
  }

  return null;
}
