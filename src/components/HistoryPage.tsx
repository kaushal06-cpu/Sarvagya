import { useMemo, useState } from 'react';
import { Clock, Pause, Play, Search, Trash2, X } from 'lucide-react';
import {
  clearAllLocalHistory,
  deleteLocalHistoryItem,
  groupHistoryByDate,
  isHistoryPaused,
  loadLocalHistory,
  setHistoryPaused,
} from '../lib/history';
import type { LocalHistoryEntry, SearchTab } from '../lib/types';

interface HistoryPageProps {
  onSelectQuery: (query: string, tab: SearchTab) => void;
  onHistoryChanged: () => void;
}

export function HistoryPage({ onSelectQuery, onHistoryChanged }: HistoryPageProps) {
  const [entries, setEntries] = useState<LocalHistoryEntry[]>(() => loadLocalHistory());
  const [paused, setPausedState] = useState<boolean>(() => isHistoryPaused());
  const [filterText, setFilterText] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);

  const filtered = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter((e) => e.query.toLowerCase().includes(q));
  }, [entries, filterText]);

  const groups = useMemo(() => groupHistoryByDate(filtered), [filtered]);

  function handleTogglePause() {
    const next = !paused;
    setHistoryPaused(next);
    setPausedState(next);
  }

  function handleDeleteOne(id: string) {
    setEntries(deleteLocalHistoryItem(id));
    onHistoryChanged();
  }

  function handleClearAll() {
    setEntries(clearAllLocalHistory());
    setConfirmClear(false);
    onHistoryChanged();
  }

  return (
    <main className="mx-auto max-w-3xl px-4 sm:px-6 py-10 sm:py-14 animate-fade-up">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-8 border-b border-[#E5E2DC] dark:border-[#242428]">
        <div>
          <p className="text-[11px] uppercase tracking-[0.18em] text-[#9A7432] dark:text-[#C9A461] font-medium mb-2">
            Stored on this device
          </p>
          <h1 className="font-serif text-3xl sm:text-4xl font-normal tracking-[-0.02em] text-[#141416] dark:text-[#EDEDEF]">
            Search history
          </h1>
          <p className="mt-2 text-[14.5px] text-[#5C5A55] dark:text-[#9E9DA3]">
            Saved only inside this browser without requiring an account.
            {paused && ' Recording is currently paused.'}
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={handleTogglePause}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-[13px] border border-[#DFDBD2] dark:border-[#2A2A30] text-[#141416] dark:text-[#EDEDEF] hover:border-[#9A7432] dark:hover:border-[#C9A461] transition-colors cursor-pointer"
          >
            {paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
            {paused ? 'Resume' : 'Pause'}
          </button>

          {entries.length > 0 && !confirmClear && (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-[13px] border border-[#DFDBD2] dark:border-[#2A2A30] text-[#5C5A55] dark:text-[#9E9DA3] hover:text-[#141416] dark:hover:text-[#EDEDEF] hover:border-[#141416] dark:hover:border-[#EDEDEF] transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear all
            </button>
          )}

          {confirmClear && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleClearAll}
                className="px-3.5 py-2 text-[13px] font-medium bg-[#141416] dark:bg-[#EDEDEF] text-[#FAF9F6] dark:text-[#0A0A0B] cursor-pointer"
              >
                Confirm clear
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="px-2 py-2 text-[13px] text-[#6A6760] dark:text-[#8E8D96] cursor-pointer"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>

      {entries.length > 0 && (
        <div className="mt-6 flex items-center gap-2.5 border-b border-[#DFDBD2] dark:border-[#26262B] focus-within:border-[#9A7432] dark:focus-within:border-[#C9A461] pb-2.5 transition-colors">
          <Search className="w-4 h-4 text-[#8E8A82] dark:text-[#6E6D75] shrink-0" />
          <input
            type="text"
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            placeholder="Filter your saved searches…"
            aria-label="Filter saved searches"
            className="flex-1 bg-transparent text-[14.5px] text-[#141416] dark:text-[#EDEDEF] placeholder:text-[#8E8A82] dark:placeholder:text-[#6E6D75] focus:outline-none"
          />
          {filterText && (
            <button
              type="button"
              onClick={() => setFilterText('')}
              aria-label="Clear filter"
              className="text-[#8E8A82] hover:text-[#141416] dark:hover:text-[#EDEDEF] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      )}

      {groups.length === 0 ? (
        <div className="py-16 text-center">
          <Clock className="w-6 h-6 mx-auto text-[#B5B0A6] dark:text-[#44444C] mb-3" strokeWidth={1.5} />
          <p className="font-serif text-[20px] text-[#141416] dark:text-[#EDEDEF]">
            {entries.length === 0 ? 'No searches recorded yet' : 'No matching entries'}
          </p>
          <p className="mt-1.5 text-[14px] text-[#6A6760] dark:text-[#8E8D96]">
            {entries.length === 0
              ? 'Queries you run on Sarvagya will appear here, grouped by date.'
              : 'Try a different filter term.'}
          </p>
        </div>
      ) : (
        <div className="mt-8 space-y-10">
          {groups.map((group) => (
            <section key={group.label}>
              <h2 className="text-[12px] uppercase tracking-[0.14em] text-[#8E8A82] dark:text-[#6E6D75] pb-2 border-b border-[#ECE9E1] dark:border-[#1D1D21]">
                {group.label}
              </h2>
              <ul className="divide-y divide-[#ECE9E1] dark:divide-[#1D1D21]">
                {group.items.map((item) => {
                  const time = new Intl.DateTimeFormat(undefined, {
                    hour: '2-digit',
                    minute: '2-digit',
                  }).format(new Date(item.timestamp));
                  return (
                    <li key={item.id} className="flex items-center justify-between gap-4 py-3.5 group">
                      <button
                        type="button"
                        onClick={() => onSelectQuery(item.query, item.tab)}
                        className="flex-1 min-w-0 text-left flex items-baseline gap-3 cursor-pointer"
                      >
                        <span className="text-[15px] text-[#141416] dark:text-[#EDEDEF] group-hover:text-[#9A7432] dark:group-hover:text-[#C9A461] transition-colors truncate">
                          {item.query}
                        </span>
                        <span className="text-[12px] text-[#8E8A82] dark:text-[#6E6D75] shrink-0 tabular-nums">
                          {item.tab !== 'all' ? `${item.tab} · ` : ''}
                          {time}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteOne(item.id)}
                        aria-label={`Delete ${item.query}`}
                        className="p-1.5 text-[#8E8A82] dark:text-[#6E6D75] hover:text-[#141416] dark:hover:text-[#EDEDEF] opacity-70 hover:opacity-100 transition-opacity cursor-pointer"
                      >
                        <X className="w-4 h-4" strokeWidth={1.6} />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </main>
  );
}
