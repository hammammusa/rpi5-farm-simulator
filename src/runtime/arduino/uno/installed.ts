// Libraries installed in the simulated Arduino IDE (sketchbook/libraries), kept per browser
// like the real IDE keeps them per computer. Platform and bundled libraries are always there.
import { defaultInstalled, LIBRARY_BY_NAME } from './libraries';

const KEY = 'uno-ide.libraries.v1';
type Listener = () => void;
const listeners = new Set<Listener>();
let state: Record<string, string> = load();

function load(): Record<string, string> {
  const base = defaultInstalled();
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null;
    if (raw) {
      const saved = JSON.parse(raw) as Record<string, string>;
      for (const [n, v] of Object.entries(saved)) if (LIBRARY_BY_NAME.has(n) && LIBRARY_BY_NAME.get(n)!.versions.includes(v)) base[n] = v;
    }
  } catch {
    /* private mode */
  }
  return base;
}

function save() {
  try {
    const out: Record<string, string> = {};
    for (const [n, v] of Object.entries(state)) if (LIBRARY_BY_NAME.get(n)?.kind === 'manager' || LIBRARY_BY_NAME.get(n)?.versions[0] !== v) out[n] = v;
    localStorage.setItem(KEY, JSON.stringify(out));
  } catch {
    /* ignore */
  }
  for (const l of listeners) l();
}

export const installedLibraries = {
  get: () => state,
  subscribe(l: Listener) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
  install(name: string, version: string) {
    state = { ...state, [name]: version };
    save();
  },
  remove(name: string) {
    const l = LIBRARY_BY_NAME.get(name);
    if (!l || l.kind === 'platform') return;
    const next = { ...state };
    if (l.kind === 'bundled') next[name] = l.versions[0];
    else delete next[name];
    state = next;
    save();
  },
  /** for tests */
  reset() {
    state = defaultInstalled();
    save();
  },
};
