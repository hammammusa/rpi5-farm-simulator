// State of the Arduino IDE tab (the simulated Arduino IDE 2.x window): output panel, serial
// monitor and plotter buffers, notifications, open panels and preferences.
import { create } from 'zustand';

export type IdePanel = 'sketchbook' | 'boards' | 'libraries' | 'search' | null;
export type BottomTab = 'output' | 'monitor';
export type LineEnding = 'none' | 'nl' | 'cr' | 'nlcr';
export type IdeBusy = null | 'verify' | 'upload';

export interface IdeNotice {
  id: number;
  kind: 'info' | 'error' | 'progress';
  text: string;
  action?: { label: string; run(): void };
}

export interface IdePrefs {
  fontSize: number;
  verboseCompile: boolean;
  verboseUpload: boolean;
  /** UI language follows the app; the IDE texts stay in English like the real IDE's default */
  autosave: boolean;
}

const PREFS_KEY = 'uno-ide.prefs.v1';
function loadPrefs(): IdePrefs {
  const d: IdePrefs = { fontSize: 14, verboseCompile: false, verboseUpload: false, autosave: true };
  try {
    return { ...d, ...JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') };
  } catch {
    return d;
  }
}

export const BAUD_RATES = [300, 1200, 2400, 4800, 9600, 19200, 38400, 57600, 74880, 115200, 230400, 250000, 500000, 1000000, 2000000];

export interface IdeState {
  /** component id of the Uno the IDE is connected to */
  board: string | null;
  panel: IdePanel;
  bottom: BottomTab;
  bottomOpen: boolean;
  output: string;
  busy: IdeBusy;
  progress: string;
  notices: IdeNotice[];
  /** error position of the last build (highlighted in the editor) */
  error: { file: string; line: number; col: number } | null;
  /** serial monitor text received from the board */
  monitor: string;
  monitorBaud: number;
  lineEnding: LineEnding;
  autoscroll: boolean;
  timestamps: boolean;
  /** text pending a timestamp prefix at the next line start */
  plotterOpen: boolean;
  /** baud of the sketch's Serial.begin (0 = none) */
  boardBaud: number;
  prefs: IdePrefs;
  /** active editor tab (project file name) per board */
  activeFile: Record<string, string>;
  dialog: null | { kind: 'prefs' } | { kind: 'boardInfo' } | { kind: 'deps'; lib: string; version: string; missing: string[] } | { kind: 'newTab' } | { kind: 'about' } | { kind: 'boardSelect' } | { kind: 'rename'; file: string };
  /** sizes of the last successful build */
  sizes: { flash: number; ram: number } | null;
  setBoard(id: string | null): void;
  setPanel(p: IdePanel): void;
  setBottom(t: BottomTab, open?: boolean): void;
  toggleBottom(): void;
  setOutput(text: string): void;
  appendOutput(text: string): void;
  setBusy(b: IdeBusy, progress?: string): void;
  notify(n: Omit<IdeNotice, 'id'>, ms?: number): number;
  dismiss(id: number): void;
  setError(e: IdeState['error']): void;
  appendMonitor(text: string): void;
  clearMonitor(): void;
  set<K extends keyof IdeState>(k: K, v: IdeState[K]): void;
  setPrefs(p: Partial<IdePrefs>): void;
}

let noticeSeq = 1;
/** raw serial text from the board as it arrives (the Serial Plotter listens here) */
export const serialListeners = new Set<(text: string) => void>();
let lineStart = true;

function stamp() {
  const d = new Date();
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)} -> `;
}

export const useIde = create<IdeState>((set, get) => ({
  board: null,
  panel: null,
  bottom: 'output',
  bottomOpen: true,
  output: '',
  busy: null,
  progress: '',
  notices: [],
  error: null,
  monitor: '',
  monitorBaud: 9600,
  lineEnding: 'nl',
  autoscroll: true,
  timestamps: false,
  plotterOpen: false,
  boardBaud: 0,
  prefs: loadPrefs(),
  activeFile: {},
  dialog: null,
  sizes: null,
  setBoard: (id) => set({ board: id }),
  setPanel: (p) => set({ panel: get().panel === p ? null : p }),
  setBottom: (t, open = true) => set({ bottom: t, bottomOpen: open }),
  toggleBottom: () => set({ bottomOpen: !get().bottomOpen }),
  setOutput: (text) => set({ output: text }),
  appendOutput: (text) => set({ output: (get().output + text).slice(-200_000) }),
  setBusy: (b, progress = '') => set({ busy: b, progress }),
  notify(n, ms = 0) {
    const id = noticeSeq++;
    set({ notices: [...get().notices.filter((x) => x.kind !== 'progress' || n.kind !== 'progress'), { ...n, id }].slice(-4) });
    if (ms) setTimeout(() => get().dismiss(id), ms);
    return id;
  },
  dismiss: (id) => set({ notices: get().notices.filter((n) => n.id !== id) }),
  setError: (e) => set({ error: e }),
  appendMonitor(text) {
    for (const l of serialListeners) l(text);
    let t = text;
    if (get().timestamps) {
      let out = '';
      for (const ch of t) {
        if (lineStart) out += stamp();
        out += ch;
        lineStart = ch === '\n';
      }
      t = out;
    } else if (t) lineStart = t.endsWith('\n');
    const m = get().monitor + t;
    set({ monitor: m.length > 120_000 ? m.slice(-100_000) : m });
  },
  clearMonitor: () => set({ monitor: '' }),
  set: (k, v) => set({ [k]: v } as any),
  setPrefs(p) {
    const prefs = { ...get().prefs, ...p };
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch {
      /* ignore */
    }
    set({ prefs });
  },
}));

/** bytes the monitor sends with each message, per the line-ending setting */
export function withLineEnding(text: string, le: LineEnding): string {
  return text + (le === 'nl' ? '\n' : le === 'cr' ? '\r' : le === 'nlcr' ? '\r\n' : '');
}

/** what a serial monitor shows for bytes received at the wrong baud rate (like a real terminal) */
export function garbleText(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const c = (text.charCodeAt(i) * 37 + 91 + i * 13) & 0xff;
    out += c >= 0x20 && c < 0x7f && i % 3 ? '\ufffd' : c === 10 ? '\n' : String.fromCharCode(c < 0x20 ? 0xfffd : c);
  }
  return out;
}
