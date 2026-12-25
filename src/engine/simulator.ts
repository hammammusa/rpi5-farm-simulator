import { SimClock } from './clock';
import { WbSystem } from './wb/wbSystem';
import { VirtualNetwork } from './wb/network';
import { FarmModel, type ActuatorDrive, type FarmRole } from './farm';
import { buildNetlist, type Netlist } from './netlist';
import { BCM_TO_PHYS, defaultPull, I2C1, ONEWIRE_DEFAULT_PIN, SPI0, UART_PORTS, parsePinSpec } from './pi5';
import { getPart, hasPart, pinsOf, withDefaults, type PartManifest, type PostCtx, type SimView, type StampCtx } from './parts';
import { Circuit, GND, solve, type Solution } from './solver';
import type { ComponentInstance, GpioRuntime, Issue, PinPattern, ProjectDoc, Severity } from './types';
import { hasPullupResistor, validateStatic } from './validate';
import type { DeviceHost, DeviceModel } from './devices/device';
import { Bme280 } from './devices/bme280';
import { Mcp3008 } from './devices/mcp3008';
import { Bh1750 } from './devices/bh1750';
import { Hd44780 } from './devices/hd44780';
import { Ssd1306 } from './devices/ssd1306';
import { Mhz19 } from './devices/mhz19';
import { NextionRuntime } from './devices/nextion';
import { SerialTerminal } from './devices/serialTerm';
import { boardDef } from './boards';
import { ControllerIO, freshPin } from './controllers';

export interface EvalResult {
  c: Circuit;
  sol: Solution;
  nodeOf: Map<number, number>;
  vis: Map<string, Record<string, any>>;
  issues: Issue[];
}

export interface UartLogEntry {
  t: number;
  port: string;
  dir: 'tx' | 'rx';
  bytes: number[];
  peer: string;
  note?: string;
}

export interface SimLog {
  t: number;
  level: 'info' | 'warn' | 'error';
  msg: string;
}

export type PyEvent =
  | { k: 'edge'; pin: number; v: 0 | 1; t: number }
  | { k: 'http'; id: number; method: string; path: string; query: string; body: string; headers: Record<string, string> }
  | { k: 'stop' };

export class SimError extends Error {
  constructor(public pyType: string, message: string) {
    super(message);
  }
}

const UART_CANON: Record<string, string> = { '/dev/serial0': 'UART0', '/dev/ttyAMA0': 'UART0', '/dev/ttyAMA1': 'UART1', '/dev/ttyAMA2': 'UART2', '/dev/ttyAMA3': 'UART3', '/dev/ttyAMA4': 'UART4' };
const I2C_LEGACY = new Set(['bme280', 'bh1750', 'lcd1602_i2c', 'oled_ssd1306']);
const UART_LEGACY = new Set(['nextion', 'mhz19b', 'usb_serial']);
const isI2C = (type: string) => I2C_LEGACY.has(type) || (hasPart(type) && getPart(type).bus === 'i2c');
const isUART = (type: string) => UART_LEGACY.has(type) || (hasPart(type) && getPart(type).bus === 'uart');
const isSPI = (type: string) => type === 'mcp3008' || (hasPart(type) && getPart(type).bus === 'spi');
/** DHT-family single-wire sensors and their protocol variant */
export const DHT_TYPES: Record<string, 'DHT11' | 'DHT22'> = { dht22: 'DHT22', am2302: 'DHT22', dht11: 'DHT11' };

export interface BusLogEntry {
  t: number;
  bus: 'I2C1' | 'SPI0';
  addr: string;
  dir: 'w' | 'r' | 'x';
  bytes: number[];
  peer: string;
  note?: string;
}

function freshGpio(bcm: number): GpioRuntime {
  return { bcm, mode: 'input', value: 0, pull: defaultPull(bcm), pwmFreq: 0, pwmDuty: 0, pattern: null };
}

function gauss() {
  let u = 0;
  let v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function hash12(s: string) {
  let h1 = 0x811c9dc5;
  let h2 = 0x1234567;
  for (let i = 0; i < s.length; i++) {
    h1 = Math.imul(h1 ^ s.charCodeAt(i), 16777619) >>> 0;
    h2 = Math.imul(h2 + s.charCodeAt(i), 2246822519) >>> 0;
  }
  return (h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0')).slice(0, 12);
}

export class Simulator {
  /** seconds a finished program keeps its devices open (set by automatic checks) */
  holdOnExit = 0;
  /** GPIO lines released by the program so far (closing devices; all of them at exit) */
  releases = 0;
  doc!: ProjectDoc;
  net!: Netlist;
  clock: SimClock;
  farm: FarmModel;
  gpio: GpioRuntime[] = Array.from({ length: 28 }, (_, i) => freshGpio(i));
  /** I/O state of every programmable controller other than the Pi, keyed by component id */
  controllers = new Map<string, ControllerIO>();
  rt = new Map<string, Record<string, any>>();
  vis = new Map<string, Record<string, any>>();
  issues: Issue[] = [];
  devices = new Map<string, DeviceModel>();
  claims = new Map<number, string>();
  /** open UARTs: the Pi's by canonical name (UART0…), a microcontroller's as "<id>:UART<n>" */
  uarts = new Map<string, { baud: number; port: string; ctrl?: string; tx?: number; rx?: number }>();
  /** Wiren Board controllers: MQTT broker + drivers, by component id */
  wb = new Map<string, WbSystem>();
  /** Wi-Fi stations and MQTT sessions of the microcontrollers */
  network = new VirtualNetwork(this);
  rxq = new Map<string, { t: number; b: number }[]>();
  events: PyEvent[] = [];
  watchers = new Map<number, { last: 0 | 1 | null; bounceMs: number; lastEdgeT: number; pulse: boolean }>();
  uartLog: UartLogEntry[] = [];
  busLog: BusLogEntry[] = [];
  /** live sensor readings returned to Python (protocol / sensor monitor) */
  readLog: { t: number; comp: string; what: string; value: string }[] = [];
  /** what the Python program did, in order (run/stop, imports, pin claims, bus opens, errors) */
  pyEvents: { t: number; kind: 'run' | 'import' | 'gpio' | 'bus' | 'error' | 'end'; msg: string }[] = [];
  logs: SimLog[] = [];
  running = false;
  piPowered = true;
  version = 0;
  onPythonEvent: () => void = () => {};
  private listeners = new Set<() => void>();
  private main: EvalResult | null = null;
  private noise = new Map<string, number>();
  private powerState = new Map<string, boolean>();
  private lastTick = 0;
  private topoKey = '';
  private wiringKey = '';
  private notifyQueued = false;

  constructor(doc: ProjectDoc, startMs = Date.now()) {
    this.clock = new SimClock(startMs);
    this.farm = new FarmModel(doc.farm, this.clock.now());
    this.setDoc(doc);
    this.lastTick = this.clock.now();
  }

  // ------------------------------------------------------------ subscriptions
  subscribe(fn: () => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  notify() {
    this.version++;
    if (this.notifyQueued) return;
    this.notifyQueued = true;
    queueMicrotask(() => {
      this.notifyQueued = false;
      for (const l of this.listeners) l();
    });
  }

  log(msg: string, level: SimLog['level'] = 'info') {
    this.logs.push({ t: this.clock.now(), level, msg });
    if (this.logs.length > 400) this.logs.splice(0, this.logs.length - 400);
    this.notify();
  }

  // ------------------------------------------------------------ document
  setDoc(doc: ProjectDoc) {
    this.doc = doc;
    this.net = buildNetlist(doc);
    const key = JSON.stringify([doc.components.map((c) => [c.id, c.type, c.x, c.y, c.rotation]), doc.wires.map((w) => [w.from, w.to])]);
    if (key !== this.topoKey) {
      this.topoKey = key;
      for (const r of this.rt.values()) {
        delete r.trip3v3;
        delete r.trip5v;
        delete r.tripped;
      }
    }
    // warnings found while the program runs describe the circuit as it was: after a rewiring
    // they are dropped and come back on the next failing access if the problem is still there
    const wiring = JSON.stringify([doc.components.map((c) => [c.id, c.type]), doc.wires.map((w) => [w.from, w.to])]);
    if (wiring !== this.wiringKey) {
      this.wiringKey = wiring;
      if (this.runtimeIssues.size) this.runtimeIssues.clear();
    }
    const ids = new Set(doc.components.map((c) => c.id));
    for (const id of [...this.rt.keys()]) if (!ids.has(id)) this.rt.delete(id);
    for (const c of doc.components) {
      if (c.type === 'rpi5' || this.controllers.get(c.id)?.def.type === c.type) continue;
      const def = boardDef(c.type);
      if (def) this.controllers.set(c.id, new ControllerIO(c.id, def));
    }
    for (const id of [...this.controllers.keys()]) if (!ids.has(id) || this.comp(id)?.type === 'rpi5') this.controllers.delete(id);
    for (const c of doc.components) if (c.type === 'wb74' && !this.wb.has(c.id)) this.wb.set(c.id, new WbSystem(this, c.id));
    for (const id of [...this.wb.keys()]) if (this.comp(id)?.type !== 'wb74') this.wb.delete(id);
    for (const id of [...this.devices.keys()]) if (!ids.has(id)) this.devices.delete(id);
    this.farm.cfg = doc.farm;
    this.evaluate();
  }

  comp(id: string) {
    return this.doc.components.find((c) => c.id === id);
  }
  propsOf(c: ComponentInstance) {
    return withDefaults(getPart(c.type), c.props);
  }
  rtOf(id: string) {
    let r = this.rt.get(id);
    if (!r) {
      r = {};
      this.rt.set(id, r);
    }
    return r;
  }
  pi() {
    return this.net.piId ? this.comp(this.net.piId) ?? null : null;
  }
  piProps() {
    const p = this.pi();
    return p ? this.propsOf(p) : null;
  }

  // ------------------------------------------------------------ sensor values
  sensorValue(c: ComponentInstance, key: string): number {
    const m = getPart(c.type);
    const props = this.propsOf(c);
    const fk = m.farmKeys?.[key];
    let base = props.source === 'farm' && fk && this.doc.farm.enabled ? this.farm.read(fk) : Number(props[key]);
    if (!Number.isFinite(base)) base = 0;
    const r = this.rtOf(c.id);
    const fault = props.fault ?? 'none';
    if (fault === 'stuck') {
      r.stuck ??= {};
      if (r.stuck[key] === undefined) r.stuck[key] = base;
      return r.stuck[key];
    }
    delete r.stuck;
    if (fault === 'noise') {
      const nk = `${c.id}.${key}`;
      let n = this.noise.get(nk);
      if (n === undefined) {
        n = gauss() * (m.noise?.[key] ?? 0.05 * Math.abs(base));
        this.noise.set(nk, n);
      }
      return base + n;
    }
    return base;
  }

  // ------------------------------------------------------------ solving
  /** every PWM output with a duty strictly between 0 and 1 that drives a wired pin (Pi and other controllers) */
  private pwmChannels(): { key: string; g: GpioRuntime }[] {
    const out: { key: string; g: GpioRuntime }[] = [];
    for (const g of this.gpio) if (g.mode === 'pwm' && g.pwmDuty > 0 && g.pwmDuty < 1 && this.net.gpioNet.has(g.bcm)) out.push({ key: `pi:${g.bcm}`, g });
    for (const [id, io] of this.controllers) {
      const nets = this.net.boardNet.get(id);
      for (const g of io.pins.values()) if (g.mode === 'pwm' && g.pwmDuty > 0 && g.pwmDuty < 1 && nets?.has(g.bcm)) out.push({ key: `${id}:${g.bcm}`, g });
    }
    return out;
  }

  private timeVarying(): boolean {
    if (this.pwmChannels().length) return true;
    for (const c of this.doc.components) {
      const m = hasPart(c.type) ? getPart(c.type) : null;
      if (m?.pulse && m.pulse.hz((k) => this.sensorValue(c, k), this.vis.get(c.id)) > 0) return true;
      if (this.rt.get(c.id)?.echoUntil && this.rt.get(c.id)!.echoUntil > this.clock.now()) return true;
      // a running hold timer (PIR) changes the output later without any other event; keep
      // evaluating a little past its end so the main evaluation always sees OUT fall
      const hold = this.rt.get(c.id)?.holdUntil;
      if (hold !== undefined && this.clock.now() < hold + 1) return true;
    }
    return false;
  }

  private defaultLevel(bcm: number): 0 | 1 {
    const g = this.gpio[bcm];
    if (g.mode === 'pwm') return g.pwmDuty >= 0.5 ? 1 : 0;
    return g.value;
  }

  private instantLevels(t: number): Map<string, 0 | 1> {
    const m = new Map<string, 0 | 1>();
    for (const g of this.gpio) {
      if (g.mode === 'pwm' && g.pwmFreq > 0) m.set(`pi:${g.bcm}`, (t * g.pwmFreq) % 1 < g.pwmDuty ? 1 : 0);
    }
    for (const [id, io] of this.controllers)
      for (const g of io.pins.values()) if (g.mode === 'pwm' && g.pwmFreq > 0) m.set(`${id}:${g.bcm}`, (t * g.pwmFreq) % 1 < g.pwmDuty ? 1 : 0);
    return m;
  }

  /** level of a controller pin outside the PWM phase being solved */
  private pinDefault(g: GpioRuntime): 0 | 1 {
    if (g.mode === 'pwm') return g.pwmDuty >= 0.5 ? 1 : 0;
    return g.value;
  }

  /** levels: PWM phase per pin, keyed "pi:<bcm>" for the Pi and "<component id>:<pin>" for other controllers */
  solveOnce(levels: Map<string, 0 | 1>, t: number, collect = true): EvalResult {
    const c = new Circuit(0);
    const nodeOf = new Map<number, number>();
    const grounds = this.net.groundNets;
    const nodeOfNet = (netId: number) => {
      if (netId < 0) {
        c.n++;
        return c.n - 1;
      }
      if (grounds.has(netId)) return GND;
      let n = nodeOf.get(netId);
      if (n === undefined) {
        n = c.n++;
        nodeOf.set(netId, n);
      }
      return n;
    };
    const view: SimView = {
      now: t,
      gpio: (b) => this.gpio[b],
      phaseLevel: (b) => levels.get(`pi:${b}`) ?? this.defaultLevel(b),
      pin: (board, num) => this.controllers.get(board)?.pin(num) ?? null,
      pinPhase: (board, num) => {
        const g = this.controllers.get(board)?.pin(num);
        return g ? levels.get(`${board}:${num}`) ?? this.pinDefault(g) : 0;
      },
      boardRunning: (board) => !!this.controllers.get(board)?.running,
      farm: this.farm.state,
      piPowered: this.piPowered,
    };
    const ctxs: { m: PartManifest; ctx: StampCtx }[] = [];
    for (const comp of this.doc.components) {
      if (!hasPart(comp.type)) continue;
      const m = getPart(comp.type);
      const props = this.propsOf(comp);
      const rt = this.rtOf(comp.id);
      const pinIds = new Set(pinsOf(m, props).map((p) => p.id));
      const netOfPin = (pin: string) => (pinIds.has(pin) ? this.net.netOf({ comp: comp.id, pin }) : -1);
      const ctx: StampCtx = {
        comp,
        props,
        rt,
        fault: props.fault ?? 'none',
        sim: view,
        c,
        node: (pin) => nodeOfNet(netOfPin(pin)),
        newNode: () => c.n++,
        connected: (pin) => {
          const n = netOfPin(pin);
          if (n < 0) return false;
          for (const id of this.net.nets[n].comps) if (id !== comp.id) return true;
          return false;
        },
        gpioOf: (pin) => {
          if (comp.type === 'rpi5') return null;
          const n = netOfPin(pin);
          if (n < 0) return null;
          for (const [b, nn] of this.net.gpioNet) if (nn === n) return b;
          return null;
        },
        R: (tag, a, b, r) => void c.addR(comp.id, tag, a, b, r),
        V: (tag, a, b, v, rint, imax) => void c.addV(comp.id, tag, a, b, v, rint, imax),
        D: (tag, a, b, vf, rd) => void c.addD(comp.id, tag, a, b, vf, rd),
        SW: (tag, a, b, ron, ctl) => void c.addSW(comp.id, tag, a, b, ron, ctl),
        I: (tag, a, b, i) => void c.addI(comp.id, tag, a, b, i),
        id: (tag) => `${comp.id}:${tag}`,
        value: (key) => this.sensorValue(comp, key),
      };
      try {
        m.stamp?.(ctx);
      } catch (e) {
        console.error('stamp failed', comp.type, e);
      }
      ctxs.push({ m, ctx });
    }
    const sol = solve(c);
    const vis = new Map<string, Record<string, any>>();
    const issues: Issue[] = [];
    if (collect) {
      for (const { m, ctx } of ctxs) {
        if (!m.post) continue;
        const comp = ctx.comp;
        const pctx: PostCtx = {
          ...ctx,
          sol,
          volt: (pin) => sol.volt(ctx.node(pin)),
          cur: (tag) => sol.cur(`${comp.id}:${tag}`),
          issue: (code: string, severity: Severity, params?: Record<string, string | number>, pins?: string[]) => {
            issues.push({
              code,
              severity,
              params,
              comps: [comp.id],
              pins: pins?.map((p) => ({ comp: comp.id, pin: p })),
              key: `${code}|${comp.id}|${JSON.stringify(params ?? {})}`,
            });
          },
        } as PostCtx;
        // volt() must not allocate nodes for unconnected pins on every call
        const nodeCache = new Map<string, number>();
        pctx.volt = (pin: string) => {
          let n = nodeCache.get(pin);
          if (n === undefined) {
            const netId = this.net.netOf({ comp: comp.id, pin });
            n = grounds.has(netId) ? GND : nodeOf.get(netId) ?? -2;
            nodeCache.set(pin, n);
          }
          return n === -2 ? 0 : sol.volt(n);
        };
        pctx.node = (pin: string) => {
          const netId = this.net.netOf({ comp: comp.id, pin });
          return grounds.has(netId) ? GND : nodeOf.get(netId) ?? -2;
        };
        try {
          vis.set(comp.id, m.post(pctx));
        } catch (e) {
          console.error('post failed', comp.type, e);
        }
      }
    }
    return { c, sol, nodeOf, vis, issues };
  }

  /** Full evaluation at simulation time t: farm catch-up, solve (PWM phase-averaged), visuals, issues, events. */
  evaluate(t = this.clock.now()) {
    this.farm.advanceTo(t);
    this.noise.clear();
    const pwm = this.pwmChannels().slice(0, 3);
    const combos: { levels: Map<string, 0 | 1>; w: number }[] = [];
    const n = 1 << pwm.length;
    for (let mask = 0; mask < n; mask++) {
      const levels = new Map<string, 0 | 1>();
      let w = 1;
      pwm.forEach(({ key, g }, i) => {
        const hi = (mask >> i) & 1;
        levels.set(key, hi ? 1 : 0);
        w *= hi ? g.pwmDuty : 1 - g.pwmDuty;
      });
      combos.push({ levels, w });
    }
    let results: EvalResult[] = [];
    for (let pass = 0; pass < 4; pass++) {
      for (const r of this.rt.values()) r.dirty = false;
      results = combos.map((cmb) => this.solveOnce(cmb.levels, t));
      if (![...this.rt.values()].some((r) => r.dirty)) break;
    }
    // weighted merge of visual state
    const vis = new Map<string, Record<string, any>>();
    for (const comp of this.doc.components) {
      const parts = results.map((r, i) => ({ v: r.vis.get(comp.id), w: combos[i].w })).filter((p) => p.v);
      if (parts.length) vis.set(comp.id, mergeVis(parts as { v: Record<string, any>; w: number }[]));
    }
    this.vis = vis;
    this.main = results[results.length - 1];
    const seen = new Set<string>();
    const issues: Issue[] = [];
    for (const r of results)
      for (const i of r.issues)
        if (!seen.has(i.key)) {
          seen.add(i.key);
          issues.push(i);
        }
    for (const i of validateStatic(this)) if (!seen.has(i.key)) {
      seen.add(i.key);
      issues.push(i);
    }
    this.issues = issues;
    this.updateDrives();
    this.updateDevicePower(t);
    this.detectEdges(t);
    this.detectControllerEdges(t);
    this.notify();
  }

  /** latest (all-PWM-high) solution, used for validation helpers */
  mainResult() {
    if (!this.main) this.evaluate();
    return this.main!;
  }

  nodeOfNet(netId: number, r = this.mainResult()) {
    if (this.net.groundNets.has(netId)) return GND;
    return r.nodeOf.get(netId) ?? null;
  }

  netVoltage(netId: number): number | null {
    const r = this.mainResult();
    const n = this.nodeOfNet(netId, r);
    if (n === null) return null;
    return r.sol.volt(n);
  }

  private updateDrives() {
    const drives: ActuatorDrive[] = [];
    for (const c of this.doc.components) {
      const props = this.propsOf(c);
      const role = props.role as FarmRole | undefined;
      if (!role || role === 'none') continue;
      const v = this.vis.get(c.id);
      if (!v) continue;
      drives.push({
        comp: c.id,
        role,
        run: Number(v.run) || 0,
        rate: Number(props.rate) || 0,
        watts: Number(v.watts) || 0,
        noFlow: !!v.noFlow,
        calibration: (Number(props.calibration) || 0) / 100,
      });
    }
    this.farm.drives = drives;
  }

  // ------------------------------------------------------------ devices
  device(id: string): DeviceModel | null {
    const c = this.comp(id);
    if (!c) return null;
    let d = this.devices.get(id);
    if (d) return d;
    const host: DeviceHost = {
      comp: () => this.comp(id)!,
      props: () => this.propsOf(this.comp(id)!),
      value: (key) => this.sensorValue(this.comp(id)!, key),
      fault: () => this.propsOf(this.comp(id)!).fault ?? 'none',
      powered: () => !!this.vis.get(id)?.powered,
      now: () => this.clock.now(),
      send: (bytes, t) => this.deviceSend(id, bytes, t ?? this.clock.now()),
      log: (m) => this.log(m),
      changed: () => this.notify(),
      pinVolt: (pin) => {
        const n = this.pinNet(id, pin);
        return n < 0 ? null : this.netVoltage(n);
      },
      id,
      vis: () => this.vis.get(id),
      rt: () => this.rtOf(id),
      reevaluate: () => this.evaluate(),
      sameNet: (a, b) => {
        const na = this.pinNet(id, a);
        return na >= 0 && na === this.pinNet(id, b);
      },
      pinConnected: (pin) => {
        const n = this.pinNet(id, pin);
        return n >= 0 && [...this.net.nets[n].comps].some((x) => x !== id);
      },
      netPeers: (pin) => {
        const n = this.pinNet(id, pin);
        if (n < 0) return [];
        const out: { id: string; type: string; dev: DeviceModel | null }[] = [];
        for (const cid of this.net.nets[n].comps) {
          if (cid === id) continue;
          const pc = this.comp(cid);
          if (pc && this.vis.get(cid)?.powered !== false) out.push({ id: cid, type: pc.type, dev: this.device(cid) });
        }
        return out;
      },
    };
    const man = hasPart(c.type) ? getPart(c.type) : null;
    if (man?.device) {
      d = man.device(host);
      this.devices.set(id, d);
      return d;
    }
    switch (c.type) {
      case 'bme280':
        d = new Bme280(host);
        break;
      case 'bh1750':
        d = new Bh1750(host);
        break;
      case 'lcd1602_i2c':
        d = new Hd44780(host);
        break;
      case 'oled_ssd1306':
        d = new Ssd1306(host);
        break;
      case 'mhz19b':
        d = new Mhz19(host);
        break;
      case 'usb_serial':
        d = new SerialTerminal(host);
        break;
      case 'nextion':
        d = new NextionRuntime(host, () => this.doc.nextion);
        break;
      case 'mcp3008':
        d = new Mcp3008((sgl, ch) => this.mcpSample(id, sgl, ch));
        break;
      default:
        return null;
    }
    this.devices.set(id, d);
    return d;
  }

  private updateDevicePower(t: number) {
    for (const c of this.doc.components) {
      if (!isI2C(c.type) && !isUART(c.type) && !isSPI(c.type) && !(hasPart(c.type) && getPart(c.type).device)) continue;
      const on = !!this.vis.get(c.id)?.powered;
      const was = this.powerState.get(c.id) ?? false;
      if (on !== was) {
        this.powerState.set(c.id, on);
        const d = this.device(c.id);
        if (d) {
          if (on) d.reset?.();
          d.powerChanged?.(on, t);
        }
      }
    }
  }

  /** net id of a component pin (-1 when unconnected) */
  pinNetOf(compId: string, pin: string) {
    return this.pinNet(compId, pin);
  }

  private pinNet(compId: string, pin: string) {
    return this.net.netOf({ comp: compId, pin });
  }

  /** true when one of the part's ground pins (GND, VSS, DGND …) is on the Pi's ground net */
  private sharesGround(compId: string) {
    const c = this.comp(compId);
    if (!c || !hasPart(c.type)) return false;
    const m = getPart(c.type);
    const gnds = pinsOf(m, this.propsOf(c)).filter((p) => p.kind === 'ground').map((p) => p.id);
    return (gnds.length ? gnds : ['GND']).some((p) => {
      const g = this.pinNet(compId, p);
      return g >= 0 && this.net.groundNets.has(g);
    });
  }

  private mcpSample(id: string, sgl: boolean, ch: number) {
    const v = this.vis.get(id);
    if (!v?.powered) return 0;
    const r = this.mainResult();
    const read = (k: number) => {
      const netId = this.pinNet(id, `CH${k}`);
      const node = this.nodeOfNet(netId, r);
      if (node === null || (node >= 0 && !r.sol.driven[node])) return null;
      return v.ch[k] as number;
    };
    let vin: number | null;
    if (sgl) vin = read(ch);
    else {
      const a = read(ch & 6 | (ch & 1));
      const b = read((ch & 6) | ((ch & 1) ^ 1));
      vin = a === null || b === null ? null : a - b;
    }
    const comp = this.comp(id)!;
    const noisy = (this.propsOf(comp).fault ?? 'none') === 'noise';
    if (vin === null) return 300 + Math.random() * 400; // floating input reads garbage
    const vref = v.vref > 0.1 ? v.vref : v.vdd;
    let code = (1024 * vin) / vref;
    if (noisy) code += gauss() * 6;
    return Math.max(0, Math.min(1023, code));
  }

  // ------------------------------------------------------------ program lifecycle
  programStart() {
    this.running = true;
    this.claims.clear();
    this.uarts.clear();
    this.rxq.clear();
    this.events = [];
    this.watchers.clear();
    for (let i = 0; i < 28; i++) this.gpio[i] = freshGpio(i);
    const pp = this.piProps();
    if (pp?.onewire) {
      this.claims.set(ONEWIRE_DEFAULT_PIN, 'w1-gpio (1-Wire overlay)');
      Object.assign(this.gpio[ONEWIRE_DEFAULT_PIN], { mode: 'alt', alt: '1-Wire', pull: 'none' });
    }
    this.evaluate();
  }

  programEnd() {
    this.running = false;
    this.claims.clear();
    this.uarts.clear();
    this.watchers.clear();
    this.events = [];
    for (let i = 0; i < 28; i++) this.gpio[i] = freshGpio(i);
    this.evaluate();
  }

  takeEvents(): PyEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  pushEvent(e: PyEvent) {
    this.events.push(e);
    if (this.events.length > 5000) this.events.splice(0, this.events.length - 5000);
    this.onPythonEvent();
  }

  // ------------------------------------------------------------ GPIO API (used by the Python bridge)
  private requirePi() {
    if (!this.pi()) throw new SimError('RuntimeError', 'No Raspberry Pi 5 in the workspace — add one from the component library.');
    if (!this.piPowered || this.propsOf(this.pi()!).fault === 'power_fail') throw new SimError('RuntimeError', 'The Raspberry Pi has no power.');
  }

  checkPin(spec: number | string): number {
    const b = parsePinSpec(spec);
    if (b === null) throw new SimError('PinInvalidPin', `${spec} is not a valid GPIO pin on the Raspberry Pi 5 header (use BCM 0–27, e.g. 17, "GPIO17" or "BOARD11")`);
    return b;
  }

  gpioSetup(spec: number | string, mode: 'input' | 'output', pull: 'up' | 'down' | 'none', owner: string, initial = 0, t?: number) {
    this.requirePi();
    const b = this.checkPin(spec);
    const cur = this.claims.get(b);
    if (cur && cur !== owner) throw new SimError('GPIOPinInUse', `GPIO${b} is already in use by ${cur}`);
    this.claims.set(b, owner);
    const g = this.gpio[b];
    g.mode = mode;
    g.pull = mode === 'input' ? pull : 'none';
    g.value = initial ? 1 : 0;
    g.pattern = null;
    g.owner = owner;
    g.pwmDuty = 0;
    if (b <= 1) this.log(`GPIO${b} is reserved for the HAT ID EEPROM (ID_SD/ID_SC) — avoid it`, 'warn');
    this.log(`GPIO${b} configured as ${mode.toUpperCase()}${mode === 'input' ? ` (pull ${pull})` : ''} by ${owner}`);
    this.pyEvent('gpio', `GPIO${b} (pin ${BCM_TO_PHYS[b]}) → ${mode.toUpperCase()}${mode === 'input' ? `, pull ${pull}` : ''} · ${owner}`);
    this.evaluate(t);
    return b;
  }

  gpioRelease(b: number, t?: number) {
    if (this.claims.has(b)) {
      this.pyEvent('gpio', `GPIO${b} released (${this.claims.get(b)})`);
      this.releases++;
    }
    this.claims.delete(b);
    this.watchers.delete(b);
    this.gpio[b] = freshGpio(b);
    this.evaluate(t);
  }

  gpioWrite(b: number, v: number, t?: number) {
    this.requirePi();
    const g = this.gpio[b];
    if (g.mode !== 'output' && g.mode !== 'pwm') throw new SimError('RuntimeError', `GPIO${b} is not configured as an output`);
    const nv: 0 | 1 = v ? 1 : 0;
    const changed = g.mode !== 'output' || g.value !== nv;
    g.mode = 'output';
    g.value = nv;
    g.pattern = null;
    if (changed) {
      this.log(`GPIO${b} → ${nv ? 'HIGH' : 'LOW'}`);
      this.evaluate(t);
    }
  }

  gpioPwm(b: number, freq: number, duty: number, t?: number) {
    this.requirePi();
    const g = this.gpio[b];
    if (g.mode === 'input' || g.mode === 'alt') throw new SimError('RuntimeError', `GPIO${b} is not configured as an output`);
    g.mode = 'pwm';
    g.pwmFreq = Math.max(0, freq);
    g.pwmDuty = Math.max(0, Math.min(1, duty));
    g.pattern = null;
    this.evaluate(t);
  }

  gpioPattern(b: number, p: Omit<PinPattern, 'startSim'> | null, t = this.clock.now()) {
    const g = this.gpio[b];
    g.pattern = p ? { ...p, startSim: t } : null;
    this.applyPatterns(t);
    this.evaluate(t);
  }

  gpioWatch(b: number, on: boolean, bounceMs = 0) {
    if (!on) {
      this.watchers.delete(b);
      return;
    }
    const pulse = this.pulseSourceFor(b) !== null;
    this.watchers.set(b, { last: this.readLevel(b).value, bounceMs, lastEdgeT: -1e9, pulse });
  }

  /** digital level seen by GPIO b at time t */
  readLevel(b: number, t = this.clock.now()): { value: 0 | 1; v: number | null; floating: boolean } {
    const g = this.gpio[b];
    if (g.mode === 'output') return { value: g.value, v: g.value ? 3.3 : 0, floating: false };
    const netId = this.net.gpioNet.get(b);
    const fromPull = (): { value: 0 | 1; v: number | null; floating: boolean } =>
      g.pull === 'up' ? { value: 1, v: 3.3, floating: false } : g.pull === 'down' ? { value: 0, v: 0, floating: false } : { value: Math.random() < 0.5 ? 1 : 0, v: null, floating: true };
    if (netId === undefined) return fromPull();
    const n = this.net.nets[netId];
    if (![...n.comps].some((id) => id !== this.net.piId) && n.piPins.length === 1) return fromPull();
    const r = this.timeVarying() ? this.solveOnce(this.instantLevels(t), t, false) : this.mainResult();
    const node = this.net.groundNets.has(netId) ? GND : r.nodeOf.get(netId);
    if (node === undefined) return fromPull();
    if (node >= 0 && !r.sol.driven[node]) return { value: Math.random() < 0.5 ? 1 : 0, v: null, floating: true };
    const v = r.sol.volt(node);
    return { value: v >= 1.65 ? 1 : 0, v, floating: false };
  }

  gpioRead(b: number, t?: number) {
    this.requirePi();
    const r = this.readLevel(b, t);
    if (r.floating && this.gpio[b].mode === 'input') this.issueOnce('W_FLOATING_INPUT', { pin: b });
    else if (!r.floating) this.resolveIssue('W_FLOATING_INPUT', (p) => p.pin === b);
    return r;
  }

  private runtimeIssues = new Map<string, Issue>();
  issueOnce(code: string, params: Record<string, string | number>, severity: Severity = 'warning', comps?: string[]) {
    const key = `${code}|${JSON.stringify(params)}`;
    if (!this.runtimeIssues.has(key)) {
      this.runtimeIssues.set(key, { code, severity, params, comps: comps ?? (this.net.piId ? [this.net.piId] : []), key });
      this.log(`${code} ${JSON.stringify(params)}`, severity === 'error' ? 'error' : 'warn');
      this.notify();
    }
  }
  /** the operation that raised a runtime warning now works: the warning no longer applies */
  private resolveIssue(code: string, match: (p: Record<string, string | number>) => boolean) {
    let changed = false;
    for (const [k, i] of this.runtimeIssues) if (i.code === code && match(i.params ?? {})) changed = this.runtimeIssues.delete(k) || changed;
    if (changed) this.notify();
  }
  getRuntimeIssues() {
    // a powered Wiren Board always runs its drivers, even without a rules script
    return this.running || [...this.controllers.values()].some((c) => c.running) || [...this.wb.values()].some((w) => w.powered()) ? [...this.runtimeIssues.values()] : [];
  }

  private detectEdges(t: number) {
    for (const [b, w] of this.watchers) {
      if (w.pulse) continue;
      const lv = this.readLevel(b, t).value;
      if (w.last !== null && lv !== w.last) {
        if ((t - w.lastEdgeT) * 1000 >= w.bounceMs) {
          w.lastEdgeT = t;
          this.pushEvent({ k: 'edge', pin: b, v: lv, t });
        }
      }
      w.last = lv;
    }
  }

  private pulseSourceFor(b: number): ComponentInstance | null {
    const netId = this.net.gpioNet.get(b);
    if (netId === undefined) return null;
    for (const c of this.doc.components) {
      const m = hasPart(c.type) ? getPart(c.type) : null;
      if (m?.pulse && this.pinNet(c.id, m.pulse.pin) === netId) return c;
    }
    return null;
  }

  private pulseHz(c: ComponentInstance) {
    const m = getPart(c.type);
    return m.pulse ? Math.max(0, m.pulse.hz((k) => this.sensorValue(c, k), this.vis.get(c.id))) : 0;
  }

  private applyPatterns(t: number): boolean {
    let changed = false;
    for (const g of this.gpio) {
      const p = g.pattern;
      if (!p) continue;
      const cycle = p.steps.reduce((s, x) => s + x[1], 0);
      const el = t - p.startSim;
      if (cycle <= 0) continue;
      if (p.repeat !== null && el >= cycle * p.repeat) {
        g.pattern = null;
        if (p.pwm) {
          if (g.pwmDuty !== 0) changed = true;
          g.pwmDuty = 0;
        } else {
          if (g.value !== 0) changed = true;
          g.value = 0;
        }
        continue;
      }
      let x = el % cycle;
      let duty = 0;
      for (const [d, dur] of p.steps) {
        if (x < dur) {
          duty = d;
          break;
        }
        x -= dur;
      }
      if (p.pwm) {
        if (g.mode !== 'pwm' || Math.abs(g.pwmDuty - duty) > 1e-6) changed = true;
        g.mode = 'pwm';
        g.pwmFreq = p.freq || 100;
        g.pwmDuty = duty;
      } else {
        const v: 0 | 1 = duty >= 0.5 ? 1 : 0;
        if (g.value !== v) changed = true;
        g.mode = 'output';
        g.value = v;
      }
    }
    return changed;
  }

  // ------------------------------------------------------------ periodic tick
  tick() {
    const t = this.clock.now();
    const prev = this.lastTick;
    this.lastTick = t;
    let need = this.applyPatterns(t);
    // flow-meter pulses → edge events
    for (const [b, w] of this.watchers) {
      if (!w.pulse) continue;
      const src = this.pulseSourceFor(b);
      if (!src) continue;
      const hz = this.pulseHz(src);
      if (hz <= 0 || !this.vis.get(src.id)?.powered) continue;
      const k0 = Math.floor(prev * hz);
      const k1 = Math.floor(t * hz);
      let count = 0;
      for (let k = k0 + 1; k <= k1 && count < 800; k++, count++) {
        this.events.push({ k: 'edge', pin: b, v: 0, t: k / hz });
        this.events.push({ k: 'edge', pin: b, v: 1, t: (k + 0.5) / hz });
      }
      if (count) this.onPythonEvent();
    }
    for (const [id, d] of this.devices) if (d.tick && this.vis.get(id)?.powered) d.tick(t);
    for (const w of this.wb.values()) w.tick(t);
    const farmSourced = this.doc.farm.enabled && this.doc.components.some((c) => (c.props?.source ?? '') === 'farm');
    if (need || farmSourced || this.timeVarying() || this.farm.drives.length) this.evaluate(t);
    else this.farm.advanceTo(t);
    this.notify();
  }

  // ------------------------------------------------------------ UART
  private canon(port: string) {
    return UART_CANON[port] ?? port;
  }

  uartOpen(port: string, baud: number) {
    this.requirePi();
    const def = UART_PORTS[port];
    if (!def) throw new SimError('SerialException', `[Errno 2] could not open port ${port}: [Errno 2] No such file or directory: '${port}'. On a Raspberry Pi 5 use /dev/serial0 (or /dev/ttyAMA0) for GPIO14/15.`);
    if (this.canon(port) === 'UART0' && !this.piProps()?.uart0)
      throw new SimError('SerialException', `could not open port ${port}: UART0 is disabled. Enable it (dtparam=uart0=on in config.txt / Pi properties in the inspector).`);
    for (const p of [def.tx, def.rx]) {
      const owner = this.claims.get(p);
      if (owner && !owner.startsWith('serial')) throw new SimError('SerialException', `could not open port ${port}: GPIO${p} is in use by ${owner}`);
    }
    const c = this.canon(port);
    this.claims.set(def.tx, `serial ${port}`);
    this.claims.set(def.rx, `serial ${port}`);
    Object.assign(this.gpio[def.tx], { mode: 'alt', alt: `${def.label} TX`, pull: 'none' });
    Object.assign(this.gpio[def.rx], { mode: 'alt', alt: `${def.label} RX`, pull: 'up' });
    this.uarts.set(c, { baud, port });
    this.pyEvent('bus', `serial ${port} opened at ${baud} baud (TX GPIO${def.tx}, RX GPIO${def.rx})`);
    this.rxq.set(c, []);
    this.log(`${port} opened at ${baud} baud (TX GPIO${def.tx}, RX GPIO${def.rx})`);
    this.evaluate();
  }

  uartClose(port: string) {
    const def = UART_PORTS[port];
    const c = this.canon(port);
    if (!this.uarts.has(c)) return;
    this.uarts.delete(c);
    if (def) {
      for (const p of [def.tx, def.rx]) {
        this.claims.delete(p);
        this.gpio[p] = freshGpio(p);
      }
    }
    this.evaluate();
  }

  /** TX/RX nets of an open UART (Pi header pins or a microcontroller's own pins) */
  private uartNets(u: { port: string; ctrl?: string; tx?: number; rx?: number }) {
    if (u.ctrl) {
      const nets = this.net.boardNet.get(u.ctrl);
      return { tx: nets?.get(u.tx!), rx: nets?.get(u.rx!) };
    }
    const def = UART_PORTS[u.port] ?? UART_PORTS['/dev/serial0'];
    return { tx: this.net.gpioNet.get(def.tx), rx: this.net.gpioNet.get(def.rx) };
  }

  uartSetBaud(port: string, baud: number) {
    const u = this.uarts.get(this.canon(port));
    if (u) u.baud = baud;
  }

  private uartDevices(): ComponentInstance[] {
    return this.doc.components.filter((c) => isUART(c.type));
  }

  private pushUartLog(e: UartLogEntry) {
    const last = this.uartLog[this.uartLog.length - 1];
    if (last && last.port === e.port && last.dir === e.dir && last.peer === e.peer && e.t - last.t < 0.002 && last.bytes.length < 256) last.bytes.push(...e.bytes);
    else this.uartLog.push(e);
    if (this.uartLog.length > 400) this.uartLog.splice(0, this.uartLog.length - 400);
  }

  uartWrite(port: string, bytes: number[], t = this.clock.now()) {
    this.requirePi();
    this.uartSend(this.canon(port), bytes, t);
  }

  private uartSend(c: string, bytes: number[], t: number) {
    const u = this.uarts.get(c);
    if (!u) throw new SimError('PortNotOpenError', 'Attempting to use a port that is not open');
    const { tx: txNet, rx: rxNet } = this.uartNets(u);
    const who = u.ctrl ? 'MCU' : 'Pi';
    const dur = (bytes.length * 10) / u.baud;
    let delivered = false;
    if (txNet !== undefined) {
      for (const d of this.uartDevices()) {
        if (this.pinNet(d.id, 'RX') !== txNet) continue;
        const name = getPart(d.type).name;
        const dev = this.device(d.id);
        if (!dev?.uartReceive) continue;
        if (!this.vis.get(d.id)?.powered) {
          this.pushUartLog({ t, port: c, dir: 'tx', bytes: [...bytes], peer: name, note: 'device not powered' });
          continue;
        }
        if (d.type !== 'usb_serial' && !this.sharesGround(d.id)) {
          this.pushUartLog({ t, port: c, dir: 'tx', bytes: [...bytes], peer: name, note: 'no common GND' });
          continue;
        }
        if (d.type === 'usb_serial' && !this.sharesGround(d.id)) {
          this.pushUartLog({ t, port: c, dir: 'tx', bytes: [...bytes], peer: name, note: 'no common GND' });
          continue;
        }
        const devBaud = dev.uartBaud?.() ?? 9600;
        const data = devBaud === u.baud ? bytes : garble(bytes);
        this.pushUartLog({ t, port: c, dir: 'tx', bytes: [...bytes], peer: name, note: devBaud === u.baud ? undefined : `baud mismatch: ${who} ${u.baud}, device ${devBaud}` });
        dev.uartReceive(data, t + dur);
        delivered = true;
      }
      if (rxNet === txNet) {
        const q = this.rxq.get(c)!;
        bytes.forEach((b, i) => q.push({ t: t + ((i + 1) * 10) / u.baud, b }));
        delivered = true;
        if (!u.ctrl) this.onPythonEvent();
      }
      // microcontroller ↔ Pi / microcontroller ↔ microcontroller: TX wired to another open UART's RX
      for (const [c2, u2] of this.uarts) {
        if (c2 === c || this.uartNets(u2).rx !== txNet) continue;
        const data = u2.baud === u.baud ? bytes : garble(bytes);
        const q = this.rxq.get(c2)!;
        data.forEach((b, i) => q.push({ t: t + ((i + 1) * 10) / u.baud, b }));
        this.pushUartLog({ t, port: c, dir: 'tx', bytes: [...bytes], peer: c2, note: u2.baud === u.baud ? undefined : `baud mismatch: ${u.baud} vs ${u2.baud}` });
        if (!u2.ctrl) this.onPythonEvent();
        delivered = true;
      }
    }
    if (!delivered) this.pushUartLog({ t, port: c, dir: 'tx', bytes: [...bytes], peer: '—', note: 'nothing connected to TX' });
    this.notify();
  }

  deviceSend(compId: string, bytes: number[], t: number) {
    const comp = this.comp(compId);
    if (!comp) return;
    const name = getPart(comp.type).name;
    const txNet = this.pinNet(compId, 'TX');
    const dev = this.device(compId);
    const devBaud = dev?.uartBaud?.() ?? 9600;
    let delivered = false;
    for (const [c, u] of this.uarts) {
      if (this.uartNets(u).rx !== txNet) continue;
      if (!this.sharesGround(compId)) {
        this.pushUartLog({ t, port: c, dir: 'rx', bytes: [...bytes], peer: name, note: 'no common GND — data lost' });
        continue;
      }
      const data = devBaud === u.baud ? bytes : garble(bytes);
      const q = this.rxq.get(c)!;
      data.forEach((b, i) => q.push({ t: t + ((i + 1) * 10) / u.baud, b }));
      this.pushUartLog({ t, port: c, dir: 'rx', bytes: [...bytes], peer: name, note: devBaud === u.baud ? undefined : `baud mismatch: ${u.ctrl ? 'MCU' : 'Pi'} ${u.baud}, device ${devBaud}` });
      delivered = true;
    }
    if (!delivered && txNet >= 0) this.pushUartLog({ t, port: '—', dir: 'rx', bytes: [...bytes], peer: name, note: 'no open UART has its RX wired to this TX' });
    if (delivered) this.onPythonEvent();
    this.notify();
  }

  uartAvailable(port: string, t = this.clock.now()) {
    const q = this.rxq.get(this.canon(port));
    if (!q) return 0;
    let n = 0;
    for (const e of q) if (e.t <= t) n++;
    return n;
  }

  uartRead(port: string, max: number, t = this.clock.now()): number[] {
    const q = this.rxq.get(this.canon(port));
    if (!q) throw new SimError('PortNotOpenError', 'Attempting to use a port that is not open');
    const out: number[] = [];
    while (q.length && q[0].t <= t && out.length < max) out.push(q.shift()!.b);
    return out;
  }

  /** simulation time when the next not-yet-arrived byte becomes readable, or null */
  uartNext(port: string): number | null {
    const q = this.rxq.get(this.canon(port));
    return q && q.length ? q[0].t : null;
  }

  uartFlushInput(port: string) {
    const q = this.rxq.get(this.canon(port));
    if (q) q.length = 0;
  }

  // ------------------------------------------------------------ I2C
  /** I2C devices reachable from the Pi's I2C1 bus, including those behind an enabled TCA9548A channel. */
  private i2cDevices() {
    return this.i2cDevicesOn(this.net.gpioNet.get(I2C1.sda), this.net.gpioNet.get(I2C1.scl));
  }

  /** I2C devices on the bus formed by these SDA/SCL nets (any controller's pins) */
  i2cDevicesOn(sda: number | undefined, scl: number | undefined) {
    const out: { c: ComponentInstance; d: DeviceModel }[] = [];
    if (sda === undefined || scl === undefined) return out;
    const buses: [number, number][] = [[sda, scl]];
    // multiplexers on the main bus open their enabled channels
    for (const c of this.doc.components) {
      if (c.type !== 'tca9548a') continue;
      if (this.pinNet(c.id, 'SDA') !== sda || this.pinNet(c.id, 'SCL') !== scl || !this.vis.get(c.id)?.powered || !this.sharesGround(c.id)) continue;
      const mux = this.device(c.id) as (DeviceModel & { mask(): number }) | null;
      const mask = mux?.mask() ?? 0;
      for (let ch = 0; ch < 8; ch++) if (mask & (1 << ch)) buses.push([this.pinNet(c.id, `SD${ch}`), this.pinNet(c.id, `SC${ch}`)]);
    }
    for (const c of this.doc.components) {
      if (!isI2C(c.type) || c.type === 'tca9548a') continue;
      const dsda = this.pinNet(c.id, 'SDA');
      const dscl = this.pinNet(c.id, 'SCL');
      if (dsda < 0 || !buses.some(([a, b]) => a === dsda && b === dscl)) continue;
      if (!this.vis.get(c.id)?.powered) continue;
      if ((this.propsOf(c).fault ?? 'none') === 'disconnected') continue;
      if (!this.sharesGround(c.id)) continue;
      const d = this.device(c.id);
      if (d) out.push({ c, d });
    }
    // the multiplexer itself answers on the main bus
    for (const c of this.doc.components) {
      if (c.type !== 'tca9548a') continue;
      if (this.pinNet(c.id, 'SDA') !== sda || this.pinNet(c.id, 'SCL') !== scl || !this.vis.get(c.id)?.powered || !this.sharesGround(c.id)) continue;
      const d = this.device(c.id);
      if (d) out.push({ c, d });
    }
    return out;
  }

  pyEvent(kind: Simulator['pyEvents'][number]['kind'], msg: string) {
    this.pyEvents.push({ t: this.clock.now(), kind, msg });
    if (this.pyEvents.length > 300) this.pyEvents.splice(0, this.pyEvents.length - 300);
    this.notify();
  }

  private pushBusLog(e: BusLogEntry) {
    this.busLog.push(e);
    if (this.busLog.length > 400) this.busLog.splice(0, this.busLog.length - 400);
  }

  /** record a value delivered to Python (sensor monitor) */
  noteRead(comp: string, what: string, value: string) {
    this.readLog.push({ t: this.clock.now(), comp, what, value });
    if (this.readLog.length > 300) this.readLog.splice(0, this.readLog.length - 300);
    const r = this.rtOf(comp);
    r.lastRead = this.clock.now();
    r.lastValue = value;
  }

  i2cScan(): number[] {
    this.requirePi();
    return [...new Set(this.i2cDevices().map((x) => x.d.i2cAddress!()))].sort((a, b) => a - b);
  }

  i2c(bus: number, addr: number, write: number[] | null, readN: number) {
    this.requirePi();
    if (bus !== 1) throw new SimError('FileNotFoundError', `[Errno 2] No such file or directory: '/dev/i2c-${bus}' (the header I2C bus is bus 1)`);
    for (const p of [I2C1.sda, I2C1.scl]) {
      const o = this.claims.get(p);
      if (o && !o.startsWith('i2c')) throw new SimError('OSError', `[Errno 16] Device or resource busy: GPIO${p} is used by ${o}`);
    }
    const devs = this.i2cDevices().filter((x) => x.d.i2cAddress!() === addr);
    const hex = `0x${addr.toString(16).padStart(2, '0')}`;
    if (devs.length === 0) {
      this.pushBusLog({ t: this.clock.now(), bus: 'I2C1', addr: hex, dir: write && write.length ? 'w' : 'r', bytes: write ?? [], peer: '—', note: 'NACK: no device at this address' });
      this.notify();
      throw new SimError('OSError', '[Errno 121] Remote I/O error');
    }
    if (devs.length > 1) {
      this.pushBusLog({ t: this.clock.now(), bus: 'I2C1', addr: hex, dir: 'w', bytes: write ?? [], peer: devs.map((x) => getPart(x.c.type).name).join(' + '), note: 'address conflict' });
      throw new SimError('OSError', '[Errno 5] Input/output error (two devices answer at the same address)');
    }
    const d = devs[0].d;
    const peer = devs[0].c.label || getPart(devs[0].c.type).name;
    if (write && write.length) {
      d.i2cWrite?.(write);
      this.pushBusLog({ t: this.clock.now(), bus: 'I2C1', addr: hex, dir: 'w', bytes: [...write], peer });
    }
    const out = readN > 0 ? d.i2cRead?.(readN) ?? new Array(readN).fill(0xff) : [];
    if (readN > 0) this.pushBusLog({ t: this.clock.now(), bus: 'I2C1', addr: hex, dir: 'r', bytes: [...out], peer });
    this.notify();
    return out;
  }

  // ------------------------------------------------------------ SPI
  spiOpen(bus: number, dev: number) {
    this.requirePi();
    if (bus !== 0 || (dev !== 0 && dev !== 1)) throw new SimError('FileNotFoundError', `[Errno 2] No such file or directory: '/dev/spidev${bus}.${dev}' (simulator provides spidev0.0 and spidev0.1)`);
    const pins = [SPI0.mosi, SPI0.miso, SPI0.sclk, SPI0.ce[dev]];
    for (const p of pins) {
      const o = this.claims.get(p);
      if (o && !o.startsWith('spi')) throw new SimError('OSError', `[Errno 16] Device or resource busy: GPIO${p} is used by ${o}`);
    }
    for (const p of pins) this.claims.set(p, 'spi0');
    this.pyEvent('bus', `SPI0 opened: /dev/spidev0.${dev} (MOSI GPIO10, MISO GPIO9, SCLK GPIO11, CE${dev} GPIO${SPI0.ce[dev]})`);
    Object.assign(this.gpio[SPI0.mosi], { mode: 'alt', alt: 'SPI0 MOSI', pull: 'none' });
    Object.assign(this.gpio[SPI0.sclk], { mode: 'alt', alt: 'SPI0 SCLK', pull: 'none' });
    Object.assign(this.gpio[SPI0.miso], { mode: 'alt', alt: 'SPI0 MISO', pull: 'none' });
    Object.assign(this.gpio[SPI0.ce[dev]], { mode: 'alt', alt: `SPI0 CE${dev}`, pull: 'none' });
    this.evaluate();
  }

  spiXfer(dev: number, bytes: number[]): number[] {
    this.requirePi();
    const g = this.net.gpioNet;
    for (const c of this.doc.components) {
      if (!isSPI(c.type)) continue;
      const m = getPart(c.type);
      const pn = (m as any).spiPins ?? { sck: 'CLK', mosi: 'DIN', miso: 'DOUT', cs: 'CS', gnd: 'DGND' };
      const ok =
        this.pinNet(c.id, pn.sck) === g.get(SPI0.sclk) &&
        this.pinNet(c.id, pn.mosi) === g.get(SPI0.mosi) &&
        (!pn.miso || this.pinNet(c.id, pn.miso) === g.get(SPI0.miso)) &&
        this.pinNet(c.id, pn.cs) === g.get(SPI0.ce[dev]) &&
        this.net.groundNets.has(this.pinNet(c.id, pn.gnd));
      if (!ok || !this.vis.get(c.id)?.powered) continue;
      const out = this.device(c.id)!.spiXfer!(bytes);
      this.resolveIssue('W_SPI_NO_DEVICE', (p) => p.dev === dev);
      this.pushBusLog({ t: this.clock.now(), bus: 'SPI0', addr: `CE${dev}`, dir: 'x', bytes: [...bytes], peer: c.label || m.name, note: `MISO ${out.map((b) => b.toString(16).padStart(2, '0')).join(' ')}` });
      this.notify();
      return out;
    }
    this.issueOnce('W_SPI_NO_DEVICE', { dev });
    this.pushBusLog({ t: this.clock.now(), bus: 'SPI0', addr: `CE${dev}`, dir: 'x', bytes: [...bytes], peer: '—', note: 'no device answers on this chip-select' });
    return bytes.map(() => 0);
  }

  // ------------------------------------------------------------ DHT / 1-Wire
  private pulledUp(netId: number, maxOhms: number): boolean {
    return hasPullupResistor(this, netId, maxOhms);
  }

  dhtRead(b: number, want?: 'DHT11' | 'DHT22'): { temperature: number; humidity: number } | { error: 'not_found' | 'timeout'; hint?: string } {
    this.requirePi();
    return this.dhtReadNet(this.net.gpioNet.get(b), `GPIO${b}`, want, b);
  }

  /** DHT-family sensor whose DATA line is on this net; `where` names the pin in messages */
  dhtReadNet(netId: number | undefined, where: string, want?: 'DHT11' | 'DHT22', piBcm?: number): { temperature: number; humidity: number } | { error: 'not_found' | 'timeout'; hint?: string } {
    const b = piBcm ?? where;
    for (const c of this.doc.components) {
      if (!DHT_TYPES[c.type] || netId === undefined || this.pinNet(c.id, 'DATA') !== netId) continue;
      const fault = this.propsOf(c).fault ?? 'none';
      const name = c.label || getPart(c.type).name;
      if (!this.vis.get(c.id)?.powered) return { error: 'not_found', hint: `${name} on ${where} has no power (check VCC/GND)` };
      if (fault === 'disconnected') return { error: 'not_found' };
      if (!this.sharesGround(c.id)) return { error: 'not_found', hint: `${name} has no common GND with the ${piBcm !== undefined ? 'Pi' : 'controller'}` };
      if (!this.pulledUp(netId, 20000)) return { error: 'not_found', hint: `no pull-up resistor on the DATA line of ${name}` };
      if (fault === 'timeout' && Math.random() < 0.6) return { error: 'timeout' };
      if (fault === 'invalid') return { temperature: -40, humidity: 0, kind: DHT_TYPES[c.type], comp: c.id } as any;
      const kind = DHT_TYPES[c.type];
      let T = this.sensorValue(c, 'temperature');
      let H = this.sensorValue(c, 'humidity');
      // the DHT11 reports whole numbers and is limited to 0–50 °C / 20–90 %RH
      if (kind === 'DHT11') {
        T = Math.round(Math.max(0, Math.min(50, T)));
        H = Math.round(Math.max(20, Math.min(90, H)));
      } else {
        // the DHT22 / AM2302 measures −40…80 °C and 0–100 %RH; beyond that (e.g. the farm's
        // hypothetical Extreme Test heating) it reports the end of its range
        T = Math.round(Math.max(-40, Math.min(80, T)) * 10) / 10;
        H = Math.round(Math.max(0, Math.min(100, H)) * 10) / 10;
      }
      // wrong driver class: the 40 data bits are decoded with the other sensor's format
      if (want && want !== kind) {
        this.issueOnce(piBcm !== undefined ? 'W_DHT_TYPE_MISMATCH' : 'W_MCU_DHT_TYPE', { want, kind, pin: b }, 'warning', [c.id]);
        if (want === 'DHT11') {
          const h10 = Math.round(H * 10);
          const t10 = Math.round(T * 10);
          H = h10 >> 8;
          T = t10 >> 8;
        } else {
          H = (H * 256) / 10;
          T = (T * 256) / 10;
        }
      }
      this.noteRead(c.id, kind, `${T} °C, ${H} %RH`);
      this.resolveIssue(piBcm !== undefined ? 'W_CODE_PIN_MISMATCH' : 'W_MCU_PIN_MISMATCH', (p) => p.pin === b);
      return { temperature: T, humidity: H, kind, comp: c.id } as any;
    }
    // nothing on this pin: tell the user where the DHT sensor really is
    const others = this.doc.components.filter((c) => DHT_TYPES[c.type]);
    const hints = others
      .map((c) => {
        const n = this.pinNet(c.id, 'DATA');
        const name = c.label || getPart(c.type).name;
        if (piBcm === undefined) {
          const at = this.pinNameOfNet(n);
          return at ? `${name} DATA is wired to ${at}, but the code reads ${where}` : `${name} DATA is not wired to any controller pin`;
        }
        const g = [...this.net.gpioNet].find(([, nn]) => nn === n)?.[0];
        return g !== undefined ? `${name} DATA is wired to GPIO${g} (pin ${BCM_TO_PHYS[g]}), but the code reads GPIO${b}` : `${name} DATA is not wired to any GPIO`;
      })
      .slice(0, 2);
    if (others.length) this.issueOnce(piBcm !== undefined ? 'W_CODE_PIN_MISMATCH' : 'W_MCU_PIN_MISMATCH', { pin: b, hint: hints.join('; ') }, 'warning', others.map((c) => c.id));
    return { error: 'not_found', hint: hints.join('; ') || 'no DHT sensor in the circuit' };
  }

  /** "esp1 GPIO4"-style name of the first controller pin on this net, or null */
  pinNameOfNet(netId: number): string | null {
    if (netId < 0) return null;
    for (const [id, m] of this.net.boardNet) {
      const io = this.controllers.get(id);
      for (const [num, n] of m) if (n === netId) return `${this.comp(id)?.label || id} ${io?.def.family === 'mcu' ? `GPIO${num}` : io?.byNum.get(num)?.label ?? num}`;
    }
    const g = [...this.net.gpioNet].find(([, nn]) => nn === netId)?.[0];
    return g !== undefined ? `Pi GPIO${g}` : null;
  }

  w1Id(compId: string) {
    return `28-${hash12(compId)}`;
  }

  w1List(): string[] {
    this.requirePi();
    if (!this.piProps()?.onewire) return [];
    return this.w1ListNet(this.net.gpioNet.get(ONEWIRE_DEFAULT_PIN));
  }

  /** ROM ids of the powered, pulled-up DS18B20 sensors on this 1-Wire net */
  w1ListNet(netId: number | undefined, pullupOhms = 10000, internalPullup = false): string[] {
    if (netId === undefined) return [];
    const out: string[] = [];
    for (const c of this.doc.components) {
      if (c.type !== 'ds18b20' || this.pinNet(c.id, 'DQ') !== netId) continue;
      if (!this.vis.get(c.id)?.powered || (this.propsOf(c).fault ?? 'none') === 'disconnected' || !this.sharesGround(c.id)) continue;
      if (!internalPullup && !this.pulledUp(netId, pullupOhms)) continue;
      out.push(this.w1Id(c.id));
    }
    return out;
  }

  w1Read(id: string, netId?: number, internalPullup = false): string | null {
    if (!(netId === undefined ? this.w1List() : this.w1ListNet(netId, 10000, internalPullup)).includes(id)) return null;
    const c = this.doc.components.find((x) => x.type === 'ds18b20' && this.w1Id(x.id) === id)!;
    const fault = this.propsOf(c).fault ?? 'none';
    let milli = Math.round(this.sensorValue(c, 'temperature') * 16) * 62.5;
    if (fault === 'reset85') milli = 85000;
    const raw = Math.round(milli / 62.5) & 0xffff;
    const lo = (raw & 0xff).toString(16).padStart(2, '0');
    const hi = ((raw >> 8) & 0xff).toString(16).padStart(2, '0');
    const bytes = `${lo} ${hi} 4b 46 7f ff 0c 10 1c`;
    const bad = fault === 'invalid' || (fault === 'timeout' && Math.random() < 0.5);
    this.noteRead(c.id, 'DS18B20', bad ? 'CRC error' : `${(milli / 1000).toFixed(3)} °C`);
    return `${bytes} : crc=1c ${bad ? 'NO' : 'YES'}\n${bytes} t=${bad ? -62 : Math.round(milli)}\n`;
  }

  // ------------------------------------------------------------ HC-SR04 ultrasonic ranging
  /**
   * Emit a 10 µs trigger pulse on `trig` (in simulation time) and measure the echo pulse that
   * reaches GPIO `echo` through the real circuit (direct wire, divider ...). Returns the
   * round-trip pulse width in seconds, or null when no echo arrives (wiring/timeout).
   */
  ultrasonicPing(trig: number, echo: number, t = this.clock.now()): { width: number | null; cm: number | null; reason?: string } {
    this.requirePi();
    const g = this.gpio[trig];
    if (g.mode !== 'output') throw new SimError('RuntimeError', `GPIO${trig} (trigger) is not configured as an output`);
    this.gpioWrite(trig, 1, t);
    this.gpioWrite(trig, 0, t + 1e-5);
    const src = this.doc.components.find((c) => c.type === 'hcsr04' && Math.abs((this.rt.get(c.id)?.echoFrom ?? -1) - (t + 1e-5 + 0.0005)) < 1e-6);
    if (!src) return { width: null, cm: null, reason: 'no sensor answered on this trigger pin (check TRIG wiring and 5 V power)' };
    const r = this.rtOf(src.id);
    const mid = (r.echoFrom + r.echoUntil) / 2;
    const during = this.readLevel(echo, mid);
    const after = this.readLevel(echo, r.echoUntil + 1e-4);
    if (during.value !== 1 || during.floating || after.value !== 0) return { width: null, cm: null, reason: 'the echo pulse does not reach this GPIO (check ECHO wiring / divider)' };
    if ((during.v ?? 0) > 3.6) this.issueOnce('E_GPIO_OVERVOLTAGE', { pin: echo, phys: BCM_TO_PHYS[echo], v: (during.v ?? 0).toFixed(1) }, 'error', [src.id, ...(this.net.piId ? [this.net.piId] : [])]);
    const width = r.echoUntil - r.echoFrom;
    const cm = width >= 0.037 ? null : (width * 34300) / 2;
    this.noteRead(src.id, 'distance', cm === null ? 'out of range' : `${cm.toFixed(1)} cm`);
    return { width, cm };
  }

  // ------------------------------------------------------------ WS2812 / NeoPixel
  /** Deliver one frame of [r, g, b] pixels from GPIO `bcm` along the DIN → DOUT chain of strips. */
  ws2812Show(bcm: number, pixels: number[][]): number {
    this.requirePi();
    return this.ws2812ShowNet(this.net.gpioNet.get(bcm), pixels);
  }

  /** deliver a frame to the WS2812 chain whose first DIN is on this net */
  ws2812ShowNet(din: number | undefined, pixels: number[][]): number {
    if (din === undefined) return 0;
    let rest = pixels.slice();
    let delivered = 0;
    const seen = new Set<string>();
    while (rest.length) {
      const strip = this.doc.components.find((c) => c.type === 'ws2812_strip' && !seen.has(c.id) && this.pinNet(c.id, 'DIN') === din);
      if (!strip) break;
      seen.add(strip.id);
      if (!this.vis.get(strip.id)?.powered || !this.sharesGround(strip.id)) break;
      const n = Number(this.propsOf(strip).count) || 8;
      const dead = (this.propsOf(strip).fault ?? 'none') === 'dead_pixel';
      this.rtOf(strip.id).pixels = dead ? [] : rest.slice(0, n);
      if (dead) break;
      delivered += Math.min(n, rest.length);
      rest = rest.slice(n);
      din = this.pinNet(strip.id, 'DOUT');
    }
    this.evaluate();
    return delivered;
  }

  // ------------------------------------------------------------ other controllers (ESP32, Wiren Board …)
  private eeproms = new Map<string, Uint8Array>();

  controller(id: string): ControllerIO {
    const io = this.controllers.get(id);
    if (!io) throw new SimError('RuntimeError', `Controller "${id}" is not in the workspace.`);
    return io;
  }

  /** the board has power: ESP32 from USB (or its 5V/3V3 pins), Wiren Board from V+ (9…48 V) */
  boardPowered(id: string): boolean {
    const c = this.comp(id);
    if (!c) return false;
    const v = this.vis.get(id);
    return !!v && v.powered !== false && (this.propsOf(c).fault ?? 'none') !== 'power_fail';
  }

  private requireBoard(id: string): ControllerIO {
    const io = this.controller(id);
    if (!this.boardPowered(id)) throw new SimError('OSError', `${this.comp(id)?.label || id} has no power${io.def.type === 'wb74' ? ' (connect a 9…48 V DC supply to V+ and GND)' : ''}.`);
    return io;
  }

  controllerStart(id: string) {
    const io = this.controller(id);
    this.closeControllerUarts(id);
    io.reset();
    io.running = true;
    this.evaluate();
  }

  controllerEnd(id: string) {
    const io = this.controllers.get(id);
    if (!io) return;
    this.closeControllerUarts(id);
    this.network.dropController(id);
    io.running = false;
    io.reset();
    this.evaluate();
  }

  private closeControllerUarts(id: string) {
    for (const k of [...this.uarts.keys()]) if (k.startsWith(id + ':')) {
      this.uarts.delete(k);
      this.rxq.delete(k);
    }
  }

  /** machine.UART / HardwareSerial on a microcontroller: any TX/RX pins (GPIO matrix) */
  mcuUartOpen(id: string, n: number, tx: number, rx: number, baud: number, t = this.clock.now()) {
    const io = this.requireBoard(id);
    const key = `${id}:UART${n}`;
    if (this.uarts.has(key)) this.mcuUartClose(id, n);
    this.boardPin(io, tx, 'out');
    this.boardPin(io, rx, 'in');
    for (const p of [tx, rx]) {
      const owner = io.claims.get(p);
      if (owner && owner !== `UART${n}` && !(io.def.pinNames === 'label' && owner.startsWith('pinMode('))) throw new SimError('OSError', `${this.pinLabel(io, p)} is already used by ${owner}`);
    }
    io.claims.set(tx, `UART${n}`);
    io.claims.set(rx, `UART${n}`);
    Object.assign(io.pin(tx)!, { mode: 'alt', alt: `UART${n} TX`, pull: 'none', value: 1 });
    Object.assign(io.pin(rx)!, { mode: 'alt', alt: `UART${n} RX`, pull: 'none' });
    this.uarts.set(key, { baud, port: `UART${n}`, ctrl: id, tx, rx });
    this.rxq.set(key, []);
    this.pyEvent('bus', `${id}: ${io.def.pinNames === 'label' ? (n === 0 ? 'Serial (USART0)' : 'SoftwareSerial') : `UART${n}`} opened at ${baud} baud (TX ${this.pinLabel(io, tx)}, RX ${this.pinLabel(io, rx)})`);
    this.evaluate(t);
    // another part on the TX or RX net (a module wired to D0/D1)
    const nets = this.mcuBusNets(id, [tx, rx]);
    return { wired: nets.some((nid) => nid !== undefined && [...this.net.nets[nid].comps].some((c) => c !== id)) };
  }

  mcuUartClose(id: string, n: number) {
    const io = this.controllers.get(id);
    const key = `${id}:UART${n}`;
    const u = this.uarts.get(key);
    if (!io || !u) return;
    for (const p of [u.tx!, u.rx!]) {
      io.claims.delete(p);
      io.pins.set(p, freshPin(p));
    }
    this.uarts.delete(key);
    this.rxq.delete(key);
    this.evaluate();
  }

  mcuUartWrite(id: string, n: number, bytes: number[], t = this.clock.now()) {
    const key = `${id}:UART${n}`;
    if (!this.uarts.has(key)) throw new SimError('OSError', `UART${n} is not initialised`);
    this.uartSend(key, bytes, t);
  }

  mcuUartRead(id: string, n: number, max: number, t = this.clock.now()): number[] {
    const q = this.rxq.get(`${id}:UART${n}`);
    if (!q) throw new SimError('OSError', `UART${n} is not initialised`);
    const out: number[] = [];
    while (q.length && q[0].t <= t && out.length < max) out.push(q.shift()!.b);
    return out;
  }

  mcuUartAny(id: string, n: number, t = this.clock.now()) {
    const q = this.rxq.get(`${id}:UART${n}`);
    if (!q) return 0;
    let k = 0;
    for (const e of q) if (e.t <= t) k++;
    return k;
  }

  /** the board pin a firmware number refers to, checked for the requested use */
  boardPin(io: ControllerIO, num: number, use: 'in' | 'out' | 'pwm' | 'adc' | 'any' = 'any') {
    const p = io.byNum.get(num);
    const fam = io.def.family;
    const name = io.def.pinNames === 'label' ? p?.label ?? `pin ${num}` : fam === 'mcu' ? `GPIO${num}` : String(num);
    if (!p) throw new SimError('ValueError', `invalid pin: ${name} is not available on the ${io.def.model}`);
    if (p.caps.flash) throw new SimError('ValueError', `${name} (${p.label}) is connected to the module's SPI flash and cannot be used as a GPIO`);
    if ((use === 'out' || use === 'pwm') && !p.caps.output) throw new SimError('ValueError', `${name} is input-only (GPIO34–39 have no output driver)`);
    if (use === 'adc' && !p.caps.adc) throw new SimError('ValueError', `${name} has no ADC channel (ADC pins: GPIO32–39 on ADC1, 0/2/4/12–15/25–27 on ADC2)`);
    return p;
  }

  private mcuPinName(io: ControllerIO, num: number) {
    return `${this.comp(io.id)?.label || io.id} ${io.def.family === 'mcu' && io.def.pinNames !== 'label' ? `GPIO${num}` : io.byNum.get(num)?.label ?? num}`;
  }

  /** short pin name for messages: GPIO23 on an ESP32, D13 / A0 on an Arduino */
  private pinLabel(io: ControllerIO, num: number) {
    return io.def.pinNames === 'label' ? io.byNum.get(num)?.label ?? String(num) : `GPIO${num}`;
  }

  mcuSetup(id: string, num: number, mode: 'input' | 'output', pull: 'up' | 'down' | 'none', owner: string, initial = 0, t?: number) {
    const io = this.requireBoard(id);
    const p = this.boardPin(io, num, mode === 'output' ? 'out' : 'in');
    const cur = io.claims.get(num);
    if (cur && cur !== owner) throw new SimError('OSError', `${this.pinLabel(io, num)} is already in use by ${cur}`);
    io.claims.set(num, owner);
    const g = io.pins.get(num)!;
    if (mode === 'input' && pull !== 'none' && !(pull === 'up' ? p.caps.pullUp : p.caps.pullDown)) {
      this.issueOnce('W_NO_INTERNAL_PULL', { pin: this.mcuPinName(io, num) }, 'warning', [id]);
      pull = 'none';
    }
    g.mode = mode;
    g.pull = mode === 'input' ? pull : 'none';
    g.value = initial ? 1 : 0;
    g.pwmDuty = 0;
    g.pattern = null;
    g.owner = owner;
    if (p.caps.strapping) this.issueOnce('I_STRAPPING_PIN', { pin: this.mcuPinName(io, num), note: p.caps.strapping }, 'info', [id]);
    this.pyEvent('gpio', `${this.mcuPinName(io, num)} → ${mode.toUpperCase()}${mode === 'input' ? `, pull ${pull}` : ''} · ${owner}`);
    this.evaluate(t);
  }

  mcuRelease(id: string, num: number, t?: number) {
    const io = this.controllers.get(id);
    if (!io) return;
    if (io.claims.delete(num)) this.releases++;
    io.watchers.delete(num);
    if (io.pins.has(num)) io.pins.set(num, freshPin(num));
    this.evaluate(t);
  }

  mcuWrite(id: string, num: number, v: number, t?: number) {
    const io = this.requireBoard(id);
    this.boardPin(io, num, 'out');
    const g = io.pins.get(num)!;
    if (g.mode !== 'output' && g.mode !== 'pwm') throw new SimError('OSError', `${this.pinLabel(io, num)} is not configured as an output`);
    const nv: 0 | 1 = v ? 1 : 0;
    const changed = g.mode !== 'output' || g.value !== nv;
    g.mode = 'output';
    g.value = nv;
    if (changed) {
      this.log(`${this.mcuPinName(io, num)} → ${nv ? 'HIGH' : 'LOW'}`);
      this.evaluate(t);
    }
  }

  mcuPwm(id: string, num: number, freq: number, duty: number, t?: number) {
    const io = this.requireBoard(id);
    this.boardPin(io, num, 'pwm');
    const g = io.pins.get(num)!;
    if (g.mode === 'input' && io.claims.has(num) && !io.claims.get(num)!.startsWith('pwm') && io.def.pinNames !== 'label') throw new SimError('OSError', `GPIO${num} is configured as an input`);
    io.claims.set(num, io.claims.get(num) ?? 'pwm');
    g.mode = 'pwm';
    g.pwmFreq = Math.max(0, freq);
    g.pwmDuty = Math.max(0, Math.min(1, duty));
    this.evaluate(t);
  }

  /** ESP32 DAC (GPIO25/26): 8-bit level, 0…3.3 V */
  mcuDac(id: string, num: number, value: number, t?: number) {
    const io = this.requireBoard(id);
    const p = this.boardPin(io, num, 'out');
    if (!p.caps.dac) throw new SimError('ValueError', `GPIO${num} has no DAC (ESP32 DAC channels: GPIO25, GPIO26)`);
    const owner = io.claims.get(num);
    if (owner && owner !== 'DAC') throw new SimError('OSError', `GPIO${num} is already used by ${owner}`);
    io.claims.set(num, 'DAC');
    const g = io.pins.get(num)!;
    Object.assign(g, { mode: 'alt', alt: 'DAC', pull: 'none', pwmDuty: Math.max(0, Math.min(255, Math.round(value))) / 255 });
    io.dac.set(num, 3.3 * g.pwmDuty);
    this.evaluate(t);
  }

  /** digital level seen by a controller pin at time t (through the real circuit) */
  mcuReadLevel(id: string, num: number, t = this.clock.now()): { value: 0 | 1; v: number | null; floating: boolean } {
    const io = this.controller(id);
    const g = io.pins.get(num) ?? freshPin(num);
    if (g.mode === 'output') return { value: g.value, v: g.value ? io.def.logicV : 0, floating: false };
    const fromPull = (): { value: 0 | 1; v: number | null; floating: boolean } =>
      g.pull === 'up' ? { value: 1, v: io.def.logicV, floating: false } : g.pull === 'down' ? { value: 0, v: 0, floating: false } : { value: Math.random() < 0.5 ? 1 : 0, v: null, floating: true };
    const netId = this.net.boardNet.get(id)?.get(num);
    if (netId === undefined) return fromPull();
    if (![...this.net.nets[netId].comps].some((c) => c !== id)) return fromPull();
    const r = this.timeVarying() ? this.solveOnce(this.instantLevels(t), t, false) : this.mainResult();
    const node = this.net.groundNets.has(netId) ? GND : r.nodeOf.get(netId);
    if (node === undefined) return fromPull();
    if (node >= 0 && !r.sol.driven[node]) return { value: Math.random() < 0.5 ? 1 : 0, v: null, floating: true };
    const v = r.sol.volt(node);
    return { value: v >= io.def.logicV / 2 ? 1 : 0, v, floating: false };
  }

  mcuRead(id: string, num: number, t?: number) {
    const io = this.requireBoard(id);
    this.boardPin(io, num, 'in');
    const r = this.mcuReadLevel(id, num, t);
    const g = io.pins.get(num)!;
    if (r.floating && g.mode === 'input') this.issueOnce('W_MCU_FLOATING_INPUT', { pin: this.mcuPinName(io, num) }, 'warning', [id]);
    else if (!r.floating) this.resolveIssue('W_MCU_FLOATING_INPUT', (p) => p.pin === this.mcuPinName(io, num));
    return r;
  }

  /**
   * ESP32 SAR ADC: 12-bit reading of the voltage on the pin. Linear model over the attenuation's
   * full scale (11 dB ≈ 0…3.3 V, the Arduino and MicroPython default); the real converter is
   * non-linear near both ends. ADC2 is unavailable while Wi-Fi is active, as on the chip.
   */
  mcuAdc(id: string, num: number, attenDb = 11, t = this.clock.now()): { raw: number; volts: number } {
    const io = this.requireBoard(id);
    const p = this.boardPin(io, num, 'adc');
    if (p.caps.adc!.unit === 2 && this.rtOf(id).wifi) throw new SimError('OSError', `GPIO${num} is on ADC2, which cannot be used while Wi-Fi is active — use an ADC1 pin (GPIO32–39)`);
    const full = attenDb >= 11 ? 3.3 : attenDb >= 6 ? 2.2 : attenDb >= 2.5 ? 1.5 : 1.1;
    const netId = this.net.boardNet.get(id)?.get(num);
    let v: number | null = null;
    if (netId !== undefined && [...this.net.nets[netId].comps].some((c) => c !== id)) {
      const r = this.mainResult();
      const node = this.net.groundNets.has(netId) ? GND : r.nodeOf.get(netId);
      if (node !== undefined && (node < 0 || r.sol.driven[node])) v = r.sol.volt(node);
    }
    if (v === null) {
      this.issueOnce('W_FLOATING_ADC', { pin: this.mcuPinName(io, num) }, 'warning', [id]);
      v = Math.random() * full;
    }
    const raw = Math.round(Math.max(0, Math.min(1, v / full)) * 4095);
    return { raw, volts: Math.max(0, Math.min(full, v)) };
  }

  /**
   * Voltage on a controller pin through the circuit (null when nothing drives the net). Used by
   * the Arduino Uno core, which does the 10-bit conversion against its own reference.
   */
  mcuVolts(id: string, num: number, t = this.clock.now()): number | null {
    const io = this.requireBoard(id);
    if (!io.byNum.has(num)) return null;
    const netId = this.net.boardNet.get(id)?.get(num);
    const g = io.pins.get(num);
    if (g && (g.mode === 'output' || g.mode === 'pwm')) {
      // a pin driven by the board itself (analogRead of an output reads its own level)
      if (netId === undefined || ![...this.net.nets[netId].comps].some((c) => c !== id)) return g.mode === 'pwm' ? io.def.logicV * g.pwmDuty : g.value ? io.def.logicV : 0;
    }
    if (netId === undefined || ![...this.net.nets[netId].comps].some((c) => c !== id)) {
      if (g?.pull === 'up') return io.def.logicV;
      if (num < 30) this.issueOnce('W_FLOATING_ADC', { pin: this.mcuPinName(io, num) }, 'warning', [id]);
      return null;
    }
    const r = this.timeVarying() ? this.solveOnce(this.instantLevels(t), t, false) : this.mainResult();
    const node = this.net.groundNets.has(netId) ? GND : r.nodeOf.get(netId);
    if (node === undefined) return null;
    if (node >= 0 && !r.sol.driven[node]) {
      if (num < 30) this.issueOnce('W_FLOATING_ADC', { pin: this.mcuPinName(io, num) }, 'warning', [id]);
      return null;
    }
    if (num < 30) this.resolveIssue('W_FLOATING_ADC', (p) => p.pin === this.mcuPinName(io, num));
    return r.sol.volt(node);
  }

  /**
   * pulseIn(): a pulse at `state` that a part schedules on this pin's net (HC-SR04 echo) within
   * the timeout. Returns its start and end in simulation time, checked through the circuit.
   */
  mcuPulse(id: string, num: number, state: 0 | 1, timeoutS: number, t = this.clock.now()): { from: number; until: number } | null {
    const io = this.requireBoard(id);
    if (!io.byNum.has(num)) return null;
    for (const c of this.doc.components) {
      const r = this.rt.get(c.id);
      if (!r || typeof r.echoFrom !== 'number' || typeof r.echoUntil !== 'number') continue;
      if (r.echoUntil <= t || r.echoFrom > t + timeoutS) continue;
      const mid = (Math.max(r.echoFrom, t) + r.echoUntil) / 2;
      const during = this.mcuReadLevel(id, num, mid);
      const after = this.mcuReadLevel(id, num, r.echoUntil + 1e-4);
      if (during.floating || during.value !== state || after.value === state) continue;
      if (r.echoFrom < t) continue; // started before pulseIn() began waiting: the next one is measured
      const width = r.echoUntil - r.echoFrom;
      if (width > timeoutS) return null;
      return { from: r.echoFrom, until: r.echoUntil };
    }
    return null;
  }

  /**
   * SPI transfer of an Arduino (SCK D13, MOSI D11, MISO D12): the SPI part whose clock/data
   * pins share those nets and whose chip-select net is held LOW by the board answers.
   */
  mcuSpi(id: string, bytes: number[]): number[] {
    const io = this.requireBoard(id);
    const [sck, mosi, miso] = this.mcuBusNets(id, [13, 11, 12]);
    for (const c of this.doc.components) {
      if (!isSPI(c.type)) continue;
      const m = getPart(c.type);
      const pn = (m as any).spiPins ?? { sck: 'CLK', mosi: 'DIN', miso: 'DOUT', cs: 'CS', gnd: 'DGND' };
      if (this.pinNet(c.id, pn.sck) !== sck || this.pinNet(c.id, pn.mosi) !== mosi || (pn.miso && this.pinNet(c.id, pn.miso) !== miso)) continue;
      if (!this.vis.get(c.id)?.powered || !this.net.groundNets.has(this.pinNet(c.id, pn.gnd))) continue;
      const csNet = this.pinNet(c.id, pn.cs);
      const csPin = [...(this.net.boardNet.get(id) ?? new Map()).entries()].find(([, n]) => n === csNet)?.[0];
      if (csPin === undefined) continue;
      const g = io.pins.get(csPin);
      if (!g || g.mode !== 'output' || g.value !== 0) continue;
      const out = this.device(c.id)!.spiXfer!(bytes);
      this.pushBusLog({ t: this.clock.now(), bus: 'SPI0', addr: this.pinLabel(io, csPin), dir: 'x', bytes: [...bytes], peer: c.label || m.name, note: `MISO ${out.map((b) => b.toString(16).padStart(2, '0')).join(' ')}` });
      this.notify();
      return out;
    }
    // nobody selected: MISO is not driven (reads as all ones through the input's leakage)
    return bytes.map(() => 0xff);
  }

  /** EEPROM of a controller (Arduino Uno: 1024 bytes, 0xFF when erased); survives program runs */
  eeprom(id: string): Uint8Array {
    let e = this.eeproms.get(id);
    if (!e) this.eeproms.set(id, (e = new Uint8Array(1024).fill(0xff)));
    return e;
  }

  mcuWatch(id: string, num: number, on: boolean, bounceMs = 0) {
    const io = this.controller(id);
    if (!on) {
      io.watchers.delete(num);
      return;
    }
    io.watchers.set(num, { last: this.mcuReadLevel(id, num).value, bounceMs, lastEdgeT: -1e9, pulse: false });
  }

  private detectControllerEdges(t: number) {
    for (const [id, io] of this.controllers) {
      if (!io.running) continue;
      for (const [num, w] of io.watchers) {
        const lv = this.mcuReadLevel(id, num, t).value;
        if (w.last !== null && lv !== w.last && (t - w.lastEdgeT) * 1000 >= w.bounceMs) {
          w.lastEdgeT = t;
          io.pushEvent({ k: 'edge', pin: num, v: lv, t });
        }
        w.last = lv;
      }
    }
  }

  private mcuBusNets(id: string, nums: number[]) {
    return nums.map((n) => this.net.boardNet.get(id)?.get(n));
  }

  mcuI2cScan(id: string, sda: number, scl: number): number[] {
    const io = this.requireBoard(id);
    this.boardPin(io, sda, 'out');
    this.boardPin(io, scl, 'out');
    const [a, b] = this.mcuBusNets(id, [sda, scl]);
    return [...new Set(this.i2cDevicesOn(a, b).map((x) => x.d.i2cAddress!()))].sort((x, y) => x - y);
  }

  mcuI2c(id: string, sda: number, scl: number, addr: number, write: number[] | null, readN: number): number[] {
    this.requireBoard(id);
    const [a, b] = this.mcuBusNets(id, [sda, scl]);
    const devs = this.i2cDevicesOn(a, b).filter((x) => x.d.i2cAddress!() === addr);
    const hex = `0x${addr.toString(16).padStart(2, '0')}`;
    const bus = 'I2C1' as const;
    if (devs.length === 0) {
      this.pushBusLog({ t: this.clock.now(), bus, addr: hex, dir: write && write.length ? 'w' : 'r', bytes: write ?? [], peer: '—', note: `${this.comp(id)?.label || id} (SDA GPIO${sda}, SCL GPIO${scl}): NACK, no device at this address` });
      this.notify();
      throw new SimError('OSError', '[Errno 19] ENODEV (no I2C device answers at this address)');
    }
    if (devs.length > 1) throw new SimError('OSError', '[Errno 5] EIO (two devices answer at the same address)');
    const d = devs[0].d;
    const peer = devs[0].c.label || getPart(devs[0].c.type).name;
    if (write && write.length) {
      d.i2cWrite?.(write);
      this.pushBusLog({ t: this.clock.now(), bus, addr: hex, dir: 'w', bytes: [...write], peer });
    }
    const out = readN > 0 ? d.i2cRead?.(readN) ?? new Array(readN).fill(0xff) : [];
    if (readN > 0) this.pushBusLog({ t: this.clock.now(), bus, addr: hex, dir: 'r', bytes: [...out], peer });
    this.notify();
    return out;
  }

  mcuDht(id: string, num: number, kind?: 'DHT11' | 'DHT22') {
    const io = this.requireBoard(id);
    this.boardPin(io, num, 'in');
    return this.dhtReadNet(this.net.boardNet.get(id)?.get(num), this.mcuPinName(io, num), kind);
  }

  mcuW1Scan(id: string, num: number): string[] {
    const io = this.requireBoard(id);
    this.boardPin(io, num, 'out');
    return this.w1ListNet(this.net.boardNet.get(id)?.get(num));
  }

  mcuW1Read(id: string, num: number, rom: string): string | null {
    this.requireBoard(id);
    return this.w1Read(rom, this.net.boardNet.get(id)?.get(num));
  }

  mcuNeopixel(id: string, num: number, pixels: number[][]): number {
    const io = this.requireBoard(id);
    this.boardPin(io, num, 'out');
    return this.ws2812ShowNet(this.net.boardNet.get(id)?.get(num), pixels);
  }

  cpuTemp() {
    return 48 + (this.running ? 4 : 0) + Math.sin(this.clock.now() / 30) * 1.5;
  }

  // ------------------------------------------------------------ UI interactions
  pressButton(compId: string, pressed: boolean) {
    this.rtOf(compId).pressed = pressed;
    this.evaluate();
  }

  nextionTouch(compId: string, name: string, press: boolean) {
    const d = this.device(compId) as NextionRuntime | null;
    d?.touch(name, press, this.clock.now());
  }

  serialType(compId: string, text: string) {
    const d = this.device(compId) as SerialTerminal | null;
    d?.type(text, this.clock.now());
  }

  setPiPowered(on: boolean) {
    this.piPowered = on;
    this.evaluate();
  }

  resetSimulation() {
    for (const w of this.wb.values()) w.reset();
    this.network.reset();
    this.rt.clear();
    this.devices.clear();
    this.powerState.clear();
    this.uartLog = [];
    this.busLog = [];
    this.readLog = [];
    this.pyEvents = [];
    this.logs = [];
    this.runtimeIssues.clear();
    this.farm.reset(this.doc.farm, this.clock.now());
    this.evaluate();
  }

  gpioStateTable() {
    return this.gpio.map((g) => ({
      ...g,
      phys: BCM_TO_PHYS[g.bcm],
      level: this.readLevel(g.bcm).value,
      v: this.net.gpioNet.has(g.bcm) ? this.netVoltage(this.net.gpioNet.get(g.bcm)!) : null,
      owner: this.claims.get(g.bcm),
    }));
  }
}

function garble(bytes: number[]) {
  return bytes.map((b, i) => (b * 37 + 91 + i * 13) & 0xff);
}

function mergeVis(parts: { v: Record<string, any>; w: number }[]): Record<string, any> {
  if (parts.length === 1) return parts[0].v;
  const total = parts.reduce((s, p) => s + p.w, 0) || 1;
  const out: Record<string, any> = {};
  const heaviest = parts.reduce((a, b) => (b.w > a.w ? b : a));
  for (const key of Object.keys(heaviest.v)) {
    const vals = parts.map((p) => p.v[key]);
    if (vals.every((x) => typeof x === 'number')) out[key] = parts.reduce((s, p) => s + p.v[key] * p.w, 0) / total;
    else if (vals.every((x) => typeof x === 'boolean')) out[key] = parts.reduce((s, p) => s + (p.v[key] ? p.w : 0), 0) / total >= 0.5;
    else out[key] = heaviest.v[key];
  }
  return out;
}
