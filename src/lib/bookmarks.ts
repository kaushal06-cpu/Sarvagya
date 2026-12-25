import type { BookmarkEntry } from './types';

const BOOKMARKS_KEY = 'sarvagya_bookmarks_v1';
const MAX_BOOKMARKS = 200;

export function loadBookmarks(): BookmarkEntry[] {
  try {
    const raw = window.localStorage.getItem(BOOKMARKS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (b): b is BookmarkEntry =>
        b && typeof b.id === 'string' && typeof b.url === 'string' && typeof b.title === 'string',
    );
  } catch {
    return [];
  }
}

function saveBookmarks(list: BookmarkEntry[]): void {
  try {
    window.localStorage.setItem(BOOKMARKS_KEY, JSON.stringify(list.slice(0, MAX_BOOKMARKS)));
  } catch {
    // ignore storage errors
  }
}

export function isBookmarked(url: string): boolean {
  return loadBookmarks().some((b) => b.url === url);
}

export function toggleBookmark(input: {
  url: string;
  title: string;
  domain: string;
  snippet?: string;
}): { saved: boolean; list: BookmarkEntry[] } {
  const existing = loadBookmarks();
  const idx = existing.findIndex((b) => b.url === input.url);
  if (idx !== -1) {
    const next = existing.filter((b) => b.url !== input.url);
    saveBookmarks(next);
    return { saved: false, list: next };
  }

  const next: BookmarkEntry[] = [
    {
      id: `bm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      url: input.url,
      title: input.title,
      domain: input.domain,
      snippet: input.snippet,
      savedAt: new Date().toISOString(),
    },
    ...existing,
  ].slice(0, MAX_BOOKMARKS);
  saveBookmarks(next);
  return { saved: true, list: next };
}

export function removeBookmark(id: string): BookmarkEntry[] {
  const next = loadBookmarks().filter((b) => b.id !== id);
  saveBookmarks(next);
  return next;
}

export function clearBookmarks(): BookmarkEntry[] {
  saveBookmarks([]);
  return [];
}
