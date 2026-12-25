// Calls from a microcontroller program (MicroPython or Arduino) to the simulation engine.
// Every call is bound to ONE controller (its component id): the program can only touch the
// pins and buses of its own board.
import { SimError, type Simulator } from '../../engine/simulator';
import type { McuEvent } from '../../engine/controllers';

export interface McuHooks {
  /** text the program sends to its serial console (Serial / print) */
  console?(text: string): void;
  /** the program asked for a board reset (machine.reset / ESP.restart) */
  reset?(): void;
  /** bytes the Serial Monitor sent to the board (Arduino Uno USB serial) */
  rx?: ConsoleRx;
  /** the sketch opened Serial at this baud rate */
  baud?(baud: number): void;
}

/**
 * Receive side of the Uno's USB serial (ATmega16U2 → USART0 RX): bytes typed in the Serial
 * Monitor arrive at the board's baud rate into the core's 64-byte ring buffer (63 usable);
 * bytes that arrive while it is full are lost, as on the real board. With a different baud
 * rate on the monitor the board receives garbage.
 */
export class ConsoleRx {
  private pending: { t: number; b: number }[] = [];
  private buf: number[] = [];
  /** baud rate of Serial.begin() on the board (0 = Serial not started) */
  boardBaud = 0;
  /** bytes the board received while its buffer was full */
  dropped = 0;

  send(bytes: number[], t: number, monitorBaud: number) {
    if (!this.boardBaud) return; // USART receiver disabled: the bytes are lost
    const data = monitorBaud === this.boardBaud ? bytes : bytes.map((b, i) => (b * 37 + 91 + i * 13) & 0xff);
    const start = Math.max(t, this.pending.length ? this.pending[this.pending.length - 1].t : 0);
    data.forEach((b, i) => this.pending.push({ t: start + ((i + 1) * 10) / monitorBaud, b }));
  }

  private pump(t: number) {
    while (this.pending.length && this.pending[0].t <= t) {
      const e = this.pending.shift()!;
      if (this.buf.length >= 63) this.dropped++;
      else this.buf.push(e.b);
    }
  }

  any(t: number) {
    this.pump(t);
    return this.buf.length;
  }

  read(t: number) {
    this.pump(t);
    return this.buf.length ? this.buf.shift()! : -1;
  }

  reset() {
    this.pending = [];
    this.buf = [];
    this.boardBaud = 0;
  }
}

function hash32(s: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return h;
}

/** Synchronous request; returns a JSON-serialisable value or throws SimError. */
export function mcuCall(sim: Simulator, id: string, method: string, a: any, t: number, hooks: McuHooks = {}): any {
  switch (method) {
    case 'pin.setup':
      sim.mcuSetup(id, a.pin, a.mode, a.pull ?? 'none', a.owner ?? `GPIO${a.pin}`, a.value ?? 0, t);
      return null;
    case 'pin.write':
      sim.mcuWrite(id, a.pin, a.v, t);
      return null;
    case 'pin.read':
      return sim.mcuRead(id, a.pin, t).value;
    case 'pin.release':
      sim.mcuRelease(id, a.pin, t);
      return null;
    case 'pin.irq':
      sim.mcuWatch(id, a.pin, !!a.on, a.bounce ?? 0);
      return null;
    case 'pwm.set':
      sim.mcuPwm(id, a.pin, a.freq, a.duty, t);
      return null;
    case 'dac.write':
      sim.mcuDac(id, a.pin, a.v, t);
      return null;
    case 'adc.check':
      sim.boardPin(sim.controller(id), a.pin, 'adc');
      return null;
    case 'adc.read':
      return sim.mcuAdc(id, a.pin, a.atten ?? 11, t);
    case 'i2c.open':
      return null;
    case 'i2c.scan':
      return sim.mcuI2cScan(id, a.sda, a.scl);
    case 'i2c.xfer':
      return sim.mcuI2c(id, a.sda, a.scl, a.addr, a.w ?? null, a.n ?? 0);
    case 'dht.read': {
      const r = sim.mcuDht(id, a.pin, a.kind) as any;
      if (r.error) throw new SimError('OSError', '[Errno 110] ETIMEDOUT');
      return { t: r.temperature, h: r.humidity };
    }
    case 'ow.open':
      return null;
    case 'ow.scan':
      return sim.mcuW1Scan(id, a.pin);
    case 'ow.temp': {
      const txt = sim.mcuW1Read(id, a.pin, a.rom);
      if (!txt || !/YES/.test(txt)) throw new SimError('OSError', '[Errno 5] EIO: CRC error or sensor not found');
      return Number(/t=(-?\d+)/.exec(txt)![1]) / 1000;
    }
    case 'uart.open':
      return sim.mcuUartOpen(id, a.n, a.tx, a.rx, a.baud, t);
    case 'console.baud':
      if (hooks.rx) hooks.rx.boardBaud = Number(a.baud) || 0;
      hooks.baud?.(Number(a.baud) || 0);
      return null;
    case 'console.any':
      return hooks.rx ? hooks.rx.any(t) : 0;
    case 'console.read':
      return hooks.rx ? hooks.rx.read(t) : -1;
    case 'pin.volts':
      return sim.mcuVolts(id, a.pin, t);
    case 'pin.pulse':
      return sim.mcuPulse(id, a.pin, a.state ? 1 : 0, Number(a.timeout) || 1, t);
    case 'spi.xfer':
      return sim.mcuSpi(id, a.d ?? []);
    case 'eeprom.write':
      sim.eeprom(id)[a.a & 1023] = a.v & 0xff;
      return null;
    case 'uart.close':
      sim.mcuUartClose(id, a.n);
      return null;
    case 'uart.write':
      sim.mcuUartWrite(id, a.n, a.d, t);
      return a.d.length;
    case 'uart.read':
      return { d: sim.mcuUartRead(id, a.n, a.max ?? 4096, t), any: sim.mcuUartAny(id, a.n, t) };
    case 'uart.any':
      return sim.mcuUartAny(id, a.n, t);
    case 'np.write':
      sim.mcuNeopixel(id, a.pin, a.px);
      return null;
    // ---- virtual Wi-Fi / MQTT (the Wiren Board access point and broker)
    case 'wifi.connect':
      sim.network.connectWifi(id, String(a.ssid ?? ''), String(a.key ?? a.password ?? ''), t);
      return null;
    case 'wifi.disconnect':
      sim.network.disconnectWifi(id);
      return null;
    case 'wifi.status':
      return sim.network.wifiStatus(id, t);
    case 'wifi.ip':
      return sim.network.wifiStatus(id, t).ip;
    case 'wifi.rssi':
      return sim.network.wifiStatus(id, t).rssi;
    case 'wifi.scan':
      return sim.network.scan();
    case 'mqtt.connect':
      return sim.network.mqttConnect(id, a.client, String(a.host ?? ''), Number(a.port) || 1883, t);
    case 'mqtt.disconnect':
      sim.network.mqttDisconnect(id, a.client);
      return null;
    case 'mqtt.connected':
      return sim.network.connected(id, a.client);
    case 'mqtt.ping':
      if (!sim.network.connected(id, a.client)) throw new SimError('OSError', '[Errno 128] ENOTCONN (MQTT client is not connected)');
      return null;
    case 'mqtt.publish':
      sim.network.publish(id, String(a.topic), String(a.payload ?? ''), !!a.retain, t, a.client);
      return null;
    case 'mqtt.subscribe':
      sim.network.subscribe(id, String(a.topic), t, a.client);
      return null;
    case 'mqtt.unsubscribe':
      sim.network.unsubscribe(id, String(a.topic), a.client);
      return null;
    case 'mqtt.next':
      return sim.network.next(id, a.client);
    case 'mqtt.state':
      return sim.network.connected(id, a.client) ? 0 : -1;
    case 'events.take':
      return sim.controller(id).takeEvents().filter((e: McuEvent) => e.k !== 'stop');
    case 'board.uid': {
      const h = hash32(id);
      return [0x24, 0x0a, 0xc4, (h >>> 16) & 0xff, (h >>> 8) & 0xff, h & 0xff];
    }
    case 'board.reset':
      hooks.reset?.();
      throw new SimError('SystemExit', 'machine.reset()');
    case 'console':
      hooks.console?.(String(a.text ?? ''));
      return null;
    default:
      throw new SimError('NotImplementedError', `${method} is not available on this controller`);
  }
}

/** Fire-and-forget request (writes); errors become a console warning instead of an exception. */
export function mcuPost(sim: Simulator, id: string, method: string, a: any, t: number, hooks: McuHooks = {}) {
  try {
    mcuCall(sim, id, method, a, t, hooks);
  } catch (e: any) {
    hooks.console?.(`\n[simulator] ${e?.message ?? e}\n`);
  }
}
