// "Arduino IDE" tab: a simulated Arduino IDE 2.x window (menu bar, Verify / Upload / Debug,
// board & port selector, Sketchbook / Boards Manager / Library Manager / Search side panels,
// editor tabs, Output and Serial Monitor, Serial Plotter, notifications, status bar) on the left,
// and the connected Arduino Uno — in 3D, or the circuit around it — on the right.
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { zipSync, strToU8 } from 'fflate';
import { useApp } from '../../state/store';
import { useIde } from '../../state/ide';
import { connectNewUno, ideReset, ideRunning, ideSerialSend, ideUpload, ideVerify, portOf, saveNow, sim, stopController, unoBoards, unoConnected, useSimVersion } from '../../state/engine';
import { UNO_NEW_SKETCH } from '../../engine/boards';
import { LIBRARY_BY_NAME, UNO_LIBRARIES } from '../../runtime/arduino/uno/libraries';
import { ArduinoEditor, type ArduinoEditorHandle } from './ArduinoEditor';
import { MenuBar, SEP, type MenuItem } from './menus';
import { BoardsManager, installLibrary, LibraryManager, SearchPanel, SketchbookPanel, useInstalled } from './panels';
import { SerialMonitor, SerialPlotter } from './serial';
import { UnoBoard3D } from './UnoBoard3D';
import { examplesFor, type IdeExample } from './examples';
import { sketchbook, type SavedSketch } from './sketchbook';
import './ide.css';

const Workspace = lazy(() => import('../Workspace').then((m) => ({ default: m.Workspace })));

const HELP = {
  start: 'https://docs.arduino.cc/software/ide-v2/tutorials/getting-started-ide-v2/',
  env: 'https://docs.arduino.cc/software/ide-v2/tutorials/ide-v2-board-manager/',
  trouble: 'https://support.arduino.cc/hc/en-us/sections/360003198300-Arduino-IDE',
  ref: 'https://www.arduino.cc/reference/en/',
  faq: 'https://support.arduino.cc/hc/en-us',
  site: 'https://www.arduino.cc/',
};

function open(url: string) {
  window.open(url, '_blank', 'noopener');
}

function download(name: string, data: Uint8Array | string, type: string) {
  const blob = new Blob([data as BlobPart], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/** files of the sketch of board `id` (its folder), main tab first, others alphabetically */
function sketchTabs(files: { name: string; content: string }[], id: string, main: string) {
  const own = files.filter((f) => f.name.startsWith(id + '/') && !f.name.slice(id.length + 1).includes('/') && /\.(ino|h|hpp|cpp|c)$/.test(f.name));
  return own.sort((a, b) => (a.name === main ? -1 : b.name === main ? 1 : a.name.localeCompare(b.name)));
}

export default function ArduinoIde() {
  useSimVersion();
  const ide = useIde();
  const doc = useApp((s) => s.doc);
  const installed = useInstalled();
  const boards = doc.components.filter((c) => c.type === 'arduino_uno');
  const board = boards.find((b) => b.id === ide.board) ?? boards[0] ?? null;
  const id = board?.id ?? null;
  const prog = id ? doc.controllers?.[id] : undefined;
  const main = prog?.main ?? (id ? `${id}/${id}.ino` : '');
  const tabs = id ? sketchTabs(doc.files, id, main) : [];
  const active = (id && ide.activeFile[id] && tabs.some((t) => t.name === ide.activeFile[id]) ? ide.activeFile[id] : main) || '';
  const activeFile = tabs.find((t) => t.name === active);
  const ed = useRef<ArduinoEditorHandle>(null);
  const [cursor, setCursor] = useState({ line: 1, col: 1 });
  const [right, setRight] = useState<'board' | 'circuit'>('board');
  const [split, setSplit] = useState(() => Number(localStorage.getItem('uno-ide.split')) || 0.58);
  const [bottomH, setBottomH] = useState(() => Number(localStorage.getItem('uno-ide.bottomH')) || 220);
  const connected = id ? unoConnected(id) : false;
  const port = id ? portOf(id) : '';
  const running = id ? ideRunning(id) : false;
  const v = id ? sim.vis.get(id) : undefined;

  useEffect(() => {
    if (id && ide.board !== id) ide.setBoard(id);
  }, [id, ide]);

  // keyboard shortcuts of the IDE window (outside the editor too)
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || !id) return;
      const key = e.key.toLowerCase();
      if (key === 'r' && !e.shiftKey) (e.preventDefault(), void ideVerify(id));
      else if (key === 'u' && !e.shiftKey) (e.preventDefault(), void ideUpload(id));
      else if (key === 'm' && e.shiftKey) (e.preventDefault(), ide.setBottom('monitor', true));
      else if (key === 'l' && e.shiftKey) (e.preventDefault(), ide.setPanel('libraries'));
      else if (key === 'b' && e.shiftKey) (e.preventDefault(), ide.setPanel('boards'));
      else if (key === 'n' && !e.shiftKey && e.altKey) (e.preventDefault(), newSketch());
    };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  });

  // ------------------------------------------------------------------ sketch file operations
  const setFile = (name: string, content: string) => {
    const d = useApp.getState().doc;
    useApp.getState().setDoc({ ...d, files: d.files.map((f) => (f.name === name ? { ...f, content } : f)) }, { history: false });
  };

  const snapshot = (): SavedSketch | null => {
    if (!id) return null;
    const ts = sketchTabs(useApp.getState().doc.files, id, main);
    if (!ts.length || (ts.length === 1 && ts[0].content.trim() === UNO_NEW_SKETCH.trim())) return null;
    return { name: id, at: Date.now(), files: ts.map((f) => ({ name: f.name === main ? `${id}.ino` : f.name.slice(id.length + 1), content: f.content })) };
  };

  /** replace the board's sketch (all tabs) — the previous one goes to the sketchbook */
  const loadSketch = (tabsIn: { name: string; content: string }[], label: string) => {
    if (!id) return;
    const prev = snapshot();
    if (prev) sketchbook.save({ ...prev, name: `${id} (before ${label})` });
    const d = useApp.getState().doc;
    const keep = d.files.filter((f) => !(f.name.startsWith(id + '/') && !f.name.slice(id.length + 1).includes('/')));
    const [first, ...rest] = tabsIn;
    const files = [...keep, { name: main, content: first.content }, ...rest.map((f) => ({ name: `${id}/${f.name}`, content: f.content }))];
    useApp.getState().setDoc({ ...d, files }, { history: true });
    ide.set('activeFile', { ...ide.activeFile, [id]: main });
    ide.setError(null);
  };

  const newSketch = () => loadSketch([{ name: `${id}.ino`, content: UNO_NEW_SKETCH }], 'New Sketch');

  const openExample = (ex: IdeExample) => {
    loadSketch([{ name: `${ex.name}.ino`, content: ex.code }], ex.name);
    if (ex.parts?.length)
      ide.notify({ kind: 'info', text: `Opened example ${ex.folder} › ${ex.name}.`, action: { label: 'ADD THE EXAMPLE CIRCUIT', run: () => addExampleCircuit(ex) } }, 15000);
    else ide.notify({ kind: 'info', text: `Opened example ${ex.folder} › ${ex.name}.` }, 4000);
    if (ex.library && !installed[ex.library]) ide.notify({ kind: 'error', text: `This example needs the library "${ex.library}".` }, 8000);
  };

  const addExampleCircuit = (ex: IdeExample) => {
    if (!id || !board) return;
    const st = useApp.getState();
    const tag = Date.now().toString(36).slice(-4);
    const pid = (p: string) => `${p}_${tag}`;
    const comps = (ex.parts ?? []).map((p) => ({ id: pid(p.id), type: p.type, x: board.x + p.dx, y: board.y + p.dy, rotation: 0 as const, props: { ...(p.props ?? {}) } }));
    const ref = (s: string) => {
      const [c, pin] = s.split('.');
      return { comp: c === 'uno' ? id : pid(c), pin };
    };
    const wires = (ex.wires ?? []).map(([a, b, color], i) => ({ id: `w_${tag}_${i}`, from: ref(a), to: ref(b), color: color ?? '#2b7bd6' }));
    st.setDoc({ ...st.doc, components: [...st.doc.components, ...comps], wires: [...st.doc.wires, ...wires] }, { history: true });
    setRight('circuit');
    ide.notify({ kind: 'info', text: `Added ${comps.length} part(s) and ${wires.length} wire(s) to the circuit.` }, 4000);
  };

  const saveAs = () => {
    const s = snapshot();
    const name = window.prompt('Save sketch folder as...', id ?? 'sketch');
    if (!name || !s) return;
    sketchbook.save({ ...s, name });
    ide.notify({ kind: 'info', text: `Saved to the sketchbook as "${name}".` }, 4000);
  };

  const archive = () => {
    if (!id) return;
    const z: Record<string, Uint8Array> = {};
    for (const f of sketchTabs(useApp.getState().doc.files, id, main)) z[`${id}/${f.name.slice(id.length + 1)}`] = strToU8(f.content);
    download(`${id}.zip`, zipSync(z), 'application/zip');
    ide.appendOutput(`Archive created at "${id}.zip"\n`);
  };

  const addTab = (name: string) => {
    if (!id) return;
    const clean = name.trim().replace(/[^\w.-]/g, '_');
    if (!clean) return;
    const file = `${id}/${/\.(ino|h|hpp|cpp|c)$/.test(clean) ? clean : clean + '.ino'}`;
    const d = useApp.getState().doc;
    if (d.files.some((f) => f.name === file)) {
      ide.notify({ kind: 'error', text: `A file named "${file.slice(id.length + 1)}" already exists.` }, 5000);
      return;
    }
    useApp.getState().setDoc({ ...d, files: [...d.files, { name: file, content: '' }] }, { history: true });
    ide.set('activeFile', { ...ide.activeFile, [id]: file });
  };

  const deleteTab = (file: string) => {
    if (!id || file === main) return;
    if (!window.confirm(`Are you sure you want to delete "${file.slice(id.length + 1)}"?`)) return;
    const d = useApp.getState().doc;
    useApp.getState().setDoc({ ...d, files: d.files.filter((f) => f.name !== file) }, { history: true });
    ide.set('activeFile', { ...ide.activeFile, [id]: main });
  };

  const renameTab = (file: string, to: string) => {
    if (!id) return;
    const clean = to.trim().replace(/[^\w.-]/g, '_');
    const nf = `${id}/${/\.(ino|h|hpp|cpp|c)$/.test(clean) ? clean : clean + '.ino'}`;
    const d = useApp.getState().doc;
    if (!clean || d.files.some((f) => f.name === nf)) return;
    useApp.getState().setDoc({ ...d, files: d.files.map((f) => (f.name === file ? { ...f, name: nf } : f)) }, { history: true });
    ide.set('activeFile', { ...ide.activeFile, [id]: nf });
  };

  const includeLib = (name: string) => {
    const lib = LIBRARY_BY_NAME.get(name)!;
    ide.set('activeFile', { ...ide.activeFile, [id!]: main });
    setTimeout(() => ed.current?.insertAtTop(lib.includes.map((h) => `#include <${h}>\n`).join('') + '\n'), 0);
  };

  // ------------------------------------------------------------------ menus
  const ex = examplesFor(installed);
  const exFolders = (list: IdeExample[]) => {
    const m = new Map<string, IdeExample[]>();
    for (const e of list) (m.get(e.folder) ?? m.set(e.folder, []).get(e.folder)!).push(e);
    return [...m].map(([folder, es]): MenuItem => ({ label: folder, items: es.map((e) => ({ label: e.name, run: () => openExample(e), testid: `ex-${e.name}` })) }));
  };
  const noBoard = !id;
  const needBoard = { disabled: noBoard, why: 'Connect an Arduino Uno first' };
  const contributed = UNO_LIBRARIES.filter((l) => l.kind !== 'platform' && installed[l.name]);
  const menus: [string, MenuItem[]][] = [
    [
      'File',
      [
        { label: 'New Sketch', shortcut: 'Ctrl+N', run: newSketch, ...needBoard },
        { label: 'Open...', shortcut: 'Ctrl+O', run: () => ide.setPanel('sketchbook'), ...needBoard },
        { label: 'Open Recent', items: sketchbook.list().slice(0, 8).map((s) => ({ label: s.name, run: () => loadSketch(s.files, s.name) })), disabled: !sketchbook.list().length || noBoard, why: 'No recent sketches' },
        { label: 'Sketchbook', items: sketchbook.list().map((s) => ({ label: s.name, run: () => loadSketch(s.files, s.name) })), disabled: !sketchbook.list().length || noBoard, why: 'The sketchbook is empty' },
        {
          label: 'Examples',
          ...needBoard,
          items: [
            { label: 'Built-in examples', header: true },
            ...exFolders(ex.builtin),
            SEP,
            { label: 'Examples for Arduino Uno', header: true },
            ...exFolders(ex.uno),
            ...(ex.custom.length ? [SEP, { label: 'Examples from Custom Libraries', header: true }, ...exFolders(ex.custom)] : []),
          ],
          testid: 'menu-examples',
        },
        SEP,
        { label: 'Close', shortcut: 'Ctrl+W', run: () => useApp.getState().setTab('circuit') },
        { label: 'Save', shortcut: 'Ctrl+S', run: () => void saveNow().then(() => ide.notify({ kind: 'info', text: 'Sketch saved.' }, 2500)) },
        { label: 'Save As...', shortcut: 'Ctrl+Shift+S', run: saveAs, ...needBoard },
        SEP,
        { label: 'Preferences...', shortcut: 'Ctrl+Comma', run: () => ide.set('dialog', { kind: 'prefs' }) },
        SEP,
        { label: 'Quit', shortcut: 'Ctrl+Q', run: () => useApp.getState().setTab('circuit') },
      ],
    ],
    [
      'Edit',
      [
        { label: 'Undo', shortcut: 'Ctrl+Z', run: () => ed.current?.undo() },
        { label: 'Redo', shortcut: 'Ctrl+Y', run: () => ed.current?.redo() },
        SEP,
        { label: 'Cut', shortcut: 'Ctrl+X', run: () => (navigator.clipboard?.writeText(ed.current?.copySelection() ?? ''), ed.current?.cut()) },
        { label: 'Copy', shortcut: 'Ctrl+C', run: () => navigator.clipboard?.writeText(ed.current?.copySelection() ?? '') },
        { label: 'Copy for Forum (Markdown)', shortcut: 'Ctrl+Shift+C', run: () => navigator.clipboard?.writeText('```cpp\n' + (activeFile?.content ?? '') + '\n```\n') },
        { label: 'Paste', shortcut: 'Ctrl+V', run: () => void navigator.clipboard?.readText().then((t) => ed.current?.paste(t)) },
        SEP,
        { label: 'Select All', shortcut: 'Ctrl+A', run: () => ed.current?.selectAll() },
        { label: 'Go to Line...', shortcut: 'Ctrl+L', run: () => {
          const l = Number(window.prompt('Line number:', String(cursor.line)));
          if (l) ed.current?.gotoLine(l);
        } },
        SEP,
        { label: 'Comment/Uncomment', shortcut: 'Ctrl+/', run: () => ed.current?.toggleComment() },
        { label: 'Increase Indent', shortcut: 'Tab', run: () => ed.current?.indent(true) },
        { label: 'Decrease Indent', shortcut: 'Shift+Tab', run: () => ed.current?.indent(false) },
        { label: 'Auto Format', shortcut: 'Ctrl+T', run: () => ed.current?.format() },
        SEP,
        { label: 'Increase Font Size', shortcut: 'Ctrl+=', run: () => ide.setPrefs({ fontSize: Math.min(28, ide.prefs.fontSize + 1) }) },
        { label: 'Decrease Font Size', shortcut: 'Ctrl+-', run: () => ide.setPrefs({ fontSize: Math.max(9, ide.prefs.fontSize - 1) }) },
        SEP,
        { label: 'Find', shortcut: 'Ctrl+F', run: () => ed.current?.find() },
      ],
    ],
    [
      'Sketch',
      [
        { label: 'Verify/Compile', shortcut: 'Ctrl+R', run: () => id && void ideVerify(id), ...needBoard },
        { label: 'Upload', shortcut: 'Ctrl+U', run: () => id && void ideUpload(id), ...needBoard },
        { label: 'Configure and Upload', disabled: true, why: 'The Arduino Uno has no upload settings to configure' },
        { label: 'Upload Using Programmer', shortcut: 'Ctrl+Shift+U', disabled: true, why: 'Needs an external ISP programmer — not simulated' },
        { label: 'Export Compiled Binary', shortcut: 'Alt+Ctrl+S', disabled: true, why: 'The simulator builds WebAssembly, not an AVR .hex file' },
        SEP,
        { label: 'Show Sketch Folder', shortcut: 'Alt+Ctrl+K', run: () => ide.setPanel('sketchbook'), ...needBoard },
        {
          label: 'Include Library',
          ...needBoard,
          items: [
            { label: 'Manage Libraries...', shortcut: 'Ctrl+Shift+I', run: () => ide.setPanel('libraries') },
            { label: 'Add .ZIP Library...', disabled: true, why: 'Only the libraries of the Library Manager can be installed in the simulator' },
            SEP,
            { label: 'Arduino libraries', header: true },
            ...UNO_LIBRARIES.filter((l) => l.kind === 'platform').map((l) => ({ label: l.name, run: () => includeLib(l.name) })),
            ...(contributed.length ? [SEP, { label: 'Contributed libraries', header: true }, ...contributed.map((l) => ({ label: l.name, run: () => includeLib(l.name), testid: `inc-${l.name}` }))] : []),
          ],
        },
        { label: 'Add File...', run: () => ide.set('dialog', { kind: 'newTab' }), ...needBoard },
      ],
    ],
    [
      'Tools',
      [
        { label: 'Auto Format', shortcut: 'Ctrl+T', run: () => ed.current?.format() },
        { label: 'Archive Sketch', run: archive, ...needBoard },
        { label: 'Manage Libraries...', shortcut: 'Ctrl+Shift+I', run: () => ide.setPanel('libraries') },
        { label: 'Serial Monitor', shortcut: 'Ctrl+Shift+M', run: () => ide.setBottom('monitor', true) },
        { label: 'Serial Plotter', run: () => ide.set('plotterOpen', true) },
        SEP,
        { label: 'Firmware Updater', disabled: true, why: 'Only for boards with a Wi-Fi module' },
        { label: 'Upload SSL Root Certificates', disabled: true, why: 'Only for boards with a Wi-Fi module' },
        SEP,
        {
          label: `Board: "${board ? 'Arduino Uno' : 'No board selected'}"`,
          items: [
            { label: 'Boards Manager...', shortcut: 'Ctrl+Shift+B', run: () => ide.setPanel('boards') },
            SEP,
            { label: 'Arduino AVR Boards', items: [{ label: 'Arduino Uno', checked: !!board, run: () => (board ? undefined : connectNewUno()) }] },
          ],
        },
        {
          label: `Port: "${connected ? port : ''}"`,
          items: boards.length
            ? [{ label: 'Serial ports', header: true }, ...boards.map((b) => ({ label: `${portOf(b.id)} (Arduino Uno)${unoConnected(b.id) ? '' : ' — no USB'}`, checked: b.id === id, disabled: !unoConnected(b.id), why: 'This board is not powered from USB', run: () => ide.setBoard(b.id) }))]
            : [{ label: 'No ports discovered', disabled: true, why: 'Connect an Arduino Uno' }],
        },
        { label: 'Get Board Info', run: () => ide.set('dialog', { kind: 'boardInfo' }), disabled: !connected, why: 'No board connected' },
        SEP,
        { label: 'Programmer', items: [{ label: 'AVRISP mkII', disabled: true, why: 'Programmers are not simulated' }, { label: 'USBasp', disabled: true, why: 'Programmers are not simulated' }, { label: 'Arduino as ISP', disabled: true, why: 'Programmers are not simulated' }] },
        { label: 'Burn Bootloader', disabled: true, why: 'Needs an external ISP programmer — not simulated' },
      ],
    ],
    [
      'Help',
      [
        { label: 'Getting Started', run: () => open(HELP.start) },
        { label: 'Environment', run: () => open(HELP.env) },
        { label: 'Troubleshooting', run: () => open(HELP.trouble) },
        { label: 'Reference', run: () => open(HELP.ref) },
        { label: 'Find in Reference', shortcut: 'Ctrl+Shift+F', run: () => open(`${HELP.ref}search/?q=${encodeURIComponent(ed.current?.copySelection() || 'digitalWrite')}`) },
        { label: 'Frequently Asked Questions', run: () => open(HELP.faq) },
        { label: 'Visit Arduino.cc', run: () => open(HELP.site) },
        SEP,
        { label: 'About Arduino IDE', run: () => ide.set('dialog', { kind: 'about' }) },
      ],
    ],
  ];

  // ------------------------------------------------------------------ board pane data
  const wired = useMemo(() => {
    const out: Record<string, string> = {};
    if (!id) return out;
    for (const w of doc.wires) {
      if (w.from.comp === id) out[w.from.pin] = w.color;
      if (w.to.comp === id) out[w.to.pin] = w.color;
    }
    return out;
  }, [doc.wires, id]);

  const startSplit = (e: React.PointerEvent, kind: 'v' | 'h') => {
    e.preventDefault();
    const host = (e.currentTarget as HTMLElement).parentElement!;
    const r = host.getBoundingClientRect();
    const move = (ev: PointerEvent) => {
      if (kind === 'v') {
        const f = Math.max(0.3, Math.min(0.8, (ev.clientX - r.left) / r.width));
        setSplit(f);
        localStorage.setItem('uno-ide.split', String(f));
      } else {
        const h = Math.max(90, Math.min(r.height - 120, r.bottom - ev.clientY));
        setBottomH(h);
        localStorage.setItem('uno-ide.bottomH', String(h));
      }
    };
    const up = () => (window.removeEventListener('pointermove', move), window.removeEventListener('pointerup', up));
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const busy = ide.busy;
  const errLine = ide.error && ide.error.file === active ? ide.error.line : null;

  return (
    <div className="ide-root" data-testid="arduino-ide">
      <div className="ide-window" style={{ width: `${split * 100}%` }}>
        <MenuBar menus={menus} />
        {/* toolbar */}
        <div className="ide-toolbar">
          <button className={`ide-round ${busy === 'verify' ? 'busy' : ''}`} title="Verify" data-testid="ide-verify" disabled={!id || !!busy} onClick={() => id && void ideVerify(id)}>
            <svg viewBox="0 0 24 24" width="18" height="18">
              <path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
          <button className={`ide-round ${busy === 'upload' ? 'busy' : ''}`} title="Upload" data-testid="ide-upload" disabled={!id || !!busy} onClick={() => id && void ideUpload(id)}>
            <svg viewBox="0 0 24 24" width="18" height="18">
              <path d="M4 12h14M12.5 6l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
          <button className="ide-round" title="Debugging is not supported by 'Arduino Uno'" disabled data-testid="ide-debug">
            <svg viewBox="0 0 24 24" width="18" height="18">
              <path d="M7 5l12 7-12 7z" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" />
              <path d="M3 8h3M3 16h3" stroke="currentColor" strokeWidth="2" />
            </svg>
          </button>
          <div className="ide-board-select" data-testid="board-select" onClick={() => ide.set('dialog', { kind: 'boardSelect' })} title="Select Board">
            <svg viewBox="0 0 24 24" width="16" height="16">
              <path d="M7 3v6m10-6v6M5 9h14v4a7 7 0 01-14 0zM12 20v2" fill="none" stroke="currentColor" strokeWidth="1.8" />
            </svg>
            <span>{board ? (connected ? 'Arduino Uno' : 'Arduino Uno') : 'Select Board'}</span>
            <span className="ide-caret">▾</span>
          </div>
          {busy && <span className="ide-progress-text">{ide.progress}</span>}
          <span className="grow" />
          <button className="ide-icon-btn tb" title="Serial Plotter" onClick={() => ide.set('plotterOpen', true)} data-testid="ide-plotter-btn">
            <svg viewBox="0 0 24 24" width="18" height="18">
              <path d="M3 18l5-7 4 4 4-8 5 6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
            </svg>
          </button>
          <button className="ide-icon-btn tb" title="Serial Monitor" onClick={() => ide.setBottom('monitor', true)} data-testid="ide-monitor-btn">
            <svg viewBox="0 0 24 24" width="18" height="18">
              <circle cx="10" cy="10" r="6" fill="none" stroke="currentColor" strokeWidth="1.8" />
              <path d="M14.5 14.5L20 20M7.5 10h5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        <div className="ide-body">
          {/* activity bar */}
          <div className="ide-activity">
            {(
              [
                ['sketchbook', 'Sketchbook', 'M4 4h7l2 2h7v13H4z'],
                ['boards', 'Boards Manager', 'M5 7h14v10H5zM8 4v3m4-3v3m4-3v3M8 17v3m4-3v3m4-3v3'],
                ['libraries', 'Library Manager', 'M5 4h3v16H5zM10 4h3v16h-3zM15 5l3-.8 3.6 15.4-3 .8z'],
                ['search', 'Search', 'M10 4a6 6 0 110 12 6 6 0 010-12zm4.5 10.5L20 20'],
              ] as const
            ).map(([p, label, d]) => (
              <button key={p} className={`ide-act ${ide.panel === p ? 'on' : ''}`} title={label} data-testid={`act-${p}`} onClick={() => ide.setPanel(p)}>
                <svg viewBox="0 0 24 24" width="22" height="22">
                  <path d={d} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
                </svg>
              </button>
            ))}
            <button className="ide-act" title="Debugging is not supported by 'Arduino Uno'" disabled>
              <svg viewBox="0 0 24 24" width="22" height="22">
                <path d="M9 6a3 3 0 016 0M7 9h10v6a5 5 0 01-10 0zM4 11h3m10 0h3M4 17h3m10 0h3M12 9v11" fill="none" stroke="currentColor" strokeWidth="1.5" />
              </svg>
            </button>
          </div>
          {ide.panel && (
            <div className="ide-side">
              {ide.panel === 'libraries' && <LibraryManager />}
              {ide.panel === 'boards' && <BoardsManager />}
              {ide.panel === 'sketchbook' && <SketchbookPanel onOpen={(s) => id && loadSketch(s.files, s.name)} />}
              {ide.panel === 'search' && <SearchPanel files={tabs} onGo={(f, l, c) => (ide.set('activeFile', { ...ide.activeFile, [id!]: f }), setTimeout(() => ed.current?.gotoLine(l, c), 30))} />}
            </div>
          )}
          <div className="ide-main">
            {!id ? (
              <div className="ide-welcome" data-testid="ide-welcome">
                <div className="ide-welcome-card">
                  <h3>No Arduino Uno in this project</h3>
                  <p>The sketch lives on the board. Plug a virtual Arduino Uno into the PC (USB) to start, like you would with a real one.</p>
                  <button className="ide-btn primary" onClick={() => connectNewUno()} data-testid="connect-uno">
                    CONNECT AN ARDUINO UNO
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="ide-tabs" data-testid="ide-tabs">
                  {tabs.map((f) => (
                    <div
                      key={f.name}
                      className={`ide-tab ${f.name === active ? 'on' : ''}`}
                      onClick={() => ide.set('activeFile', { ...ide.activeFile, [id]: f.name })}
                      onDoubleClick={() => f.name !== main && ide.set('dialog', { kind: 'rename', file: f.name })}
                      title={f.name.slice(id.length + 1)}
                    >
                      {f.name.slice(id.length + 1)}
                      {f.name !== main && (
                        <button className="ide-x" title="Delete" onClick={(e) => (e.stopPropagation(), deleteTab(f.name))}>
                          ×
                        </button>
                      )}
                    </div>
                  ))}
                  <span className="grow" />
                  <button className="ide-icon-btn" title="New Tab (Ctrl+Shift+N)" onClick={() => ide.set('dialog', { kind: 'newTab' })} data-testid="ide-newtab">
                    ⋯
                  </button>
                </div>
                <div className="ide-editor-wrap">
                  {activeFile && (
                    <ArduinoEditor
                      ref={ed}
                      fileKey={activeFile.name}
                      value={activeFile.content}
                      onChange={(c) => setFile(activeFile.name, c)}
                      onCursor={(line, col) => setCursor({ line, col })}
                      errorLine={errLine}
                      fontSize={ide.prefs.fontSize}
                      keys={{ verify: () => void ideVerify(id), upload: () => void ideUpload(id), save: () => void saveNow(), monitor: () => ide.setBottom('monitor', true) }}
                    />
                  )}
                </div>
              </>
            )}
            {ide.bottomOpen && (
              <>
                <div className="ide-hsplit" onPointerDown={(e) => startSplit(e, 'h')} />
                <div className="ide-bottom" style={{ height: bottomH }}>
                  <div className="ide-bottom-tabs">
                    <button className={ide.bottom === 'output' ? 'on' : ''} onClick={() => ide.setBottom('output')} data-testid="tab-output">
                      Output
                    </button>
                    <button className={ide.bottom === 'monitor' ? 'on' : ''} onClick={() => ide.setBottom('monitor')} data-testid="tab-monitor">
                      Serial Monitor
                    </button>
                    <span className="grow" />
                    {ide.bottom === 'output' && (
                      <button className="ide-icon-btn" title="Clear Output" onClick={() => ide.setOutput('')}>
                        ⌫
                      </button>
                    )}
                    <button className="ide-icon-btn" title="Close" onClick={() => ide.toggleBottom()}>
                      ×
                    </button>
                  </div>
                  {ide.bottom === 'output' ? (
                    <OutputPane text={ide.output} />
                  ) : (
                    <SerialMonitor connected={connected && running} port={port} onSend={(t) => id && ideSerialSend(id, t)} />
                  )}
                </div>
              </>
            )}
          </div>
        </div>
        {/* status bar */}
        <div className="ide-status" data-testid="ide-status">
          <span>
            Ln {cursor.line}, Col {cursor.col}
          </span>
          <span>UTF-8</span>
          <span className="grow" />
          <span>{board ? `Arduino Uno ${connected ? `on ${port}` : '[not connected]'}` : 'No board selected'}</span>
          <button className="ide-status-btn" title="Toggle Output" onClick={() => ide.toggleBottom()}>
            ▤
          </button>
        </div>
        {/* notifications */}
        <div className="ide-notices">
          {ide.notices.map((n) => (
            <div key={n.id} className={`ide-notice ${n.kind}`} role="status" data-testid="ide-notice">
              <span className="ide-notice-icon">{n.kind === 'error' ? '⨂' : n.kind === 'progress' ? '' : 'ⓘ'}</span>
              <span className="ide-notice-text">{n.text}</span>
              {n.action && (
                <button className="ide-btn primary small" onClick={() => (n.action!.run(), ide.dismiss(n.id))}>
                  {n.action.label}
                </button>
              )}
              {n.kind !== 'progress' && (
                <button className="ide-x" onClick={() => ide.dismiss(n.id)}>
                  ×
                </button>
              )}
              {n.kind === 'progress' && <div className="ide-notice-bar" />}
            </div>
          ))}
        </div>
        {ide.plotterOpen && <SerialPlotter connected={connected && running} port={port} onSend={(t) => id && ideSerialSend(id, t)} onClose={() => ide.set('plotterOpen', false)} />}
        <Dialogs id={id} port={port} connected={connected} onNewTab={addTab} onRename={renameTab} />
      </div>
      <div className="ide-vsplit" onPointerDown={(e) => startSplit(e, 'v')} />
      {/* the connected board */}
      <div className="ide-hw" data-testid="ide-hardware">
        <div className="ide-hw-bar">
          <button className={right === 'board' ? 'on' : ''} onClick={() => setRight('board')} data-testid="hw-board">
            Board 3D
          </button>
          <button className={right === 'circuit' ? 'on' : ''} onClick={() => setRight('circuit')} data-testid="hw-circuit">
            Circuit
          </button>
          <span className="grow" />
          {id && (
            <>
              <span className={`ide-hw-state ${running ? 'run' : ''}`}>{!connected ? 'USB not connected' : running ? `Running · ${port}` : `Idle · ${port}`}</span>
              <button className="ide-btn small" onClick={() => void ideReset(id)} disabled={!connected} title="Press the RESET button of the board">
                RESET
              </button>
              {running && (
                <button className="ide-btn small" onClick={() => void stopController(id)} title="Unplug and replug: stops the sketch until the next upload or reset">
                  STOP
                </button>
              )}
            </>
          )}
        </div>
        {right === 'board' ? (
          id ? (
            <div className="ide-hw-view">
              <UnoBoard3D v={v} usb={connected} wired={wired} onReset={() => void ideReset(id)} />
              <div className="ide-hw-hint">Drag to rotate · wheel to zoom · double-click to reset the view · click the red RESET button</div>
              <PinStrip id={id} />
            </div>
          ) : (
            <div className="ide-welcome">
              <button className="ide-btn primary" onClick={() => connectNewUno()}>
                CONNECT AN ARDUINO UNO
              </button>
            </div>
          )
        ) : (
          <div className="ide-hw-circuit">
            <Suspense fallback={<div className="loading">Loading…</div>}>
              <Workspace />
            </Suspense>
          </div>
        )}
      </div>
    </div>
  );
}

function OutputPane({ text }: { text: string }) {
  const ref = useRef<HTMLPreElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [text]);
  return (
    <pre className="ide-output" ref={ref} data-testid="ide-output">
      {text.split('\n').map((l, i) => (
        <span key={i} className={/error:|Error|exit status|Failed|fatal error|No such file|not declared|undefined reference/.test(l) ? 'err' : /warning:|Low memory/.test(l) ? 'warn' : ''}>
          {l}
          {'\n'}
        </span>
      ))}
    </pre>
  );
}

/** live levels of the digital and analog pins, like a logic probe on each header pin */
function PinStrip({ id }: { id: string }) {
  const io = sim.controllers.get(id);
  const v = sim.vis.get(id);
  if (!io || !v?.on) return null;
  const cell = (num: number, label: string) => {
    const g = io.pin(num);
    const volts = v.gpio?.[num]?.v as number | undefined;
    const mode = g?.mode ?? 'input';
    const hi = volts !== undefined ? volts > 2.5 : g?.value === 1;
    const pwm = mode === 'pwm';
    return (
      <div key={num} className={`ide-pin ${pwm ? 'pwm' : hi && (mode === 'output' || volts !== undefined) ? 'hi' : ''}`} title={`${label}: ${mode}${volts !== undefined ? `, ${volts.toFixed(2)} V` : ''}${pwm ? `, PWM ${(g!.pwmDuty * 100).toFixed(0)} % @ ${g!.pwmFreq.toFixed(0)} Hz` : ''}`}>
        <b>{label}</b>
        <span>{mode === 'output' ? 'OUT' : mode === 'pwm' ? '~' : mode === 'alt' ? 'SER' : g?.pull === 'up' ? 'PU' : 'IN'}</span>
      </div>
    );
  };
  return (
    <div className="ide-pins" data-testid="pin-strip">
      {Array.from({ length: 14 }, (_, i) => cell(i, `D${i}`))}
      {Array.from({ length: 6 }, (_, i) => cell(14 + i, `A${i}`))}
    </div>
  );
}

function Dialogs({ id, port, connected, onNewTab, onRename }: { id: string | null; port: string; connected: boolean; onNewTab(n: string): void; onRename(f: string, n: string): void }) {
  const ide = useIde();
  const d = ide.dialog;
  const [text, setText] = useState('');
  useEffect(() => setText(d?.kind === 'rename' ? d.file.split('/').pop()! : ''), [d]);
  if (!d) return null;
  const close = () => ide.set('dialog', null);
  const frame = (title: string, body: React.ReactNode, actions: React.ReactNode) => (
    <div className="ide-modal-back" onClick={close}>
      <div className="ide-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={title} data-testid={`dlg-${d.kind}`}>
        <div className="ide-modal-title">
          {title}
          <button className="ide-x" onClick={close}>
            ×
          </button>
        </div>
        <div className="ide-modal-body">{body}</div>
        <div className="ide-modal-actions">{actions}</div>
      </div>
    </div>
  );
  switch (d.kind) {
    case 'deps':
      return frame(
        'Install library dependencies',
        <p>
          The library <b>{d.lib}:{d.version}</b> needs {d.missing.length === 1 ? 'another dependency' : 'some other dependencies'} currently not installed:
          <br />
          <br />
          {d.missing.map((m) => (
            <span key={m}>
              - <b>{m}</b>
              <br />
            </span>
          ))}
          <br />
          Would you like to install {d.missing.length === 1 ? 'the missing dependency' : 'all the missing dependencies'}?
        </p>,
        <>
          <button className="ide-btn" onClick={close}>
            CANCEL
          </button>
          <button className="ide-btn" onClick={() => (close(), void installLibrary(d.lib, d.version, false))}>
            INSTALL WITHOUT DEPENDENCIES
          </button>
          <button className="ide-btn primary" data-testid="install-all" onClick={() => (close(), void installLibrary(d.lib, d.version, true))}>
            INSTALL ALL
          </button>
        </>,
      );
    case 'prefs':
      return frame(
        'Preferences',
        <div className="ide-prefs">
          <label>
            Sketchbook location: <input value="C:\Users\User\Documents\Arduino" readOnly />
          </label>
          <label>
            Editor font size: <input type="number" min={9} max={28} value={ide.prefs.fontSize} onChange={(e) => ide.setPrefs({ fontSize: Number(e.target.value) || 14 })} />
          </label>
          <label>
            Show verbose output during <input type="checkbox" checked={ide.prefs.verboseCompile} onChange={(e) => ide.setPrefs({ verboseCompile: e.target.checked })} /> compile
            <input type="checkbox" checked={ide.prefs.verboseUpload} onChange={(e) => ide.setPrefs({ verboseUpload: e.target.checked })} /> upload
          </label>
          <label>
            <input type="checkbox" checked={ide.prefs.autosave} onChange={(e) => ide.setPrefs({ autosave: e.target.checked })} /> Auto save
          </label>
          <p className="muted small">Compiler warnings: the simulator’s build reports errors only.</p>
        </div>,
        <button className="ide-btn primary" onClick={close}>
          OK
        </button>,
      );
    case 'boardInfo':
      return frame(
        'Board Info',
        <pre className="ide-info">{`BN: Arduino Uno
VID: 0x2341
PID: 0x0043
SN: 85736323838351F0B0E1
Port: ${port}`}</pre>,
        <button className="ide-btn primary" onClick={close}>
          OK
        </button>,
      );
    case 'newTab':
    case 'rename':
      return frame(
        d.kind === 'newTab' ? 'Name for new file' : 'New name for file',
        <input className="ide-search" autoFocus value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (close(), d.kind === 'newTab' ? onNewTab(text) : onRename(d.file, text))} placeholder="name.ino, name.h or name.cpp" data-testid="newtab-name" />,
        <>
          <button className="ide-btn" onClick={close}>
            CANCEL
          </button>
          <button className="ide-btn primary" onClick={() => (close(), d.kind === 'newTab' ? onNewTab(text) : onRename(d.file, text))} data-testid="newtab-ok">
            OK
          </button>
        </>,
      );
    case 'boardSelect': {
      const list = unoBoards();
      return frame(
        'Select Other Board and Port',
        <div className="ide-boardsel">
          <div>
            <div className="ide-boardsel-title">BOARDS</div>
            <div className="ide-boardsel-item on">Arduino Uno</div>
          </div>
          <div>
            <div className="ide-boardsel-title">PORTS</div>
            {list.map((b) => (
              <div key={b.id} className={`ide-boardsel-item ${b.id === id ? 'on' : ''} ${unoConnected(b.id) ? '' : 'disabled'}`} onClick={() => unoConnected(b.id) && (ide.setBoard(b.id), close())}>
                {portOf(b.id)} Serial Port (USB) {unoConnected(b.id) ? '' : '— not plugged in'}
              </div>
            ))}
            {!list.length && <div className="muted small">No ports discovered</div>}
            <button className="ide-btn small" onClick={() => (connectNewUno(), close())} data-testid="connect-another">
              PLUG IN {list.length ? 'ANOTHER' : 'AN'} ARDUINO UNO
            </button>
          </div>
        </div>,
        <button className="ide-btn primary" onClick={close}>
          OK
        </button>,
      );
    }
    case 'about':
      return frame(
        'Arduino IDE',
        <div className="small">
          <p>
            <b>Simulated Arduino IDE</b> — reproduces the look and the workflow of Arduino IDE 2.3 (Verify, Upload, Library Manager, Serial Monitor/Plotter) inside the simulator. It is not the Arduino IDE and is not affiliated with Arduino.
          </p>
          <p>
            Build: sketches are prepared like arduino-cli does (merged tabs, prototypes, library discovery) and compiled by Clang/LLVM 22 (WebAssembly) against the simulator’s Arduino AVR core API. Messages follow avr-gcc 7.3; sizes are estimated. The ATmega328P is not emulated instruction by instruction: registers (PORTB, TCCR1A …) are not available, int is 32-bit, timing is the simulator’s.
          </p>
          <p>Platform: Arduino AVR Boards 1.8.6 (simulated) · Board: Arduino Uno · {connected ? `Port: ${port}` : 'no port'}</p>
        </div>,
        <button className="ide-btn primary" onClick={close}>
          OK
        </button>,
      );
  }
}
