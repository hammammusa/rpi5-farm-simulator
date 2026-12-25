// Arduino Uno R3 (ATmega328P-PU, ATmega16U2 USB interface).
// Pin-out from the Arduino Uno Rev3 schematic and datasheet (A000066) and the ATmega328P
// datasheet: 14 digital I/O (6 PWM: D3, D5, D6, D9, D10, D11), 6 analog inputs (10-bit ADC),
// USART on D0/D1, INT0/INT1 on D2/D3, SPI on D10–D13, TWI on A4/A5 (also on the SDA/SCL pins
// next to AREF). I/O at 5 V; 20 mA recommended, 40 mA absolute maximum per pin.
import type { BoardDefinition, BoardPin, PinCaps } from './types';

const IO: PinCaps = { input: true, output: true, pullUp: true };
const PWM: PinCaps = { ...IO, pwm: true };

const d = (n: number, caps: PinCaps, fn?: string): BoardPin => ({ pin: `D${n}`, label: `D${n}`, num: n, kind: 'gpio', caps: fn ? { ...caps, defaultFn: fn } : caps });
const a = (n: number, fn?: string): BoardPin => ({ pin: `A${n}`, label: `A${n}`, num: 14 + n, kind: 'gpio', caps: { ...IO, adc: { unit: 1, ch: n }, ...(fn ? { defaultFn: fn } : {}) } });
const pw = (pin: string, label: string, kind: BoardPin['kind'] = 'power', num?: number): BoardPin => ({ pin, label, kind, caps: {}, ...(num !== undefined ? { num } : {}) });

/** number the simulator uses for the AREF pin (not an Arduino pin number) */
export const UNO_AREF = 30;

/** top edge: digital header (10-pin + 8-pin) */
export const UNO_DIGITAL: BoardPin[] = [
  pw('SCL', 'SCL'),
  pw('SDA', 'SDA'),
  pw('AREF', 'AREF', 'control', UNO_AREF),
  pw('GND3', 'GND', 'ground'),
  d(13, IO, 'SCK · LED L'),
  d(12, IO, 'MISO'),
  d(11, PWM, 'MOSI'),
  d(10, PWM, 'SS'),
  d(9, PWM),
  d(8, IO),
  d(7, IO),
  d(6, PWM),
  d(5, PWM),
  d(4, IO),
  d(3, PWM, 'INT1'),
  d(2, IO, 'INT0'),
  d(1, IO, 'TX → (Serial)'),
  d(0, IO, 'RX ← (Serial)'),
];

/** bottom edge: power header (8-pin, first pin not connected) and analog header */
export const UNO_POWER: BoardPin[] = [pw('IOREF', 'IOREF'), pw('RESET', 'RESET', 'control'), pw('3V3', '3.3V'), pw('5V', '5V'), pw('GND1', 'GND', 'ground'), pw('GND2', 'GND', 'ground'), pw('VIN', 'Vin')];
export const UNO_ANALOG: BoardPin[] = [a(0), a(1), a(2), a(3), a(4, 'SDA'), a(5, 'SCL')];

export const UNO_R3: BoardDefinition = {
  type: 'arduino_uno',
  family: 'mcu',
  vendor: 'Arduino',
  model: 'Arduino Uno R3 (ATmega328P)',
  languages: ['arduino'],
  defaultLanguage: 'arduino',
  logicV: 5,
  absMaxV: 5.5,
  pinMa: { recommended: 20, max: 40 },
  pins: [...UNO_DIGITAL, ...UNO_POWER, ...UNO_ANALOG],
  pinNames: 'label',
  sources: [
    'Arduino, UNO R3 product reference manual (A000066) and Rev3 schematic',
    'Microchip, ATmega328P datasheet — I/O ports, USART0, TWI, SPI, 10-bit ADC, electrical characteristics',
  ],
  limits:
    'The sketch runs the Arduino AVR core API (pinMode … Serial, Wire, SPI, EEPROM, Servo …) compiled by Clang to WebAssembly, not AVR machine code: there is no cycle-accurate ATmega328P, no register access (PORTB, TCCR1A …), int is 32-bit instead of 16-bit and double is 64-bit. Pin levels, PWM, ADC, timing, serial, I2C, SPI and 1-Wire act on the simulated circuit.',
};

export const UNO_BY_NUM = new Map(UNO_R3.pins.filter((p) => p.num !== undefined).map((p) => [p.num!, p]));
