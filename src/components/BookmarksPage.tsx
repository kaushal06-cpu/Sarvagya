import { useMemo, useState } from 'react';
import { ArrowUpRight, Bookmark, Trash2, X } from 'lucide-react';
import { clearBookmarks, loadBookmarks, removeBookmark } from '../lib/bookmarks';
import type { BookmarkEntry } from '../lib/types';

export function BookmarksPage() {
  const [items, setItems] = useState<BookmarkEntry[]>(() => loadBookmarks());
  const [filter, setFilter] = useState('');

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (i) => i.title.toLowerCase().includes(q) || i.domain.toLowerCase().includes(q),
    );
  }, [items, filter]);

  return (
    <main className="mx-auto max-w-3xl px-4 sm:px-6 py-12 sm:py-16 animate-fade-up">
      <div className="flex flex-wrap items-end justify-between gap-4 pb-8 border-b border-[#E5E2DC] dark:border-[#242428]">
        <div>
          <p className="text-[11px] uppercase tracking-[0.18em] text-[#9A7432] dark:text-[#C9A461] font-medium mb-2">
            Saved on this device
          </p>
          <h1 className="font-serif text-3xl sm:text-4xl font-normal tracking-[-0.02em] text-[#141416] dark:text-[#EDEDEF]">
            Bookmarks
          </h1>
        </div>
        {items.length > 0 && (
          <button
            type="button"
            onClick={() => setItems(clearBookmarks())}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-[13px] border border-[#DFDBD2] dark:border-[#2A2A30] text-[#5C5A55] dark:text-[#9E9DA3] hover:text-[#141416] dark:hover:text-[#EDEDEF] cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" /> Clear all
          </button>
        )}
      </div>

      {items.length > 0 && (
        <div className="mt-6 border-b border-[#DFDBD2] dark:border-[#26262B] pb-2">
          <input
            type="text"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter saved bookmarks…"
            className="w-full bg-transparent text-[14.5px] text-[#141416] dark:text-[#EDEDEF] placeholder:text-[#8E8A82] focus:outline-none"
          />
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="py-16 text-center">
          <Bookmark className="w-6 h-6 mx-auto text-[#B5B0A6] dark:text-[#44444C] mb-3" strokeWidth={1.5} />
          <p className="font-serif text-[20px] text-[#141416] dark:text-[#EDEDEF]">
            No bookmarks saved yet
          </p>
          <p className="mt-1.5 text-[14px] text-[#6A6760] dark:text-[#8E8D96]">
            Use the bookmark icon on any search result to keep it here locally.
          </p>
        </div>
      ) : (
        <ul className="mt-6 divide-y divide-[#ECE9E1] dark:divide-[#1D1D21]">
          {filtered.map((item) => (
            <li key={item.id} className="py-4 flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="text-[12px] text-[#7A766E] dark:text-[#7E7D86]">{item.domain}</p>
                <a
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-start gap-1 font-serif text-[19px] text-[#141416] dark:text-[#EDEDEF] hover:text-[#9A7432] dark:hover:text-[#C9A461]"
                >
                  <span>{item.title}</span>
                  <ArrowUpRight className="w-3.5 h-3.5 mt-1.5 shrink-0 opacity-60" />
                </a>
                {item.snippet && (
                  <p className="mt-1 text-[13.5px] text-[#5C5A55] dark:text-[#9E9DA3] line-clamp-2">
                    {item.snippet}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setItems(removeBookmark(item.id))}
                aria-label={`Remove bookmark ${item.title}`}
                className="p-1.5 text-[#8E8A82] hover:text-[#141416] dark:hover:text-[#EDEDEF] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
