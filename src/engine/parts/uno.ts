// Arduino Uno R3 as a part: real board geometry (pins on the 0.1" grid of the headers),
// power rails (USB 5 V through the polyfuse, 3.3 V regulator, VIN), GPIO drivers at 5 V and the
// electrical checks of the ATmega328P (40 mA absolute maximum per pin, 5.5 V on an input).
import { GND } from '../solver';
import { UNO_ANALOG, UNO_DIGITAL, UNO_POWER, UNO_R3 } from '../boards/uno';
import type { PinDef } from '../types';
import { FAULT, type PartManifest } from './base';

/** 1 unit = 0.254 mm (0.01"): the PCB is 2.7" × 2.1"; the USB-B jack overhangs 0.25" on the left */
export const UNO_BX = 20;
export const UNO_W = 290;
export const UNO_H = 210;

/** x of a header pin in 0.01" from the left board edge (the 10-pin header sits 0.04" left of its real position so every pin stays on the 0.1" grid) */
const DIG_X: Record<string, number> = { SCL: 70, SDA: 80, AREF: 90, GND3: 100, D13: 110, D12: 120, D11: 130, D10: 140, D9: 150, D8: 160, D7: 180, D6: 190, D5: 200, D4: 210, D3: 220, D2: 230, D1: 240, D0: 250 };
const PWR_X: Record<string, number> = { IOREF: 120, RESET: 130, '3V3': 140, '5V': 150, GND1: 160, GND2: 170, VIN: 180, A0: 200, A1: 210, A2: 220, A3: 230, A4: 240, A5: 250 };

export const UNO_PIN_XY: Record<string, { x: number; y: number }> = {};
for (const p of UNO_DIGITAL) UNO_PIN_XY[p.pin] = { x: UNO_BX + DIG_X[p.pin], y: 10 };
for (const p of [...UNO_POWER, ...UNO_ANALOG]) UNO_PIN_XY[p.pin] = { x: UNO_BX + PWR_X[p.pin], y: 200 };

function kindOf(k: string): PinDef['kind'] {
  return k === 'gpio' ? 'gpio' : k === 'ground' ? 'ground' : k === 'power' ? 'power' : 'digital';
}

function descOf(p: (typeof UNO_DIGITAL)[number]): string {
  const parts: string[] = [p.label];
  if (p.caps.pwm) parts.push('PWM (~)');
  if (p.caps.adc) parts.push(`ADC${p.caps.adc.ch} (10-bit)`);
  if (p.caps.defaultFn) parts.push(p.caps.defaultFn);
  if (p.pin === '5V') parts.push('5 V from USB (polyfuse 500 mA) or the on-board regulator');
  if (p.pin === '3V3') parts.push('3.3 V regulator, 150 mA max');
  if (p.pin === 'VIN') parts.push('input 7–12 V (barrel jack voltage when powered from the jack)');
  if (p.pin === 'IOREF') parts.push('I/O reference voltage (5 V)');
  if (p.pin === 'RESET') parts.push('LOW resets the ATmega328P (10 kΩ pull-up)');
  if (p.pin === 'AREF') parts.push('external ADC reference (analogReference(EXTERNAL))');
  if (p.pin === 'SDA' || p.pin === 'SCL') parts.push(`same signal as ${p.pin === 'SDA' ? 'A4' : 'A5'}`);
  return parts.join(' · ');
}

const pins: PinDef[] = [...UNO_DIGITAL, ...UNO_POWER, ...UNO_ANALOG].map((p) => ({ id: p.pin, label: p.label, ...UNO_PIN_XY[p.pin], kind: kindOf(p.kind), desc: descOf(p) }));

/** ATmega328P output stage: ≈0.5 V drop at 20 mA → ≈25 Ω */
const RINT = 25;
/** internal pull-up 20–50 kΩ */
const RPULL = 35000;

export const arduinoUno: PartManifest = {
  type: 'arduino_uno',
  name: 'Arduino Uno R3',
  short: 'UNO R3',
  category: 'board',
  manufacturer: 'Arduino',
  model: 'UNO R3 (A000066)',
  description:
    'Arduino Uno Rev3: ATmega328P at 16 MHz (32 KB flash, 2 KB SRAM, 1 KB EEPROM), ATmega16U2 USB-serial, 14 digital I/O (6 PWM), 6 analog inputs, 5 V logic. Programmed in Arduino C++ from the Arduino IDE tab.',
  w: UNO_W,
  h: UNO_H,
  pins,
  internal: () => [
    ['GND1', 'GND2', 'GND3'],
    ['A4', 'SDA'],
    ['A5', 'SCL'],
    ['5V', 'IOREF'],
  ],
  props: [
    {
      key: 'power',
      label: 'Power source',
      type: 'select',
      default: 'usb',
      options: [
        { value: 'usb', label: 'USB cable from the PC (5 V)' },
        { value: 'pins', label: 'External supply on VIN (7–12 V) or the 5V pin' },
      ],
      group: 'config',
      help: 'With USB the board is powered and connected to the IDE (port COM3). On VIN give 7–12 V; on the 5V pin a regulated 5 V (it bypasses the regulator).',
    },
  ],
  faults: [FAULT.none, FAULT.powerFail],
  support: 'full',
  fidelity: 'functional',
  limits: UNO_R3.limits,
  voltage: 'USB 5 V or 7–12 V on the barrel jack/VIN; I/O 5 V (40 mA absolute max per pin, 200 mA for the whole chip)',
  interfaces: ['GPIO (5 V)', 'PWM ~ on D3, D5, D6, D9, D10, D11', 'ADC 10-bit on A0–A5', 'USART on D0/D1 (Serial)', 'I2C on A4/A5', 'SPI on D10–D13', 'INT0/INT1 on D2/D3'],
  python: 'Arduino C++: pinMode, digitalWrite/Read, analogRead/Write, tone, pulseIn, attachInterrupt, Serial, Wire, SPI, EEPROM, SoftwareSerial, Servo, Stepper + Library Manager (LiquidCrystal I2C, DHT, OneWire, DallasTemperature, NeoPixel, BH1750)',
  commonErrors: [
    'Forgetting pinMode(pin, OUTPUT): digitalWrite() then only switches the internal pull-up and an LED glows very dimly.',
    'Using D0/D1 for a module while Serial is used: upload fails and the Serial Monitor shows the module traffic.',
    'An LED without a series resistor: far more than the 20 mA recommended (40 mA absolute maximum).',
    'Floating input (button without pull-down/pull-up): digitalRead() returns random values — use INPUT_PULLUP.',
    'Driving a motor or relay coil directly from a pin instead of through a transistor/driver.',
  ],
  stamp(ctx) {
    const id = ctx.comp.id;
    const usb = ctx.props.power !== 'pins';
    if (ctx.fault === 'power_fail') return;
    if (usb) {
      if (ctx.connected('5V')) ctx.V('5v', ctx.node('5V'), GND, 5.0, 0.3);
      if (ctx.connected('3V3')) ctx.V('3v3', ctx.node('3V3'), GND, 3.3, 0.5);
    } else if (ctx.rt.extPowered) {
      if (ctx.rt.viaVin && ctx.connected('5V')) ctx.V('5v', ctx.node('5V'), GND, 5.0, 0.3);
      if (ctx.connected('3V3')) ctx.V('3v3', ctx.node('3V3'), GND, 3.3, 0.5);
    }
    if (ctx.connected('RESET')) ctx.V('rst', ctx.node('RESET'), GND, 5.0, 10000);
    if (!usb && !ctx.rt.extPowered) return;
    for (const p of UNO_R3.pins) {
      if (p.num === undefined || p.kind !== 'gpio' || !ctx.connected(p.pin)) continue;
      const g = ctx.sim.pin(id, p.num);
      if (!g) continue;
      const n = ctx.node(p.pin);
      if (g.mode === 'output' || g.mode === 'pwm') ctx.V(`g${p.num}`, n, GND, ctx.sim.pinPhase(id, p.num) ? 5.0 : 0, RINT);
      else if (g.mode === 'alt' && g.alt?.endsWith(' TX')) ctx.V(`tx${p.num}`, n, GND, 5.0, RINT); // USART TX idles HIGH
      else if (g.mode === 'alt' && g.alt?.endsWith(' RX')) ctx.V(`rx${p.num}`, n, GND, 5.0, 1000); // 16U2 TX → D0 through 1 kΩ
      else if (g.pull === 'up') ctx.V(`pu${p.num}`, n, GND, 5.0, RPULL);
    }
  },
  post(ctx) {
    const id = ctx.comp.id;
    const out: Record<string, any> = { gpio: {} as Record<number, { v: number; ma: number }> };
    const usb = ctx.props.power !== 'pins';
    if (!usb) {
      const vin = ctx.connected('VIN') ? ctx.volt('VIN') : 0;
      const v5 = ctx.connected('5V') ? ctx.volt('5V') : 0;
      const viaVin = vin >= 6.5;
      const ext = viaVin || v5 >= 4.5;
      if (ext !== !!ctx.rt.extPowered || viaVin !== !!ctx.rt.viaVin) ctx.rt.dirty = true;
      ctx.rt.extPowered = ext;
      ctx.rt.viaVin = viaVin;
      if (vin > 20) ctx.issue('E_MCU_OVERVOLTAGE', 'error', { board: ctx.comp.label || id, pin: 'VIN', v: vin.toFixed(1) }, ['VIN']);
      if (v5 > 5.5) ctx.issue('E_MCU_OVERVOLTAGE', 'error', { board: ctx.comp.label || id, pin: '5V', v: v5.toFixed(1) }, ['5V']);
    }
    const powered = ctx.fault !== 'power_fail' && (usb || !!ctx.rt.extPowered);
    out.powered = powered;
    out.on = powered;
    out.running = ctx.sim.boardRunning(id);
    out.usb = usb;
    if (!powered) return out;
    out.i5v = usb && ctx.connected('5V') ? Math.max(0, ctx.cur('5v')) : 0;
    out.i3v3 = ctx.connected('3V3') ? Math.max(0, ctx.cur('3v3')) : 0;
    if (out.i5v > 0.45) ctx.issue('W_RAIL_BUDGET', 'warning', { rail: 'Uno 5V (USB polyfuse)', ma: Math.round(out.i5v * 1000), limit: 500 }, ['5V']);
    if (out.i3v3 > 0.15) ctx.issue('W_RAIL_BUDGET', 'warning', { rail: 'Uno 3.3V', ma: Math.round(out.i3v3 * 1000), limit: 150 }, ['3V3']);
    let total = 0;
    for (const p of UNO_R3.pins) {
      if (p.num === undefined || p.kind !== 'gpio' || !ctx.connected(p.pin)) continue;
      const v = ctx.volt(p.pin);
      const g = ctx.sim.pin(id, p.num);
      const driven = g?.mode === 'output' || g?.mode === 'pwm';
      const ma = driven ? Math.abs(ctx.cur(`g${p.num}`)) * 1000 : 0;
      total += ma;
      out.gpio[p.num] = { v, ma };
      const where = { board: ctx.comp.label || id, pin: p.label, label: p.label };
      if (v > UNO_R3.absMaxV || v < -0.5) ctx.issue('E_UNO_OVERVOLTAGE', 'error', { ...where, v: v.toFixed(1) }, [p.pin]);
      if (ma > UNO_R3.pinMa.max) ctx.issue('E_UNO_SHORT', 'error', { ...where, ma: Math.round(ma) }, [p.pin]);
      else if (ma > UNO_R3.pinMa.recommended) ctx.issue('W_UNO_OVERCURRENT', 'warning', { ...where, ma: Math.round(ma), limit: UNO_R3.pinMa.recommended }, [p.pin]);
    }
    if (total > 200) ctx.issue('W_RAIL_BUDGET', 'warning', { rail: 'ATmega328P VCC/GND pins', ma: Math.round(total), limit: 200 }, []);
    // on-board LEDs: L follows D13 through the LMV358 buffer, TX/RX blink on USB serial traffic
    const g13 = ctx.sim.pin(id, 13);
    const now = ctx.sim.now;
    out.l = !g13 ? 0 : g13.mode === 'pwm' ? g13.pwmDuty : g13.mode === 'output' ? g13.value : g13.mode === 'alt' ? 0.3 : g13.pull === 'up' ? 0.25 : 0;
    out.tx = (ctx.rt.txAt ?? -1) > now - 0.06;
    out.rx = (ctx.rt.rxAt ?? -1) > now - 0.06;
    return out;
  },
};
