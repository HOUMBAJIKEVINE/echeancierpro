import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import * as Dialog from '@radix-ui/react-dialog';
import { CornerDownLeft, Search, X, type LucideIcon } from 'lucide-react';

import { useAuth } from '../auth/AuthContext';
import { menuForRole } from '../layout/menu';
import { cn } from '../lib/cn';

/** Supprime les accents pour une recherche tolérante (é/è/e…). */
function normalize(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/** Entrée de résultats de la recherche rapide. */
interface SearchEntry {
  key: string;
  label: string;
  path: string;
  icon: LucideIcon;
  group: string;
}

/** Props de la recherche rapide. */
interface QuickSearchProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Recherche rapide côté client (Ctrl+K) : liste les sections accessibles
 * au rôle et y navigue. Aucune donnée sensible — les filtres serveur
 * restent dans chaque page.
 */
export default function QuickSearch({ open, onOpenChange }: QuickSearchProps) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const role = user?.role;

  const entries = useMemo<SearchEntry[]>(() => {
    if (!role) return [];
    return menuForRole(role).map((item) => ({
      key: item.key,
      label: item.labelByRole?.[role] || item.label,
      path: item.path,
      icon: item.icon,
      group: 'Sections',
    }));
  }, [role]);

  const results = useMemo(() => {
    if (!query.trim()) return entries;
    const needle = normalize(query);
    return entries.filter((entry) => normalize(entry.label).includes(needle));
  }, [entries, query]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActive(0);
    }
  }, [open]);

  useEffect(() => {
    setActive(0);
  }, [query]);

  function choose(entry: SearchEntry) {
    onOpenChange(false);
    navigate(entry.path);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((i) => Math.min(i + 1, results.length - 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (results[active]) choose(results[active]);
    }
  }

  // Défilement de l'entrée active dans la zone visible.
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const node = list.querySelector('[data-active="true"]');
    node?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-night-900/45" />
        <Dialog.Content
          className="fixed left-1/2 top-[12vh] z-50 w-[calc(100vw-2rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-xl border border-ink-200 bg-surface shadow-2xl focus-visible:outline-none"
          onKeyDown={handleKeyDown}
        >
          <Dialog.Title className="sr-only">Recherche rapide</Dialog.Title>
          <Dialog.Description className="sr-only">
            Rechercher une section de l'application
          </Dialog.Description>

          <div className="flex items-center gap-2.5 border-b border-ink-200 px-4">
            <Search size={16} className="shrink-0 text-ink-400" />
            <input
              ref={inputRef}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Rechercher une section…"
              aria-label="Rechercher une section"
              className="h-12 flex-1 bg-transparent text-sm text-ink-900 placeholder:text-ink-400 focus:outline-none"
              autoComplete="off"
            />
            <kbd className="hidden rounded border border-ink-200 bg-ink-100 px-1.5 py-0.5 text-[10px] font-medium text-ink-500 sm:block">
              Échap
            </kbd>
            <Dialog.Close
              aria-label="Fermer"
              className="rounded p-1 text-ink-400 hover:bg-ink-100 hover:text-ink-900"
            >
              <X size={15} />
            </Dialog.Close>
          </div>

          <div ref={listRef} className="max-h-[50vh] overflow-y-auto p-2">
            {results.length === 0 ? (
              <p className="px-3 py-8 text-center text-sm text-ink-500">
                Aucune section ne correspond à « {query} ».
              </p>
            ) : (
              <ul role="listbox" aria-label="Résultats">
                {results.map((entry, index) => {
                  const Icon = entry.icon;
                  const selected = index === active;
                  return (
                    <li key={entry.key}>
                      <button
                        type="button"
                        role="option"
                        aria-selected={selected}
                        data-active={selected}
                        onMouseEnter={() => setActive(index)}
                        onClick={() => choose(entry)}
                        className={cn(
                          'flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm transition-colors',
                          selected
                            ? 'bg-tint-navy text-ink-950'
                            : 'text-ink-700 hover:bg-ink-100',
                        )}
                      >
                        {Icon ? (
                          <Icon
                            size={16}
                            className={cn(
                              selected ? 'text-brand-600' : 'text-ink-400',
                            )}
                            aria-hidden="true"
                          />
                        ) : null}
                        <span className="flex-1 truncate font-medium">
                          {entry.label}
                        </span>
                        <span className="text-xs text-ink-400">
                          {entry.group}
                        </span>
                        {selected ? (
                          <CornerDownLeft
                            size={14}
                            className="text-ink-400"
                            aria-hidden="true"
                          />
                        ) : null}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
