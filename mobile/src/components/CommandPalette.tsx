import { useMemo, useState } from 'react';
import { ChevronRight, Search } from 'lucide-react';
import { BottomSheet } from './BottomSheet';
import { AppIcon } from './AppIcon';

export type CommandItem = {
  id: string;
  label: string;
  sub: string;
  category: string;
  icon: string;
  action: () => void;
};

export function CommandPalette({
  open,
  onClose,
  items,
}: {
  open: boolean;
  onClose: () => void;
  items: CommandItem[];
}) {
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items.slice(0, 18);
    return items
      .filter(
        (it) =>
          it.label.toLowerCase().includes(q) ||
          it.sub.toLowerCase().includes(q) ||
          it.category.toLowerCase().includes(q),
      )
      .slice(0, 24);
  }, [items, query]);

  return (
    <BottomSheet open={open} title="Quick Jump" onClose={onClose}>
      <div className="m-search-box">
        <Search size={17} />
        <input
          type="search"
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search apps, actions, invoices, POS, agent…"
        />
      </div>

      <div className="m-flat-list">
        {filtered.map((item) => (
          <button
            key={item.id}
            type="button"
            className="m-flat-row"
            onClick={() => {
              onClose();
              setQuery('');
              item.action();
            }}
          >
            <div className="m-row-icon" style={{ flexShrink: 0 }}>
              <AppIcon name={item.icon} size={17} />
            </div>
            <div className="m-row-main">
              <div className="m-row-title">{item.label}</div>
              <div className="m-row-sub">
                {item.category} · {item.sub}
              </div>
            </div>
            <ChevronRight size={16} color="var(--fg-muted)" />
          </button>
        ))}
        {filtered.length === 0 && (
          <div className="m-empty">
            <p className="m-empty-title">No matching commands</p>
            <span>Try “invoice”, “POS”, “customers”, or “agent”.</span>
          </div>
        )}
      </div>
    </BottomSheet>
  );
}
