import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';

const STORAGE_KEY = 'showHelp';

const HelpContext = createContext<{ shown: boolean; toggle: () => void }>({ shown: false, toggle: () => {} });

/** Whether help text is showing. Hidden by default; the choice is remembered in this browser. */
export function HelpProvider({ children }: { children: ReactNode }) {
  const [shown, setShown] = useState(() => {
    try {
      return localStorage.getItem(STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, shown ? '1' : '0');
    } catch {
      // Storage may be unavailable (private mode); help still toggles for this visit.
    }
  }, [shown]);
  const toggle = useCallback(() => setShown((s) => !s), []);
  return <HelpContext.Provider value={{ shown, toggle }}>{children}</HelpContext.Provider>;
}

export const useHelp = () => useContext(HelpContext);

/** The round "?" button that shows and hides every Help block. */
export function HelpToggle({ className = '' }: { className?: string }) {
  const { shown, toggle } = useHelp();
  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={shown}
      aria-label={shown ? 'Hide help' : 'Show help'}
      title={shown ? 'Hide help' : 'Show help'}
      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-sm font-semibold transition ${
        shown ? 'border-accent bg-accent text-white' : 'border-edge text-stone-400 hover:bg-raised hover:text-stone-100'
      } ${className}`}
    >
      ?
    </button>
  );
}

/**
 * Muted text that explains what a page or section does. Hidden until help is turned on,
 * then it slides open (the grid row animates from 0fr to 1fr, so no fixed height is needed).
 * `className` styles the text itself, margins included, so collapsed help takes no space.
 */
export function Help({ children, className = '' }: { children: ReactNode; className?: string }) {
  const { shown } = useHelp();
  // Defaults that a className can override (two font sizes or colors in one class list would clash).
  const size = /(^|\s)text-(xs|sm|base|\[)/.test(className) ? '' : 'text-sm';
  const color = /(^|\s)text-(stone|amber|white)/.test(className) ? '' : 'text-stone-400';
  return (
    <div
      aria-hidden={!shown}
      inert={!shown}
      className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none ${
        shown ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
      }`}
    >
      <div className="min-h-0 overflow-hidden">
        <div className={`max-w-3xl leading-relaxed ${size} ${color} ${className}`}>{children}</div>
      </div>
    </div>
  );
}
