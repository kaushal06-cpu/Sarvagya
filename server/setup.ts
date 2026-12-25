import { getGeminiModel } from './gemini';
import type { SetupServiceStatus } from '../src/lib/types';

function checkKeyFormat(name: string, value: string | undefined): 'ok' | 'missing' | 'invalid' {
  const trimmed = value?.trim() || '';
  if (!trimmed) return 'missing';
  if (trimmed.length < 10 || /your[-_ ]?api[-_ ]?key|replace[-_ ]?me|placeholder/i.test(trimmed)) {
    return 'invalid';
  }
  if (name === 'TAVILY_API_KEY' && !trimmed.startsWith('tvly-') && trimmed.length < 20) {
    return 'invalid';
  }
  if (name === 'YOUTUBE_API_KEY' && trimmed.length < 25) {
    return 'invalid';
  }
  return 'ok';
}

export function getSetupStatuses(): SetupServiceStatus[] {
  const geminiStatus = checkKeyFormat('GEMINI_API_KEY', process.env.GEMINI_API_KEY);
  const tavilyStatus = checkKeyFormat('TAVILY_API_KEY', process.env.TAVILY_API_KEY);
  const youtubeStatus = checkKeyFormat('YOUTUBE_API_KEY', process.env.YOUTUBE_API_KEY);
  const adminRaw = process.env.SARVAGYA_ADMIN_PASSCODE?.trim() || '';
  const adminStatus: 'ok' | 'missing' | 'invalid' = !adminRaw
    ? 'missing'
    : adminRaw.length < 6
      ? 'invalid'
      : 'ok';

  return [
    {
      id: 'gemini',
      name: 'Google Gemini API',
      envVar: 'GEMINI_API_KEY',
      required: true,
      status: geminiStatus,
      message:
        geminiStatus === 'ok'
          ? 'Configured on server for AI Overviews, query understanding, AI Mode, mic transcription, image search, and translation.'
          : geminiStatus === 'missing'
            ? 'Missing. Add GEMINI_API_KEY to your server environment or Secrets.'
            : 'Value looks invalid or placeholder. Replace GEMINI_API_KEY with a valid key.',
      detail: `Model: ${getGeminiModel()}`,
    },
    {
      id: 'tavily',
      name: 'Tavily Live Search',
      envVar: 'TAVILY_API_KEY',
      required: true,
      status: tavilyStatus,
      message:
        tavilyStatus === 'ok'
          ? 'Configured on server for live web, image, and news results (1 query by default to save credits).'
          : tavilyStatus === 'missing'
            ? 'Missing. Add TAVILY_API_KEY to enable live web, image, and news search.'
            : 'Value looks invalid (expected a key starting with tvly-). Verify TAVILY_API_KEY.',
    },
    {
      id: 'youtube',
      name: 'YouTube Data API v3',
      envVar: 'YOUTUBE_API_KEY',
      required: false,
      status: youtubeStatus,
      message:
        youtubeStatus === 'ok'
          ? 'Configured on server for Videos tab with thumbnails, durations, channels, dates, and cached in-app player.'
          : youtubeStatus === 'missing'
            ? 'Missing. Add YOUTUBE_API_KEY to enable live YouTube video search in the Videos tab.'
            : 'Value looks too short or invalid. Verify YOUTUBE_API_KEY.',
    },
    {
      id: 'admin',
      name: 'Admin Console Passcode',
      envVar: 'SARVAGYA_ADMIN_PASSCODE',
      required: false,
      status: adminStatus,
      message:
        adminStatus === 'ok'
          ? 'Configured. Admin Console is protected by your environment passcode.'
          : adminStatus === 'missing'
            ? 'Missing. Admin Console stays locked until SARVAGYA_ADMIN_PASSCODE is set.'
            : 'Passcode is too short (use at least 6 characters, 12+ recommended).',
    },
    {
      id: 'open-meteo',
      name: 'Open-Meteo Weather',
      envVar: 'No key required',
      required: false,
      status: 'keyless',
      message: 'Ready. Provides live weather forecasts and geocoding for city time lookups.',
    },
    {
      id: 'frankfurter',
      name: 'Frankfurter Currency',
      envVar: 'No key required',
      required: false,
      status: 'keyless',
      message: 'Ready. Provides live ECB-referenced currency conversion rates.',
    },
    {
      id: 'nominatim',
      name: 'OpenStreetMap & Nominatim',
      envVar: 'NOMINATIM_CONTACT_EMAIL (optional)',
      required: false,
      status: 'keyless',
      message: 'Ready. Rate-limited to max 1 request/sec on submit only, with OSM attribution.',
    },
  ];
}

export function logStartupKeySummary(): void {
  const statuses = getSetupStatuses();
  const lines = statuses
    .filter((s) => s.status !== 'keyless')
    .map((s) => `${s.envVar}=${s.status.toUpperCase()}`);
  console.log(`[Sarvagya startup] ${lines.join(' | ')} | GEMINI_MODEL=${getGeminiModel()}`);
}
