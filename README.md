# Sarvagya

Sarvagya is a quiet, editorial web search engine with live web retrieval (**Tavily**), YouTube video search (**YouTube Data API v3**), multilingual query understanding and cited streamed AI Overviews (**Google Gemini** via `@google/genai`), **Leaflet + OpenStreetMap** maps, live instant answers, voice and image search, browser-local history and bookmarks, system-aware dark mode, installable PWA support, and SQLite-backed persistence.

## Features

- **Setup Status Page (`?view=setup`)**: Checks server API keys and keyless upstream readiness on startup without ever exposing secret values.
- **Fast Parallel Search & RRF Ranking**: Dispatches the original query to Tavily immediately (1 query by default to save credits), runs Gemini query rewriting in parallel only when helpful (non-ASCII, Hinglish, typos, vague/conversational queries), merges lists with **Reciprocal Rank Fusion (RRF)** plus relevance/freshness/source quality boosts, deduplicates canonical URLs, reports separate `resultsLatencyMs` and `aiLatencyMs`, cancels stale requests, and never caches live/time-sensitive queries.
- **Images & Videos**: Image grid with lazy loading, broken-image handling, and preview modal linking to the source **page**. Video tab powered by **YouTube Data API v3** with thumbnails, durations, channels, dates, views, 1-hour SQLite caching, and an in-app `youtube-nocookie.com` player.
- **Maps (`Leaflet` + `OpenStreetMap`)**: Dedicated Maps tab and compact inline map embed on place searches. Uses Nominatim (submit-only, global 1.1s spacing / max 1 req/sec, no map autocomplete, OSM attribution), custom markers, "My location", "Near me", and OSRM directions.
- **Voice & Image Search**: `MediaRecorder` + server-side Gemini transcription (`gemini-3.5-transcribe`) for any language and Hinglish across modern browsers, with explicit permission-denied, no-mic, insecure-page, and blocked-iframe ("Open in new tab") messages. Plus Gemini multimodal Search by Image.
- **Time & Instant Answers**: Live ticking clock with seconds, date, and IANA timezone (English, Hinglish, Hindi, Gujarati), weather (Open-Meteo), currency (Frankfurter), dictionary (Free Dictionary API), translate (Gemini), calculator, units, timer, and stopwatch.
- **AI Mode & Rich Context**: Multi-turn follow-up chat (`previous_interaction_id`), Knowledge Panel, People also ask, Related searches, Read aloud, Share link, browser-local Bookmarks and History, keyboard shortcuts (`/`, `1–6`, `Esc`, `?`), and installable PWA (`vite-plugin-pwa`).
- **Editorial UI & Dark Mode**: Distinctive serif headings (`Fraunces`), clean body sans (`DM Sans`), warm gold accent, zero-flash system-aware dark mode (`#0A0A0B`) with manual toggle.
- **Security & Reliability**:
  - SQLite (`node:sqlite` WAL mode) stored under `data/` (gitignored).
  - Persistent `HttpOnly` cookie sessions survive page refreshes and server restarts.
  - Admin access strictly requires `SARVAGYA_ADMIN_PASSCODE` from the server environment.
  - Autocomplete uses only browser-local history and curated neutral public terms (never other users' query logs).
  - Rate limiting, CSRF protection, and `Permissions-Policy: camera=(), microphone=(self), geolocation=(self)`.

## Setup

1. Install dependencies:
   ```bash
   npm install
   ```

2. Configure environment variables (copy `.env.example` to `.env` or set in AI Studio Secrets):
   ```env
   GEMINI_API_KEY="your-gemini-api-key"
   GEMINI_MODEL="gemini-helium"
   TAVILY_API_KEY="your-tavily-api-key"
   YOUTUBE_API_KEY="your-youtube-data-api-v3-key"
   NOMINATIM_CONTACT_EMAIL="you@example.org"
   SARVAGYA_ADMIN_PASSCODE="choose-a-strong-passcode"
   SARVAGYA_SESSION_SECRET="choose-a-long-random-secret"
   SARVAGYA_DATA_DIR="./data"
   SARVAGYA_USER_AGENT="SarvagyaBot/2.0 (+https://example.org/bot)"
   SARVAGYA_ENABLE_LOCAL_INDEX="false"
   ```

3. Run in development:
   ```bash
   npm run dev
   ```

4. Build and run for production:
   ```bash
   npm run build
   npm start
   ```

5. Run unit tests:
   ```bash
   npx tsx --test src/lib/sarvagya.test.ts
   ```

## Privacy Disclosure

- Search queries are sent to **Tavily** for live web/image/news retrieval, **YouTube Data API v3** for video search, and **Google (Gemini API)** from the server for query rewriting, streamed AI Overviews, AI Mode chat, translation, audio transcription, TTS, and image search. If the server uses a **free-tier Gemini API key**, Google may retain and use submitted data under Google's Gemini API terms.
- Instant answers and maps contact **Open-Meteo** (weather), **Frankfurter** (currency rates), **Free Dictionary API** (definitions), and **OpenStreetMap Nominatim / OSRM** (geocoding and directions).
- Search history and bookmarks stay locally inside the user's browser `localStorage`.

## Architecture Notes

- `/server.ts` — Express server mounting Vite dev middleware (or static `dist/` in prod), SSE streaming endpoint (`/api/search/stream`), voice/vision/AI Mode/maps/instant proxies, rate limiter, CSRF checks, and cookie session auth.
- `/server/setup.ts` — Startup key health check without exposing secrets.
- `/server/db.ts` — SQLite store (WAL mode) for cache, anonymized aggregate metrics, sessions, users, feedback, takedowns, and optional local crawler state.
- `/server/tavily.ts` — Live Tavily API client (1 query default, `AbortSignal` cancellation).
- `/server/youtube.ts` — Live YouTube Data API v3 client with 1-hour SQLite cache.
- `/server/nominatim.ts` — Rate-limited Nominatim proxy (max 1 req/sec) and OSRM route helper.
- `/server/instant.ts` — Open-Meteo, Frankfurter, and Free Dictionary live integrations.
- `/server/gemini.ts` — Server-only `@google/genai` client (`gemini-helium` for reasoning/chat, `gemini-3.5-transcribe` & `gemini-3.8-flash-lite-tts` on `v1beta`).
- `/src/components/BrandMark.tsx` — Permanent **Folio S** monogram and wordmark paired with matching SVG favicons and PWA icons.
- `/docker-stack/` — Reference blueprint for scaling later with OpenSearch, PostgreSQL, Redis, FastAPI, and Scrapy.

## Known Limitations

- Live web, image, and news results require `TAVILY_API_KEY`; live video search requires `YOUTUBE_API_KEY`. When missing, Sarvagya shows an honest setup notice rather than fake fallback results.
- Admin login is intentionally locked until `SARVAGYA_ADMIN_PASSCODE` is set.
- `node:sqlite` prints a harmless experimental Node.js runtime warning on Node 22.

