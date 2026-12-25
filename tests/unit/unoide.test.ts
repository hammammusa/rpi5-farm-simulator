// The simulated Arduino IDE: every File › Examples sketch must build for the Uno, every example
// circuit must reference real parts and pins, and the main examples must behave on their circuit
// as they do on a real board. Also: Auto Format, the Serial RX model and the installed-library store.
import { describe, expect, it } from 'vitest';
import { CircuitBuilder } from '../../src/engine/project';
import { getPart, hasPart } from '../../src/engine/parts';
import { compileUno } from '../../src/runtime/arduino/uno/toolchain';
import { defaultInstalled, LIBRARY_BY_NAME, UNO_LIBRARIES } from '../../src/runtime/arduino/uno/libraries';
import { installedLibraries } from '../../src/runtime/arduino/uno/installed';
import { ConsoleRx } from '../../src/runtime/mcu/dispatch';
import { IDE_EXAMPLES, examplesFor, type IdeExample } from '../../src/ui/ide/examples';
import { autoFormat } from '../../src/ui/ide/ArduinoEditor';
import { McuHarness, runClang } from './mcuharness';

const ALL = { ...defaultInstalled(), ...Object.fromEntries(UNO_LIBRARIES.map((l) => [l.name, l.versions[0]])) };
const ex = (name: string) => IDE_EXAMPLES.find((e) => e.name === name)!;

function pinsOf(type: string, props: Record<string, any> = {}) {
  const p = getPart(type).pins;
  return (typeof p === 'function' ? p(props) : p).map((d) => d.id);
}

/** the circuit File › Examples places next to the Uno (`ADD THE EXAMPLE CIRCUIT`) */
function exampleDoc(e: IdeExample) {
  const b = new CircuitBuilder().add('uno', 'arduino_uno', 0, 0);
  for (const p of e.parts ?? []) b.add(p.id, p.type, p.dx, p.dy, p.props ?? {});
  for (const [a, c, col] of e.wires ?? []) b.wire(a, c, col);
  const d = b.doc();
  d.files.push({ name: 'uno/uno.ino', content: e.code });
  d.controllers = { uno: { language: 'arduino', main: 'uno/uno.ino' } };
  return d;
}

describe('File › Examples of the simulated Arduino IDE', () => {
  it('has the classic built-in folders and the library examples', () => {
    const f = examplesFor({});
    expect([...new Set(f.builtin.map((e) => e.folder))]).toEqual(['01.Basics', '02.Digital', '03.Analog', '04.Communication', '05.Control']);
    expect(f.builtin.map((e) => e.name)).toContain('Blink');
    expect(f.uno.map((e) => e.folder)).toEqual(expect.arrayContaining(['EEPROM', 'Servo']));
    expect(f.custom).toEqual([]); // custom-library examples appear only once the library is installed
    expect(examplesFor(ALL).custom.length).toBeGreaterThanOrEqual(5);
    for (const e of IDE_EXAMPLES) if (e.library) expect(LIBRARY_BY_NAME.has(e.library), e.library).toBe(true);
  });

  it('every example circuit uses existing parts and pins', () => {
    for (const e of IDE_EXAMPLES) {
      const types: Record<string, string> = { uno: 'arduino_uno' };
      const props: Record<string, any> = {};
      for (const p of e.parts ?? []) {
        expect(hasPart(p.type), `${e.name}: ${p.type}`).toBe(true);
        types[p.id] = p.type;
        props[p.id] = p.props;
      }
      for (const w of e.wires ?? [])
        for (const end of [w[0], w[1]]) {
          const [c, pin] = end.split('.');
          expect(types[c], `${e.name}: ${end}`).toBeDefined();
          expect(pinsOf(types[c], props[c]), `${e.name}: ${end}`).toContain(pin);
        }
    }
  });

  for (const e of IDE_EXAMPLES)
    it(`${e.folder} › ${e.name} compiles for the Arduino Uno`, async () => {
      const r = await compileUno(runClang, [{ name: 'uno/uno.ino', content: e.code }], 'uno/uno.ino', 'uno', { installed: ALL });
      expect(r.ok, r.output).toBe(true);
      expect(r.output).toMatch(/Sketch uses \d+ bytes/);
      expect(r.sizes!.flash).toBeLessThan(32256);
      expect(r.sizes!.ram).toBeLessThan(2048);
    }, 120_000);
});

describe('IDE examples on their circuits', () => {
  it('Blink: the L LED and D13 toggle every second', async () => {
    const h = new McuHarness(exampleDoc(ex('Blink')));
    const seen = new Set<boolean>();
    h.onWait = (hh) => {
      seen.add(!!hh.sim.vis.get('uno')?.l);
    };
    const r = await h.runUno('uno', 2.3);
    expect(r.status, r.stderr).not.toBe('error');
    expect([...seen].sort()).toEqual([false, true]);
  }, 120_000);

  it('AnalogReadSerial: the potentiometer at mid travel reads about 512', async () => {
    const h = new McuHarness(exampleDoc(ex('AnalogReadSerial')));
    const r = await h.runUno('uno', 0.2);
    const vals = r.stdout.trim().split(/\r?\n/).map(Number);
    expect(vals.length).toBeGreaterThan(10);
    for (const v of vals) expect(Math.abs(v - 512)).toBeLessThan(8);
  }, 120_000);

  it('ReadAnalogVoltage prints volts (≈2.5 V)', async () => {
    const h = new McuHarness(exampleDoc(ex('ReadAnalogVoltage')));
    const r = await h.runUno('uno', 0.1);
    const v = Number(r.stdout.trim().split(/\r?\n/).pop());
    expect(v).toBeGreaterThan(2.4);
    expect(v).toBeLessThan(2.6);
  }, 120_000);

  it('DHTtester (with the DHT sensor library installed) prints humidity and temperature', async () => {
    const h = new McuHarness(exampleDoc(ex('DHTtester')));
    const r = await h.runUno('uno', 5);
    expect(r.stdout).toContain('DHTxx test!');
    expect(r.stdout).toMatch(/Humidity: \d+\.\d+%\s+Temperature: \d+\.\d+°C/);
  }, 120_000);

  it('DallasTemperature › Simple reads the DS18B20', async () => {
    const h = new McuHarness(exampleDoc(ex('Simple')));
    const r = await h.runUno('uno', 3);
    expect(r.stdout).toMatch(/Temperature for the device 1 \(index 0\) is: \d+\.\d+/);
  }, 120_000);

  it('BH1750test prints the light level in lx', async () => {
    const h = new McuHarness(exampleDoc(ex('BH1750test')));
    const r = await h.runUno('uno', 2);
    expect(r.stdout).toMatch(/Light: \d+(\.\d+)? lx/);
  }, 120_000);

  it('a custom-library example does not build when its library is not installed', async () => {
    const r = await compileUno(runClang, [{ name: 'uno/uno.ino', content: ex('DHTtester').code }], 'uno/uno.ino', 'uno', { installed: defaultInstalled() });
    expect(r.ok).toBe(false);
    expect(r.output).toContain('fatal error: DHT.h: No such file or directory');
  }, 120_000);
});

describe('IDE helpers', () => {
  it('Auto Format re-indents by braces with two spaces and keeps comments and preprocessor lines', () => {
    const src = '#include <Servo.h>\nvoid setup(){\nif (x) {\n// c\ny();\n}\n  }\n/* a\n* b\n*/\nvoid loop() {\nfor(;;){z("{");}\n}';
    expect(autoFormat(src)).toBe('#include <Servo.h>\nvoid setup(){\n  if (x) {\n    // c\n    y();\n  }\n}\n/* a\n * b\n*/\nvoid loop() {\n  for(;;){z("{");}\n}');
  });

  it('Serial RX: 63-byte buffer, 10 bits per byte, nothing before Serial.begin, garbage on a baud mismatch', () => {
    const rx = new ConsoleRx();
    rx.send([65], 0, 9600);
    expect(rx.any(1)).toBe(0); // Serial not started: the byte is lost
    rx.boardBaud = 9600;
    rx.send([...new TextEncoder().encode('hello')], 0, 9600);
    expect(rx.any(0.5 * (10 / 9600))).toBe(0);
    expect(rx.any(5 * (10 / 9600) + 1e-9)).toBe(5);
    expect(String.fromCharCode(...[0, 1, 2, 3, 4].map(() => rx.read(1)))).toBe('hello');
    rx.send(new Array(100).fill(66), 1, 9600);
    expect(rx.any(2)).toBe(63);
    expect(rx.dropped).toBe(37);
    const bad = new ConsoleRx();
    bad.boardBaud = 9600;
    bad.send([...new TextEncoder().encode('abc')], 0, 115200);
    const got = [bad.read(1), bad.read(1), bad.read(1)];
    expect(String.fromCharCode(...got)).not.toBe('abc');
  });

  it('installed libraries: platform libraries cannot be removed, manager libraries can', () => {
    installedLibraries.reset();
    expect(installedLibraries.get()['Servo']).toBeDefined();
    expect(installedLibraries.get()['DHT sensor library']).toBeUndefined();
    installedLibraries.install('DHT sensor library', '1.4.6');
    expect(installedLibraries.get()['DHT sensor library']).toBe('1.4.6');
    installedLibraries.remove('DHT sensor library');
    expect(installedLibraries.get()['DHT sensor library']).toBeUndefined();
    installedLibraries.remove('EEPROM');
    expect(installedLibraries.get()['EEPROM']).toBeDefined();
  });
});
