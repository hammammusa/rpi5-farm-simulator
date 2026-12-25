// Sketchbook of the simulated IDE: sketches saved in this browser (localStorage).
export interface SavedSketch {
  name: string;
  at: number;
  /** tab file names relative to the sketch folder (first = main tab) */
  files: { name: string; content: string }[];
}

const KEY = 'uno-ide.sketchbook.v1';
const listeners = new Set<() => void>();
let cache: SavedSketch[] = read();

function read(): SavedSketch[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]');
  } catch {
    return [];
  }
}

function write(list: SavedSketch[]) {
  cache = list.slice(0, 60);
  try {
    localStorage.setItem(KEY, JSON.stringify(cache));
  } catch {
    /* storage full */
  }
  for (const l of listeners) l();
}

export const sketchbook = {
  list: () => cache,
  subscribe(l: () => void) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
  save(s: SavedSketch) {
    write([s, ...cache.filter((x) => x.name !== s.name)]);
  },
  remove(name: string) {
    write(cache.filter((x) => x.name !== name));
  },
};
