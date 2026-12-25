// Menu bar of the simulated Arduino IDE (File, Edit, Sketch, Tools, Help) with nested submenus
// and keyboard shortcuts shown like the IDE does. Every item either acts or is disabled with the
// reason in its tooltip.
import { useEffect, useRef, useState } from 'react';

export interface MenuItem {
  label: string;
  shortcut?: string;
  run?(): void;
  disabled?: boolean;
  /** why the item is disabled (shown as tooltip) */
  why?: string;
  checked?: boolean;
  items?: MenuItem[];
  separator?: boolean;
  header?: boolean;
  testid?: string;
}

export const SEP: MenuItem = { label: '', separator: true };

function MenuList({ items, close, depth }: { items: MenuItem[]; close(): void; depth: number }) {
  const [sub, setSub] = useState<number | null>(null);
  return (
    <div className={`ide-menu-list ${depth ? 'sub' : ''}`} role="menu">
      {items.map((it, i) =>
        it.separator ? (
          <div key={i} className="ide-menu-sep" />
        ) : it.header ? (
          <div key={i} className="ide-menu-header">
            {it.label}
          </div>
        ) : (
          <div
            key={i}
            role="menuitem"
            data-testid={it.testid}
            aria-disabled={it.disabled || undefined}
            className={`ide-menu-item ${it.disabled ? 'disabled' : ''} ${sub === i ? 'open' : ''}`}
            title={it.disabled ? it.why : undefined}
            onMouseEnter={() => setSub(it.items ? i : null)}
            onClick={(e) => {
              e.stopPropagation();
              if (it.disabled) return;
              if (it.items) return setSub(sub === i ? null : i);
              close();
              it.run?.();
            }}
          >
            <span className="check">{it.checked ? '✓' : ''}</span>
            <span className="label">{it.label}</span>
            <span className="shortcut">{it.items ? '›' : it.shortcut ?? ''}</span>
            {it.items && sub === i && <MenuList items={it.items} close={close} depth={depth + 1} />}
          </div>
        ),
      )}
    </div>
  );
}

export function MenuBar({ menus }: { menus: [string, MenuItem[]][] }) {
  const [open, setOpen] = useState<number | null>(null);
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (open === null) return;
    const h = (e: PointerEvent) => {
      if (!bar.current?.contains(e.target as Node)) setOpen(null);
    };
    const k = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(null);
    window.addEventListener('pointerdown', h);
    window.addEventListener('keydown', k);
    return () => {
      window.removeEventListener('pointerdown', h);
      window.removeEventListener('keydown', k);
    };
  }, [open]);
  return (
    <div className="ide-menubar" ref={bar} role="menubar">
      {menus.map(([name, items], i) => (
        <div key={name} className={`ide-menu ${open === i ? 'open' : ''}`} data-testid={`ide-menu-${name.toLowerCase()}`} onClick={() => setOpen(open === i ? null : i)} onMouseEnter={() => open !== null && setOpen(i)}>
          {name}
          {open === i && <MenuList items={items} close={() => setOpen(null)} depth={0} />}
        </div>
      ))}
    </div>
  );
}
