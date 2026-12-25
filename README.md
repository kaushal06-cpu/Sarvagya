# Sarvagya

Sarvagya is a quiet, editorial web search engine with live web retrieval (**Tavily**), multilingual query understanding and cited streamed AI Overviews (**Google Gemini** via `@google/genai`), browser-local search history, system-aware dark mode, and SQLite-backed persistence.

## Features

- **Live Web Search (Tavily)**: Real-time web, image, video, and news search via `POST https://api.tavily.com/search`. No mock or sample results.
- **Any Language, Script, or Style**: Accepts English, Hindi, Gujarati, Hinglish, romanized text, mixed scripts, and typos with zero language selectors. Gemini rewrites intent into 1–3 search queries while always keeping the original query, and replies in the user's own language and style.
- **Grounded, Streamed AI Overview**: Server-side `@google/genai` (`ai.interactions.create` with `store: false`) streams concise answers with clickable numbered citations `[1]`, `[2]`, follow-up questions, copy button, feedback buttons, and retry handling. Untrusted web excerpts are wrapped inside `<sources>` boundaries to resist prompt injection.
- **Browser-Local History**: Works without signing in. Recent searches appear under the search box, and the History page groups entries by date with search filtering, single-item delete, clear all, and a pause toggle.
- **Optional Local Crawler Index**: The existing SSRF-safe crawler remains available only as an opt-in secondary source (`SARVAGYA_ENABLE_LOCAL_INDEX="true"`).
- **Editorial UI & Dark Mode**: Distinctive serif headings (`Fraunces`), clean body sans (`DM Sans`), warm gold accent, zero-flash system-aware dark mode (`#0A0A0B`) with manual toggle.
- **Security & Reliability Fixes**:
  - SQLite (`node:sqlite` WAL mode) replaces whole-file JSON rewrites.
  - Persistent `HttpOnly` cookie sessions survive page refreshes and server restarts.
  - Admin access strictly requires `SARVAGYA_ADMIN_PASSCODE` from the server environment (no first-visitor claim).
  - Never builds autocomplete suggestions from other users' query logs.
  - Relevance filter rejects single common-word noise on multi-word queries.
  - Rate limiting and CSRF protection on API endpoints.
  - Resolved npm `ERESOLVE` conflict between `esbuild` and `vite`.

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

Search queries are sent to **Tavily** to retrieve live web results, images, videos, and news, and to **Google (Gemini API)** from the server for query understanding and AI Overviews. If the server uses a **free-tier Gemini API key**, Google may retain and use submitted data to improve its services under Google's Gemini API terms. Search history stays locally inside the user's browser `localStorage`.

## Architecture Notes

- `/server.ts` — Express server mounting Vite dev middleware (or static `dist/` in prod), SSE streaming endpoint (`/api/search/stream`), rate limiter, CSRF checks, and cookie session auth.
- `/server/db.ts` — SQLite store (WAL mode) for cache, anonymized aggregate metrics, sessions, users, feedback, takedowns, and optional local crawler state.
- `/server/tavily.ts` — Live Tavily API client for web, images, videos, and news.
- `/server/gemini.ts` — Server-only `@google/genai` client for multilingual query rewriting and streamed cited AI Overviews.
- `/src/components/LogoConcepts.tsx` — Three custom hand-refined SVG wordmark & monogram concepts pending final selection.
- `/docker-stack/` — Reference blueprint for scaling later with OpenSearch, PostgreSQL, Redis, FastAPI, and Scrapy.

## Known Limitations

- Live web, image, video, and news results require `TAVILY_API_KEY`. When missing, Sarvagya shows an honest configuration message rather than fake fallback results.
- Admin login is intentionally locked until `SARVAGYA_ADMIN_PASSCODE` is set.
- `node:sqlite` prints a harmless experimental Node.js runtime warning on Node 22.
