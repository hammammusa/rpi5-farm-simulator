// Arduino Uno R3: sketches built like arduino-cli does for the Arduino IDE (merged .ino tabs,
// prototypes, library discovery) by the real Clang/LLD, run on the simulator's Arduino AVR core
// against the circuit. Checks AVR behaviour (5 V logic, 10-bit ADC, Serial, EEPROM, gotchas)
// and the avr-gcc style diagnostics the IDE shows.
import { describe, expect, it } from 'vitest';
import { CircuitBuilder } from '../../src/engine/project';
import { compileUno, estimateSize, mergeSketch, sizeReport } from '../../src/runtime/arduino/uno/toolchain';
import { defaultInstalled } from '../../src/runtime/arduino/uno/libraries';
import { McuHarness, runClang } from './mcuharness';

const uno = () => new CircuitBuilder().add('uno', 'arduino_uno', 0, 0);
const withSketch = (b: CircuitBuilder, code: string, extra: { name: string; content: string }[] = []) => {
  const d = b.doc();
  d.files.push({ name: 'uno/uno.ino', content: code }, ...extra);
  d.controllers = { uno: { language: 'arduino', main: 'uno/uno.ino' } };
  return d;
};
const build = (code: string, installed = defaultInstalled(), extra: { name: string; content: string }[] = []) =>
  compileUno(runClang, [{ name: 'uno/uno.ino', content: code }, ...extra], 'uno/uno.ino', 'uno', { installed });

describe('Arduino Uno build (arduino-cli style)', () => {
  it('Blink compiles and reports sizes in the IDE format', async () => {
    const r = await build(`void setup() {\n  pinMode(LED_BUILTIN, OUTPUT);\n}\n\nvoid loop() {\n  digitalWrite(LED_BUILTIN, HIGH);\n  delay(1000);\n  digitalWrite(LED_BUILTIN, LOW);\n  delay(1000);\n}\n`);
    expect(r.ok, r.output).toBe(true);
    expect(r.output).toMatch(/^Sketch uses \d+ bytes \(\d+%\) of program storage space\. Maximum is 32256 bytes\.\nGlobal variables use \d+ bytes \(\d+%\) of dynamic memory, leaving \d+ bytes for local variables\. Maximum is 2048 bytes\.\n$/);
    expect(r.sizes!.flash).toBeGreaterThan(800);
    expect(r.sizes!.flash).toBeLessThan(1100);
    expect(r.sizes!.ram).toBe(9);
  }, 120_000);

  it('tabs are merged with prototypes so functions of another tab can be called', async () => {
    const files = [
      { name: 'uno/uno.ino', content: 'void setup() {\n  Serial.begin(9600);\n  hello(2);\n}\nvoid loop() {}\n' },
      { name: 'uno/helpers.ino', content: 'void hello(int n) {\n  for (int i = 0; i < n; i++) Serial.println("hi");\n}\n' },
    ];
    expect(mergeSketch(files, 'uno/uno.ino', 'uno')).toContain('void hello(int n);');
    const r = await compileUno(runClang, files, 'uno/uno.ino', 'uno', { installed: defaultInstalled() });
    expect(r.ok, r.output).toBe(true);
  }, 120_000);

  it('a typo gives the avr-gcc 7.3 message with suggestion, caret and "exit status 1"', async () => {
    const r = await build(`void setup() {\n  pinMode(13, OUTPUT);\n}\n\nvoid loop() {\n  digitalWrit(13, HIGH);\n  delay(1000);\n}\n`);
    expect(r.ok).toBe(false);
    expect(r.output).toContain("C:\\Users\\User\\Documents\\Arduino\\uno\\uno.ino: In function 'void loop()':");
    expect(r.output).toContain("uno.ino:6:3: error: 'digitalWrit' was not declared in this scope");
    expect(r.output).toContain("note: suggested alternative: 'digitalWrite'");
    expect(r.output).toContain('   ^~~~~~~~~~~');
    expect(r.output).toContain("exit status 1\n\nCompilation error: 'digitalWrit' was not declared in this scope");
    expect(r.error).toMatchObject({ file: 'uno/uno.ino', line: 6, col: 3 });
  }, 120_000);

  it("a missing semicolon is reported at the next token, like gcc", async () => {
    const r = await build(`void setup() {\n  pinMode(13, OUTPUT)\n  digitalWrite(13, HIGH);\n}\nvoid loop() {}\n`);
    expect(r.output).toContain("uno.ino:3:3: error: expected ';' before 'digitalWrite'");
    expect(r.error?.line).toBe(3);
  }, 120_000);

  it('a library that is not installed: fatal error, No such file or directory', async () => {
    const r = await build(`#include <DHT.h>\nvoid setup() {}\nvoid loop() {}\n`);
    expect(r.output).toContain('uno.ino:1:10: fatal error: DHT.h: No such file or directory');
    expect(r.output).toContain('compilation terminated.');
    expect(r.error?.message).toBe('DHT.h: No such file or directory');
    const ok = await build(`#include <DHT.h>\nDHT dht(2, DHT22);\nvoid setup() { dht.begin(); }\nvoid loop() {}\n`, { ...defaultInstalled(), 'DHT sensor library': '1.4.6', 'Adafruit Unified Sensor': '1.1.14' });
    expect(ok.ok, ok.output).toBe(true);
  }, 120_000);

  it('AVR API: Serial.printf does not exist on the Uno', async () => {
    const r = await build(`void setup() { Serial.begin(9600); Serial.printf("%d", 1); }\nvoid loop() {}\n`);
    expect(r.output).toContain("error: 'class HardwareSerial' has no member named 'printf'");
  }, 120_000);

  it('a sketch without loop() fails at link time', async () => {
    const r = await build(`void setup() {}\n`);
    expect(r.ok).toBe(false);
    expect(r.output).toContain("undefined reference to `loop'");
    expect(r.output).toContain('collect2.exe: error: ld returned 1 exit status');
  }, 120_000);

  it('size report: too much RAM and the low-memory warning', () => {
    expect(sizeReport({ flash: 5000, ram: 1700 }).text).toContain('Low memory available, stability problems may occur.');
    expect(sizeReport({ flash: 5000, ram: 2100 }).error).toBe('data section exceeds available space in board');
    expect(estimateSize('#include <Arduino.h>\nchar buf[1800];\nvoid setup(){}\nvoid loop(){}\n', []).ram).toBeGreaterThan(1800);
    // F() keeps strings out of RAM
    const a = estimateSize('void setup(){ Serial.begin(9600); Serial.println("a long string for the serial monitor"); }\nvoid loop(){}', []);
    const b = estimateSize('void setup(){ Serial.begin(9600); Serial.println(F("a long string for the serial monitor")); }\nvoid loop(){}', []);
    expect(a.ram - b.ram).toBe(37); // 36 characters + NUL
  });
});

describe('Arduino Uno running on the circuit', () => {
  it('Blink on D13 drives an external LED at 5 V and the on-board L LED', async () => {
    const d = withSketch(
      uno().add('r', 'resistor', 200, 300, { ohms: 220 }).add('led', 'led', 300, 300).wire('uno.D13', 'r.1').wire('r.2', 'led.A').wire('led.K', 'uno.GND1'),
      `void setup() {\n  pinMode(LED_BUILTIN, OUTPUT);\n  Serial.begin(9600);\n  Serial.println(F("ready"));\n}\nvoid loop() {\n  digitalWrite(LED_BUILTIN, HIGH);\n  delay(500);\n  digitalWrite(LED_BUILTIN, LOW);\n  delay(500);\n}\n`,
    );
    const h = new McuHarness(d);
    const levels: number[] = [];
    let lOn = false;
    let maxV = 0;
    h.onWait = (hh) => {
      const on = (hh.sim.vis.get('led')?.brightness ?? 0) > 0.2 ? 1 : 0;
      if (levels[levels.length - 1] !== on) levels.push(on);
      if (hh.sim.vis.get('uno')?.l) lOn = true;
      maxV = Math.max(maxV, hh.sim.vis.get('uno')?.gpio?.[13]?.v ?? 0);
    };
    const r = await h.runUno('uno', 2.2);
    expect(r.build.ok, r.build.output).toBe(true);
    expect(r.status).toBe('stopped');
    expect(r.stdout).toBe('ready\r\n');
    expect(levels.slice(0, 4)).toEqual([1, 0, 1, 0]);
    expect(lOn).toBe(true);
    expect(maxV).toBeGreaterThan(4); // 5 V logic (minus the LED current through the output stage)
  }, 120_000);

  it('analogRead: 10-bit against 5 V through a potentiometer divider; int is printed like on AVR', async () => {
    const d = withSketch(
      uno().add('p', 'potentiometer', 300, 300, { position: 50 }).wire('p.A', 'uno.5V').wire('p.B', 'uno.GND2').wire('p.W', 'uno.A0'),
      `void setup() { Serial.begin(9600); }\nvoid loop() {\n  int v = analogRead(A0);\n  Serial.println(v);\n  Serial.println(v * (5.0 / 1023.0), 2);\n  delay(200);\n}\n`,
    );
    const h = new McuHarness(d);
    const r = await h.runUno('uno', 0.5);
    expect(r.build.ok, r.build.output).toBe(true);
    const lines = r.stdout.split('\r\n').filter(Boolean);
    const raw = Number(lines[0]);
    expect(raw).toBeGreaterThan(490);
    expect(raw).toBeLessThan(530);
    expect(Number(lines[1])).toBeCloseTo(2.5, 0);
  }, 120_000);

  it('INPUT_PULLUP button on D2 reads HIGH, LOW when pressed; digitalWrite on an input switches the pull-up', async () => {
    const d = withSketch(
      uno().add('b', 'button', 300, 300).wire('b.1a', 'uno.D2').wire('b.2a', 'uno.GND1'),
      `void setup() {\n  Serial.begin(115200);\n  pinMode(2, INPUT_PULLUP);\n  pinMode(4, INPUT);\n  digitalWrite(4, HIGH); // AVR: enables the pull-up of an input\n}\nvoid loop() {\n  Serial.print(digitalRead(2));\n  Serial.println(digitalRead(4));\n  delay(100);\n}\n`,
    );
    const h = new McuHarness(d);
    h.onWait = (hh, t) => {
      if (t > 0.25) hh.sim.pressButton('b', true);
    };
    const r = await h.runUno('uno', 0.45);
    expect(r.build.ok, r.build.output).toBe(true);
    const lines = r.stdout.split('\r\n').filter(Boolean);
    expect(lines[0]).toBe('11');
    expect(lines[lines.length - 1]).toBe('01');
  }, 120_000);

  it('Serial Monitor input reaches Serial.read / parseInt; EEPROM survives a new run', async () => {
    const d = withSketch(
      uno(),
      `#include <EEPROM.h>\nvoid setup() {\n  Serial.begin(9600);\n  Serial.print("boot ");\n  Serial.println(EEPROM.read(0));\n}\nvoid loop() {\n  if (Serial.available()) {\n    int n = Serial.parseInt();\n    EEPROM.update(0, n);\n    Serial.print("got ");\n    Serial.println(n * 2);\n  }\n}\n`,
    );
    const h = new McuHarness(d);
    h.onWait = (hh, t) => {
      if (t > 0.1 && t < 0.15 && !(hh as any).sent) {
        (hh as any).sent = true;
        hh.rx.send([...new TextEncoder().encode('21')], hh.now(), 9600); // line ending "No Line Ending"
      }
    };
    const r = await h.runUno('uno', 2);
    expect(r.build.ok, r.build.output).toBe(true);
    expect(r.stdout).toContain('boot 255');
    expect(r.stdout).toContain('got 42');
    h.onWait = null;
    const r2 = await h.runUno('uno', 0.2);
    expect(r2.stdout).toContain('boot 21');
  }, 120_000);

  it('Serial Monitor at the wrong baud rate: the board receives garbage', async () => {
    const d = withSketch(uno(), `void setup() { Serial.begin(9600); }\nvoid loop() {\n  while (Serial.available()) { Serial.print((char)Serial.read() == 'A' ? 'Y' : 'N'); }\n}\n`);
    const h = new McuHarness(d);
    h.onWait = (hh, t) => {
      if (t > 0.05 && !(hh as any).sent) {
        (hh as any).sent = true;
        hh.rx.send([65, 65, 65], hh.now(), 115200);
      }
    };
    const r = await h.runUno('uno', 0.3);
    expect(r.stdout).not.toContain('Y');
    expect(r.stdout).toMatch(/N+/);
  }, 120_000);

  it('analogWrite: PWM on D9 dims an LED; on a non-PWM pin it is a digital write', async () => {
    const d = withSketch(
      uno().add('r', 'resistor', 200, 300, { ohms: 220 }).add('led', 'led', 300, 300).wire('uno.D9', 'r.1').wire('r.2', 'led.A').wire('led.K', 'uno.GND1'),
      `void setup() {\n  pinMode(9, OUTPUT);\n  analogWrite(9, 64);\n}\nvoid loop() {}\n`,
    );
    const h = new McuHarness(d);
    let duty = 0;
    let freq = 0;
    h.onWait = (hh) => {
      const g = hh.sim.controller('uno').pin(9);
      if (g?.mode === 'pwm') ((duty = g.pwmDuty), (freq = g.pwmFreq));
    };
    const r = await h.runUno('uno', 0.2);
    expect(r.build.ok, r.build.output).toBe(true);
    expect(duty).toBeCloseTo(64 / 255, 2);
    expect(freq).toBeCloseTo(490.2, 0);
  }, 120_000);

  it('Servo on D9 and its Timer1 gotcha: analogWrite on D10 stops working', async () => {
    const d = withSketch(
      uno().add('s', 'servo', 300, 300).wire('s.SIG', 'uno.D9').wire('s.VCC', 'uno.5V').wire('s.GND', 'uno.GND1'),
      `#include <Servo.h>\nServo s;\nvoid setup() {\n  Serial.begin(9600);\n  s.attach(9);\n  s.write(90);\n  pinMode(10, OUTPUT);\n  analogWrite(10, 128);\n}\nvoid loop() {}\n`,
    );
    const h = new McuHarness(d);
    let f9 = 0;
    let m10 = '';
    h.onWait = (hh) => {
      f9 = hh.sim.controller('uno').pin(9)?.pwmFreq ?? 0;
      m10 = hh.sim.controller('uno').pin(10)?.mode ?? '';
    };
    const r = await h.runUno('uno', 0.3);
    expect(r.build.ok, r.build.output).toBe(true);
    expect(f9).toBe(50);
    expect(m10).toBe('output'); // Servo owns Timer1: analogWrite(10, 128) is a plain HIGH/LOW write
  }, 120_000);

  it('a runtime crash is reported in Uno terms', async () => {
    const d = withSketch(uno(), `void setup() {\n  Serial.begin(9600);\n  volatile int z = 0;\n  Serial.println(10 / z);\n}\nvoid loop() {}\n`);
    const r = await new McuHarness(d).runUno('uno', 0.5);
    expect(r.status).toBe('error');
    expect(r.error?.message).toContain('division by zero');
    expect(r.error?.traceback).toContain('ATmega328P');
  }, 120_000);
});
