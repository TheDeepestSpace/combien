import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';

export interface TypeaheadOption {
  id: number;
  label: string;
  meta?: string;
}

interface TypeaheadSelectProps {
  options: TypeaheadOption[];
  value: number | null;
  onChange: (id: number) => void;
  placeholder?: string;
  ariaLabel: string;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  onEnterWithSelection?: () => void;
  className?: string;
  testId?: string;
}

export function TypeaheadSelect({
  options,
  value,
  onChange,
  placeholder = 'Select...',
  ariaLabel,
  inputRef,
  onEnterWithSelection,
  className = '',
  testId,
}: TypeaheadSelectProps) {
  const internalRef = useRef<HTMLInputElement | null>(null);
  const elRef = inputRef ?? internalRef;

  const selectedOption = useMemo(
    () => options.find((o) => o.id === value) ?? null,
    [options, value],
  );

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(selectedOption?.label ?? '');
  const [highlightIdx, setHighlightIdx] = useState(0);

  useEffect(() => {
    if (!open) {
      setQuery(selectedOption?.label ?? '');
    }
  }, [selectedOption, open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    const startsWith = options.filter((o) => o.label.toLowerCase().startsWith(q));
    const contains = options.filter(
      (o) => !o.label.toLowerCase().startsWith(q) && o.label.toLowerCase().includes(q),
    );
    return [...startsWith, ...contains];
  }, [options, query]);

  useEffect(() => {
    setHighlightIdx(0);
  }, [query]);

  function commitOption(opt: TypeaheadOption) {
    onChange(opt.id);
    setQuery(opt.label);
    setOpen(false);
  }

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setHighlightIdx((i) => (filtered.length > 0 ? (i + 1) % filtered.length : 0));
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setOpen(true);
      setHighlightIdx((i) =>
        filtered.length > 0 ? (i - 1 + filtered.length) % filtered.length : 0,
      );
      return;
    }
    if (e.key === 'Escape') {
      setOpen(false);
      setQuery(selectedOption?.label ?? '');
      return;
    }
    if (e.key === 'Tab') {
      if (open && filtered.length > 0) {
        const target = filtered[Math.min(highlightIdx, filtered.length - 1)];
        if (target && query.trim() !== '') {
          commitOption(target);
        } else {
          setOpen(false);
          setQuery(selectedOption?.label ?? '');
        }
      }
      return;
    }
    if (e.key === 'Enter') {
      if (open && filtered.length > 0 && query.trim() !== '') {
        const target = filtered[Math.min(highlightIdx, filtered.length - 1)];
        if (target && target.id !== value) {
          e.preventDefault();
          commitOption(target);
          return;
        }
      }
      setOpen(false);
      if (onEnterWithSelection) {
        e.preventDefault();
        onEnterWithSelection();
      }
    }
  }

  return (
    <div className={`relative ${className}`}>
      <input
        ref={elRef}
        type="text"
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-autocomplete="list"
        data-testid={testId}
        value={query}
        placeholder={placeholder}
        onFocus={(e) => {
          setOpen(true);
          e.currentTarget.select();
        }}
        onBlur={() => {
          // Delay close slightly so mousedown on option fires first
          setTimeout(() => {
            setOpen(false);
            setQuery(selectedOption?.label ?? '');
          }, 120);
        }}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onKeyDown={handleKeyDown}
        className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
      />
      {open && filtered.length > 0 && (
        <ul
          role="listbox"
          className="absolute left-0 z-50 mt-1 max-h-56 w-full min-w-[180px] overflow-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg dark:border-slate-700 dark:bg-slate-900"
        >
          {filtered.slice(0, 30).map((opt, idx) => (
            <li
              key={opt.id}
              role="option"
              aria-selected={opt.id === value}
              onMouseDown={(e) => {
                e.preventDefault();
                commitOption(opt);
              }}
              onMouseEnter={() => setHighlightIdx(idx)}
              className={`flex cursor-pointer items-center justify-between px-3 py-1.5 text-sm ${
                idx === highlightIdx
                  ? 'bg-emerald-50 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200'
                  : 'text-slate-700 dark:text-slate-200'
              }`}
            >
              <span className="truncate font-medium">{opt.label}</span>
              {opt.meta && (
                <span className="ml-2 shrink-0 text-xs text-slate-400 dark:text-slate-500">
                  {opt.meta}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
