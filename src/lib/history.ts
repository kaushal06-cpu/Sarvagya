import type { LocalHistoryEntry, SearchTab } from './types';

const HISTORY_KEY = 'sarvagya_history_v2';
const PAUSED_KEY = 'sarvagya_history_paused';
const MAX_ENTRIES = 250;

export function isHistoryPaused(): boolean {
  try {
    return window.localStorage.getItem(PAUSED_KEY) === '1';
  } catch {
    return false;
  }
}

export function setHistoryPaused(paused: boolean): void {
  try {
    window.localStorage.setItem(PAUSED_KEY, paused ? '1' : '0');
  } catch {
    // ignore storage errors
  }
}

export function loadLocalHistory(): LocalHistoryEntry[] {
  try {
    const raw = window.localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (e): e is LocalHistoryEntry =>
        e && typeof e.id === 'string' && typeof e.query === 'string' && typeof e.timestamp === 'string',
    );
  } catch {
    return [];
  }
}

function saveLocalHistory(entries: LocalHistoryEntry[]): void {
  try {
    window.localStorage.setItem(HISTORY_KEY, JSON.stringify(entries.slice(0, MAX_ENTRIES)));
  } catch {
    // ignore quota errors
  }
}

export function addLocalHistory(query: string, tab: SearchTab): LocalHistoryEntry[] {
  const clean = query.trim();
  if (!clean || isHistoryPaused()) return loadLocalHistory();

  const existing = loadLocalHistory();
  const deduped = existing.filter(
    (e) => !(e.query.toLowerCase() === clean.toLowerCase() && e.tab === tab),
  );
  const next: LocalHistoryEntry[] = [
    {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      query: clean,
      tab,
      timestamp: new Date().toISOString(),
    },
    ...deduped,
  ].slice(0, MAX_ENTRIES);

  saveLocalHistory(next);
  return next;
}

export function deleteLocalHistoryItem(id: string): LocalHistoryEntry[] {
  const next = loadLocalHistory().filter((e) => e.id !== id);
  saveLocalHistory(next);
  return next;
}

export function clearAllLocalHistory(): LocalHistoryEntry[] {
  saveLocalHistory([]);
  return [];
}

export function groupHistoryByDate(
  entries: LocalHistoryEntry[],
  now = new Date(),
): Array<{ label: string; items: LocalHistoryEntry[] }> {
  const groups = new Map<string, LocalHistoryEntry[]>();
  const todayStr = now.toDateString();
  const yesterday = new Date(now.getTime() - 86400000).toDateString();

  for (const entry of entries) {
    const dt = new Date(entry.timestamp);
    if (Number.isNaN(dt.getTime())) continue;
    const ds = dt.toDateString();
    let label: string;
    if (ds === todayStr) {
      label = 'Today';
    } else if (ds === yesterday) {
      label = 'Yesterday';
    } else {
      label = new Intl.DateTimeFormat(undefined, {
        weekday: 'long',
        month: 'long',
        day: 'numeric',
        year: dt.getFullYear() === now.getFullYear() ? undefined : 'numeric',
      }).format(dt);
    }

    const bucket = groups.get(label) ?? [];
    bucket.push(entry);
    groups.set(label, bucket);
  }

  return Array.from(groups.entries()).map(([label, items]) => ({ label, items }));
}
