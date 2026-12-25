// Singletons tying the store, the simulator and the Python runtime together.
import { useSyncExternalStore } from 'react';
import { Simulator } from '../engine/simulator';
import { PythonRuntime, type RunResult } from '../runtime/bridge';
import { McuRuntime, type McuRunResult } from '../runtime/mcu/mcuRuntime';
import { WbRulesEngine } from '../runtime/wb/wbRules';
import { boardDef, controllersIn, LANGUAGES, RUNNABLE_LANGUAGES } from '../engine/boards';
import { useApp } from './store';
import { lastProjectId, loadProject as idbLoad, migrate, saveProject } from './persist';
import { newProject } from '../engine/project';
import { attachSim } from '../catalog/examples';
import { getPart, hasPart } from '../engine/parts';
import { arrangeCircuit, layoutQuality, netSignature } from '../engine/layout';
import { translate } from '../i18n';
import { garbleText, useIde } from './ide';
import { compileSketch, type BrowserCompileResult } from '../runtime/arduino/compiler';
import { installedLibraries } from '../runtime/arduino/uno/installed';
import { uploadLog, uploadSyncError } from '../runtime/arduino/uno/toolchain';
import { pyErrorText } from '../i18n';

export const sim = new Simulator(useApp.getState().doc);
attachSim(() => sim);
let runtime: PythonRuntime | null = null;
let stdinResolve: ((s: string) => void) | null = null;

// keep the simulator in sync with the document
let lastDoc = useApp.getState().doc;
useApp.subscribe((s) => {
  if (s.doc !== lastDoc) {
    const replaced = s.doc.id !== lastDoc.id;
    lastDoc = s.doc;
    sim.setDoc(s.doc);
    if (replaced) {
      sim.resetSimulation();
      sim.clock.setSpeed(s.doc.sim?.speed ?? 1);
    }
  }
});

export function getRuntime(): PythonRuntime | null {
  return runtime;
}

export function startRuntime() {
  if (runtime) return runtime;
  const st = useApp.getState();
  if (typeof SharedArrayBuffer === 'undefined' || !(globalThis as any).crossOriginIsolated) {
    st.setRuntime('failed', 'This page is not cross-origin isolated, so SharedArrayBuffer is unavailable. Reload the page (the service worker enables isolation on the first load).');
    return null;
  }
  runtime = new PythonRuntime(
    sim,
    {
      stdout: (t) => useApp.getState().termWrite('out', t),
      stderr: (t) => useApp.getState().termWrite('err', t),
      state: (s, d) => useApp.getState().setRuntime(s, d),
      done: (r: RunResult, files) => onDone(r, files),
      stdinRequest: () =>
        new Promise<string>((resolve) => {
          stdinResolve = resolve;
          useApp.getState().setStdinPending(true);
          useApp.getState().setDock('terminal');
        }),
    },
    import.meta.env.BASE_URL,
  );
  return runtime;
}

export function submitStdin(text: string) {
  const r = stdinResolve;
  stdinResolve = null;
  useApp.getState().setStdinPending(false);
  useApp.getState().termWrite('in', text + '\n');
  r?.(text + '\n');
}

function onDone(r: RunResult, files: { name: string; content: string }[]) {
  const st = useApp.getState();
  st.setStdinPending(false);
  stdinResolve = null;
  const T = (s: string, p?: any) => translate(st.lang, s, p);
  if (r.status === 'ok') sim.pyEvent('end', 'program finished');
  else if (r.status === 'stopped') sim.pyEvent('end', 'program stopped by the user');
  else if (r.error) sim.pyEvent('error', `${r.error.type}${r.error.line ? ` at ${r.error.file}:${r.error.line}` : ''}: ${r.error.message.split('\n').pop()}`);
  if (r.status === 'ok') st.termWrite('sys', `\n${T('Program finished.')}\n`);
  else if (r.status === 'stopped') st.termWrite('sys', `\n${T('Program stopped.')}\n`);
  else if (r.error) {
    st.setPyError({ ...r.error });
    const hint = pyErrorText(st.lang, r.error.type);
    if (hint) st.termWrite('sys', `💡 ${hint}\n`);
    st.setDock('terminal');
  }
  // files the program created or changed (data logs, settings) appear in the explorer
  if (files.length) {
    const doc = useApp.getState().doc;
    let fs = doc.files.slice();
    for (const f of files) {
      if (!/\.(py|txt|json|csv|log|html|md)$/i.test(f.name)) continue;
      const i = fs.findIndex((x) => x.name === f.name);
      if (i >= 0) fs[i] = { ...fs[i], content: f.content };
      else fs.push(f);
    }
    useApp.getState().setDoc({ ...doc, files: fs });
  }
}

// ------------------------------------------------------------ microcontroller programs
const mcuRuntimes = new Map<string, McuRuntime>();

/** microcontrollers (not the Raspberry Pi) placed in the project that have a runnable program */
export function mcuControllers() {
  const doc = useApp.getState().doc;
  return controllersIn(doc).filter((c) => c.type !== 'rpi5' && doc.controllers?.[c.id] && RUNNABLE_LANGUAGES.includes(doc.controllers[c.id].language));
}

export function getMcuRuntime(id: string) {
  return mcuRuntimes.get(id) ?? null;
}

function mcuRuntime(id: string): McuRuntime {
  let rt = mcuRuntimes.get(id);
  if (!rt) {
    rt = new McuRuntime(
      sim,
      id,
      {
        stdout: (t) => {
          useApp.getState().termWrite('out', t, id);
          if (useIde.getState().board === id) {
            const ide = useIde.getState();
            ide.appendMonitor(ide.boardBaud && ide.monitorBaud !== ide.boardBaud ? garbleText(t) : t);
          }
        },
        baud: (b) => {
          if (useIde.getState().board === id) useIde.getState().set('boardBaud', b);
        },
        stderr: (t) => useApp.getState().termWrite('err', t, id),
        state: (s, d) => useApp.getState().setMcu(id, { state: s, detail: d ?? useApp.getState().mcu[id]?.detail ?? '' }),
        done: (r) => onMcuDone(id, r),
      },
      import.meta.env.BASE_URL,
    );
    mcuRuntimes.set(id, rt);
  }
  return rt;
}

function onMcuDone(id: string, r: McuRunResult) {
  const st = useApp.getState();
  if (r.error?.type === 'CompileError' && isUno(id)) {
    // the Arduino IDE shows build errors in its Output panel
    st.termWrite('err', r.error.traceback ?? r.error.message, id);
    return;
  }
  const T = (s: string, p?: any) => translate(st.lang, s, p);
  if (r.status === 'ok') st.termWrite('sys', `\n${T('Program finished.')}\n`, id);
  else if (r.status === 'stopped') st.termWrite('sys', `\n${T('Program stopped.')}\n`, id);
  else if (r.status === 'reset') {
    st.termWrite('sys', `\n${T('Board reset — restarting the program…')}\n`, id);
    setTimeout(() => void runController(id, false), 300);
  } else if (r.error) {
    st.setPyError({ ...r.error });
    const hint = pyErrorText(st.lang, r.error.type);
    if (hint) st.termWrite('sys', `💡 ${hint}\n`, id);
    st.setDock('terminal');
  }
}

// ------------------------------------------------------------ Wiren Board (wb-rules)
const wbEngines = new Map<string, WbRulesEngine>();

export function getWbEngine(id: string) {
  return wbEngines.get(id) ?? null;
}

function wbEngine(id: string) {
  let e = wbEngines.get(id);
  if (!e) {
    e = new WbRulesEngine(sim, id, {
      log: (level, text) => useApp.getState().termWrite(level === 'error' ? 'err' : 'out', text + '\n', id),
    });
    wbEngines.set(id, e);
  }
  return e;
}

/** driver messages of every Wiren Board go to the terminal, tagged with the controller */
function attachWbLogs() {
  for (const w of sim.wb.values()) {
    if (w.onLog) continue;
    w.onLog = (l) => useApp.getState().termWrite(l.level === 'error' ? 'err' : 'sys', `[${l.src}] ${l.msg}\n`, w.id);
  }
}

async function runRules(id: string, clearError: boolean) {
  const st = useApp.getState();
  const prog = st.doc.controllers?.[id];
  if (!prog) return;
  if (clearError) st.setPyError(null);
  const e = wbEngine(id);
  e.stop();
  st.setMcu(id, { state: 'loading', detail: 'Starting wb-rules…' });
  st.termWrite('sys', `--- Wiren Board 7.4 · wb-rules (QuickJS) · ${prog.main} ---\n`, id);
  sim.controllerStart(id);
  sim.pyEvent('run', `${id}: wb-rules ${prog.main}`);
  // wb-rules runs on the controller: it starts once the board has booted. Booting resets the MQTT
  // broker, so an engine started earlier would lose its subscriptions and never see a value.
  const wb = sim.wb.get(id);
  for (let waited = 0; wb && !wb.booted() && waited < 5000; waited += 20) await new Promise((r) => setTimeout(r, 20));
  const r = await e.start(useApp.getState().doc.files, prog.main);
  if (!r.ok) {
    sim.controllerEnd(id);
    st.setMcu(id, { state: 'idle', detail: '' });
    onMcuDone(id, { status: 'error', error: r.error });
    return;
  }
  st.setMcu(id, { state: 'running', detail: 'wb-rules (QuickJS)' });
}

function stopRules(id: string) {
  const e = wbEngines.get(id);
  if (!e?.running && useApp.getState().mcu[id]?.state !== 'running') return;
  e?.stop();
  sim.controllerEnd(id);
  useApp.getState().setMcu(id, { state: 'idle', detail: '' });
  onMcuDone(id, { status: 'stopped' });
}

/** Run the program of one microcontroller (ESP32 …) or controller (Wiren Board). */
export async function runController(id: string, clearError = true) {
  const st = useApp.getState();
  if (st.doc.controllers?.[id]?.language === 'wbrules') return runRules(id, clearError);
  if (typeof SharedArrayBuffer === 'undefined' || !(globalThis as any).crossOriginIsolated) {
    st.termWrite('err', translate(st.lang, 'This page is not cross-origin isolated, so SharedArrayBuffer is unavailable. Reload the page (the service worker enables isolation on the first load).') + '\n', id);
    return;
  }
  const doc = st.doc;
  const comp = doc.components.find((c) => c.id === id);
  const prog = doc.controllers?.[id];
  if (!comp || !prog) return;
  const file = doc.files.find((f) => f.name === prog.main);
  if (!file) {
    st.termWrite('err', `${translate(st.lang, 'Main file not found: {f}', { f: prog.main })}\n`, id);
    return;
  }
  if (clearError) st.setPyError(null);
  const rt = mcuRuntime(id);
  if (rt.busy) await rt.stop();
  const def = boardDef(comp.type)!;
  st.termWrite('sys', `--- ${def.model} · ${LANGUAGES[prog.language].label} · ${prog.main} ---\n`, id);
  sim.pyEvent('run', `${id}: ${prog.main}`);
  await rt.run(prog.language, useApp.getState().doc.files, prog.main);
}

export async function stopController(id: string) {
  if (wbEngines.has(id)) stopRules(id);
  await mcuRuntimes.get(id)?.stop();
}

/** EN button: stop the program and start it again from the beginning */
export async function resetController(id: string) {
  await stopController(id);
  useApp.getState().termWrite('sys', `${translate(useApp.getState().lang, 'Board reset — restarting the program…')}\n`, id);
  await runController(id);
}

/** Run every program in the project: the Raspberry Pi's and each microcontroller's. */
export async function runProgram() {
  const st = useApp.getState();
  const mcus = mcuControllers();
  // without a Raspberry Pi in an ESP32 project, only the ESP32 programs run
  const piPresent = st.doc.components.some((c) => c.type === 'rpi5');
  if (mcus.length && !piPresent) {
    st.termClear();
    await Promise.all(mcus.map((c) => runController(c.id)));
    return;
  }
  const rt = startRuntime();
  if (!rt) return;
  // finish the previous run first so its "stopped" message lands before the new prompt
  if (rt.state === 'running' || rt.state === 'stopping') await rt.stop();
  st.setPyError(null);
  st.termClear();
  st.termWrite('sys', `$ python3 ${st.doc.mainFile}\n`);
  sim.pyEvent('run', `python3 ${st.doc.mainFile}`);
  if (rt.state === 'loading') st.termWrite('sys', translate(st.lang, 'Python is still loading — the program will start in a moment…') + '\n');
  for (const c of mcus) void runController(c.id, false);
  await rt.run(st.doc.files, st.doc.mainFile);
}

export async function stopProgram() {
  for (const id of wbEngines.keys()) stopRules(id);
  await Promise.all([runtime?.stop(), ...[...mcuRuntimes.values()].map((r) => r.stop())]);
}

export function resetSimulation() {
  sim.resetSimulation();
}

let ffTimer: any = null;
/** Run the clock at 600x until `toMs`; events keep their order because Python runs at the same accelerated rate. */
export function fastForward(toMs: number) {
  clearInterval(ffTimer);
  sim.clock.setSpeed(600);
  useApp.setState({ ff: toMs });
  ffTimer = setInterval(() => {
    if (sim.clock.nowMs() >= toMs) cancelFastForward();
  }, 15);
}

export function cancelFastForward() {
  clearInterval(ffTimer);
  ffTimer = null;
  sim.clock.setSpeed(useApp.getState().speed);
  useApp.setState({ ff: null });
}

export function setSpeed(s: number) {
  sim.clock.setSpeed(s);
  useApp.getState().setSpeed(s);
  const d = useApp.getState().doc;
  useApp.getState().setDoc({ ...d, sim: { ...d.sim, speed: s } }, { markDirty: true });
}

// ------------------------------------------------------------ react binding
let ver = 0;
let scheduled = false;
const subs = new Set<() => void>();
sim.subscribe(() => {
  if (scheduled) return;
  scheduled = true;
  const raf = typeof requestAnimationFrame !== 'undefined' ? requestAnimationFrame : (f: () => void) => setTimeout(f, 16);
  raf(() => {
    scheduled = false;
    ver = sim.version;
    for (const s of subs) s();
  });
});

/** Re-render when the simulation state changes (at most once per animation frame). */
export function useSimVersion() {
  return useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    () => ver,
  );
}

// ------------------------------------------------------------ main loop + autosave
let tickTimer: any = null;
export function startLoop() {
  if (tickTimer) return;
  tickTimer = setInterval(() => {
    sim.tick();
    attachWbLogs();
    for (const [id, e] of wbEngines) {
      if (!e.running) {
        // the controller lost power while the rules were running
        if (useApp.getState().mcu[id]?.state === 'running') stopRules(id);
        continue;
      }
      e.poll();
    }
  }, 40);
}

let saveTimer: any = null;
useApp.subscribe((s, prev) => {
  if (s.doc !== prev.doc && s.dirty && !s.testing) {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => void saveNow(), 1200);
  }
});

export async function saveNow() {
  const st = useApp.getState();
  try {
    await saveProject(st.doc);
    useApp.setState({ dirty: false, savedAt: Date.now() });
    if (useApp.getState().doc === st.doc) clearRecovery();
  } catch (e) {
    console.warn('save failed', e);
  }
}

// ------------------------------------------------------------ crash / refresh recovery
// IndexedDB writes are asynchronous and may not finish while the page unloads, so
// unsaved changes are also written synchronously to localStorage on the way out.
const RECOVERY_KEY = 'rpi5sim.recovery';

export function writeRecovery() {
  const st = useApp.getState();
  if (!st.dirty || st.testing) return;
  try {
    localStorage.setItem(RECOVERY_KEY, JSON.stringify({ at: Date.now(), doc: st.doc }));
  } catch {
    // storage full or unavailable: the regular autosave still runs
  }
}

function clearRecovery() {
  try {
    localStorage.removeItem(RECOVERY_KEY);
  } catch {
    // ignore
  }
}

function readRecovery(): { at: number; doc: any } | null {
  try {
    const raw = localStorage.getItem(RECOVERY_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', writeRecovery);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && writeRecovery());
}

export async function restoreLast(): Promise<boolean> {
  const rec = readRecovery();
  if (rec?.doc && Array.isArray(rec.doc.components)) {
    const saved = await idbLoad(rec.doc.id).catch(() => null);
    // only when the snapshot is newer than what autosave stored
    if (!saved || (saved.updatedAt ?? 0) < rec.at) {
      useApp.getState().loadProject(migrate(rec.doc));
      useApp.setState({ dirty: true });
      await saveNow();
      useApp.getState().showToast(translate(useApp.getState().lang, 'Recovered unsaved changes from the last session.'));
      return true;
    }
    clearRecovery();
  }
  const id = await lastProjectId();
  if (!id) return false;
  const d = await idbLoad(id);
  if (!d) return false;
  useApp.getState().loadProject(d);
  return true;
}

// expose for automated tests and debugging
(globalThis as any).__rpi5sim = { sim, useApp, runProgram, stopProgram, getRuntime, runController, stopController, getMcuRuntime, getWbEngine, saveNow, newProject, migrate, arrangeCircuit, layoutQuality, netSignature };

// ------------------------------------------------------------ Arduino IDE (Arduino Uno)
export function isUno(id: string) {
  return useApp.getState().doc.components.some((c) => c.id === id && c.type === 'arduino_uno');
}

/** Unos placed in the project, in the order the IDE lists their ports (COM3, COM4 …) */
export function unoBoards() {
  return useApp.getState().doc.components.filter((c) => c.type === 'arduino_uno');
}

export function portOf(id: string) {
  const i = unoBoards().findIndex((c) => c.id === id);
  return i < 0 ? '' : `COM${3 + i}`;
}

/** the board is plugged into the PC: USB power selected, board present and not failed */
export function unoConnected(id: string) {
  const c = useApp.getState().doc.components.find((k) => k.id === id);
  return !!c && (c.props?.power ?? 'usb') === 'usb' && (c.props?.fault ?? 'none') !== 'power_fail';
}

/** add an Arduino Uno to the workspace (right of the existing parts) and connect the IDE to it */
export function connectNewUno(): string {
  const st = useApp.getState();
  // right of everything already on the canvas, so it never lands on another board
  const right = st.doc.components.map((c) => c.x + (hasPart(c.type) ? (c.rotation === 90 || c.rotation === 270 ? getPart(c.type).h : getPart(c.type).w) : 120));
  const top = st.doc.components.length ? Math.min(...st.doc.components.map((c) => c.y)) : 200;
  const x = right.length ? Math.max(...right) + 80 : 200;
  const id = st.addComponent('arduino_uno', Math.round(x / 10) * 10, Math.round(top / 10) * 10);
  useIde.getState().setBoard(id);
  return id;
}

function sketchFiles(id: string) {
  const doc = useApp.getState().doc;
  const prog = doc.controllers?.[id];
  return { files: doc.files, main: prog?.main ?? `${id}/${id}.ino` };
}

let buildSeq = 0;

/** Verify (✓): build the sketch like arduino-cli and show the result in the Output panel */
export async function ideVerify(id: string, forUpload = false): Promise<BrowserCompileResult | null> {
  const ide = useIde.getState();
  if (ide.busy) return null;
  const seq = ++buildSeq;
  const { files, main } = sketchFiles(id);
  ide.setBusy(forUpload ? 'upload' : 'verify', 'Compiling sketch...');
  ide.setError(null);
  ide.setOutput('');
  ide.setBottom('output', true);
  const prog = ide.notify({ kind: 'progress', text: 'Compiling sketch...' });
  const r = await compileSketch(import.meta.env.BASE_URL, files, main, id, (t) => useIde.getState().set('progress', t), { installed: installedLibraries.get(), verbose: useIde.getState().prefs.verboseCompile });
  useIde.getState().dismiss(prog);
  if (seq !== buildSeq) return null;
  const st = useIde.getState();
  st.appendOutput(r.log);
  if (!r.ok) {
    st.setBusy(null);
    if (r.error?.file && r.error?.line) st.setError({ file: r.error.file, line: r.error.line, col: r.error.col ?? 1 });
    st.notify({ kind: 'error', text: `Compilation error: ${r.error?.message ?? 'exit status 1'}` }, 8000);
    return r;
  }
  st.set('sizes', r.sizes ?? null);
  if (!forUpload) {
    st.setBusy(null);
    st.notify({ kind: 'info', text: 'Done compiling.' }, 4000);
  }
  return r;
}

/** Upload (→): build, then "flash" the virtual board through its bootloader and start the sketch */
export async function ideUpload(id: string) {
  if (useIde.getState().busy) return;
  const port = portOf(id);
  if (!unoConnected(id)) {
    const r = await ideVerify(id, true);
    if (!r?.ok) return;
    const st = useIde.getState();
    st.setBusy(null);
    st.appendOutput('Failed uploading: no upload port provided\n');
    st.notify({ kind: 'error', text: 'Failed uploading: no upload port provided' }, 8000);
    return;
  }
  const r = await ideVerify(id, true);
  if (!r?.ok || !r.wasm) return;
  const st = useIde.getState();
  st.set('progress', 'Uploading...');
  const prog = st.notify({ kind: 'progress', text: 'Uploading...' });
  const rt = mcuRuntime(id);
  if (rt.busy) await rt.stop();
  // the board resets into the bootloader (Optiboot) for the upload: the program stops meanwhile
  await new Promise((res) => setTimeout(res, 350 + Math.min(1800, (r.sizes?.flash ?? 1000) / 12)));
  useIde.getState().dismiss(prog);
  // the bootloader listens on D0: something wired to it that drives the line breaks the sync
  if (d0Driven(id)) {
    st.appendOutput(uploadSyncError(port));
    st.setBusy(null);
    st.notify({ kind: 'error', text: 'Failed uploading: uploading error: exit status 1' }, 8000);
    return;
  }
  if (useIde.getState().prefs.verboseUpload) st.appendOutput('\n' + uploadLog(port, r.sizes?.flash ?? 0));
  st.setBusy(null);
  st.notify({ kind: 'info', text: 'Done uploading.' }, 4000);
  const app = useApp.getState();
  app.termWrite('sys', `--- Arduino Uno on ${port} · sketch uploaded (${r.sizes?.flash ?? '?'} bytes) ---\n`, id);
  sim.pyEvent('run', `${id}: upload ${sketchFiles(id).main}`);
  useIde.getState().set('boardBaud', 0);
  await rt.run('arduino', useApp.getState().doc.files, sketchFiles(id).main, { wasm: r.wasm });
}

function d0Driven(id: string) {
  const netId = sim.net.boardNet.get(id)?.get(0);
  if (netId === undefined) return false;
  return [...sim.net.nets[netId].comps].some((c) => c !== id && c !== undefined && !['resistor', 'led', 'button', 'breadboard'].includes(useApp.getState().doc.components.find((k) => k.id === c)?.type ?? ''));
}

/** RESET button: the sketch in flash starts again from the beginning (the Serial Monitor stays open) */
export async function ideReset(id: string) {
  const rt = mcuRuntime(id);
  const wasm = rt.flashed;
  if (rt.busy) await rt.stop();
  if (!wasm || !unoConnected(id)) return;
  useIde.getState().set('boardBaud', 0);
  await new Promise((res) => setTimeout(res, 120));
  await rt.run('arduino', useApp.getState().doc.files, sketchFiles(id).main, { wasm });
}

/** Serial Monitor → board */
export function ideSerialSend(id: string, text: string) {
  const rt = mcuRuntimes.get(id);
  if (!rt) return;
  rt.serialSend([...new TextEncoder().encode(text)], useIde.getState().monitorBaud);
}

export function ideRunning(id: string) {
  return mcuRuntimes.get(id)?.state === 'running';
}
