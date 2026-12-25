// Libraries of the simulated Arduino IDE for the Uno: the AVR platform's own libraries, the
// ones the IDE installs by default, and the Library Manager index. Every library listed here is
// implemented by the simulator (sources in ./libraries) — the index holds nothing that would
// install but not work.

export type LibraryKind = 'platform' | 'bundled' | 'manager';

export interface UnoLibrary {
  /** library name as in library.properties (and in the Library Manager) */
  name: string;
  /** folder under ./libraries */
  folder: string;
  kind: LibraryKind;
  author: string;
  maintainer: string;
  sentence: string;
  paragraph: string;
  category: string;
  url: string;
  /** newest first; the first is installed by default */
  versions: string[];
  /** headers the IDE's "Include Library" inserts */
  includes: string[];
  /** every header of the library (used for library discovery) */
  headers: string[];
  /** library names this one depends on (Library Manager asks to install them too) */
  depends?: string[];
  /** licence of the original library (the simulator ships its own implementation of the API) */
  license: string;
  /** what of the library the simulator implements */
  scope: string;
}

export const UNO_LIBRARIES: UnoLibrary[] = [
  {
    name: 'EEPROM',
    folder: 'EEPROM',
    kind: 'platform',
    author: 'Arduino, Christopher Andrews',
    maintainer: 'Arduino <info@arduino.cc>',
    sentence: 'Enables reading and writing to the permanent board storage.',
    paragraph: 'This library allows to read and write data in a memory type, the EEPROM, that keeps its content also when the board is powered off. The amount of EEPROM available depends on the microcontroller in use.',
    category: 'Data Storage',
    url: 'http://www.arduino.cc/en/Reference/EEPROM',
    versions: ['2.0'],
    includes: ['EEPROM.h'],
    headers: ['EEPROM.h'],
    license: 'LGPL-2.1',
    scope: 'Full API (read, write, update, get, put, EEPROM[]), 1024 bytes kept across reset and upload.',
  },
  {
    name: 'SoftwareSerial',
    folder: 'SoftwareSerial',
    kind: 'platform',
    author: 'Arduino',
    maintainer: 'Arduino <info@arduino.cc>',
    sentence: 'Enables serial communication on any digital pin.',
    paragraph: 'The SoftwareSerial library has been developed to allow serial communication on any digital pin of the board, using software to replicate the functionality of the hardware UART. It is possible to have multiple software serial ports with speeds up to 115200 bps.',
    category: 'Communication',
    url: 'http://www.arduino.cc/en/Reference/SoftwareSerial',
    versions: ['1.0'],
    includes: ['SoftwareSerial.h'],
    headers: ['SoftwareSerial.h'],
    license: 'LGPL-2.1',
    scope: 'begin, listen (one port receives at a time), read/available/peek, write (blocks for the frame time).',
  },
  {
    name: 'SPI',
    folder: 'SPI',
    kind: 'platform',
    author: 'Arduino',
    maintainer: 'Arduino <info@arduino.cc>',
    sentence: 'Enables the communication with devices that use the Serial Peripheral Interface (SPI) Bus.',
    paragraph: 'SPI is a synchronous serial data protocol used by microcontrollers for communicating with one or more peripheral devices quickly over short distances. It uses three lines common to all devices (MISO, MOSI, SCK) and one specific for each device (SS).',
    category: 'Communication',
    url: 'http://www.arduino.cc/en/Reference/SPI',
    versions: ['1.0'],
    includes: ['SPI.h'],
    headers: ['SPI.h'],
    license: 'LGPL-2.1',
    scope: 'Master mode on D13/D11/D12; the device whose CS the sketch holds LOW answers (e.g. MCP3008).',
  },
  {
    name: 'Wire',
    folder: 'Wire',
    kind: 'platform',
    author: 'Arduino',
    maintainer: 'Arduino <info@arduino.cc>',
    sentence: 'This library allows you to communicate with I2C and Two Wire Interface devices.',
    paragraph: 'It allows the communication with I2C devices like temperature sensors, realtime clocks and many others using SDA (Data Line) and SCL (Clock Line).',
    category: 'Communication',
    url: 'http://www.arduino.cc/en/Reference/Wire',
    versions: ['1.0'],
    includes: ['Wire.h'],
    headers: ['Wire.h'],
    license: 'LGPL-2.1',
    scope: 'I2C master on A4/A5 (SDA/SCL), 32-byte buffers, endTransmission() error codes 0/2/4.',
  },
  {
    name: 'Servo',
    folder: 'Servo',
    kind: 'bundled',
    author: 'Michael Margolis, Arduino',
    maintainer: 'Arduino <info@arduino.cc>',
    sentence: 'Allows Arduino boards to control a variety of servo motors.',
    paragraph: 'This library can control a great number of servos.<br />It makes careful use of timers: the library can control 12 servos using only 1 timer.<br />On the Arduino Due you can control up to 60 servos.',
    category: 'Device Control',
    url: 'https://www.arduino.cc/reference/en/libraries/servo/',
    versions: ['1.2.2', '1.2.1', '1.1.8'],
    includes: ['Servo.h'],
    headers: ['Servo.h'],
    license: 'LGPL-2.1',
    scope: 'attach/detach, write (angle or µs), writeMicroseconds, read, attached; takes Timer1 (no PWM on D9/D10).',
  },
  {
    name: 'Stepper',
    folder: 'Stepper',
    kind: 'bundled',
    author: 'Arduino',
    maintainer: 'Arduino <info@arduino.cc>',
    sentence: 'Allows Arduino boards to control a variety of stepper motors.',
    paragraph: 'This library allows you to control unipolar or bipolar stepper motors. To use it you will need a stepper motor, and the appropriate hardware to control it.',
    category: 'Device Control',
    url: 'https://www.arduino.cc/reference/en/libraries/stepper/',
    versions: ['1.1.3', '1.1.2'],
    includes: ['Stepper.h'],
    headers: ['Stepper.h'],
    license: 'LGPL-2.1',
    scope: '2- and 4-wire full-step sequences, setSpeed, blocking step().',
  },
  {
    name: 'LiquidCrystal I2C',
    folder: 'LiquidCrystal_I2C',
    kind: 'manager',
    author: 'Frank de Brabander',
    maintainer: 'Marco Schwartz <marcolivier.schwartz@gmail.com>',
    sentence: 'A library for I2C LCD displays.',
    paragraph: 'The library allows to control I2C displays with functions extremely similar to LiquidCrystal library. THIS LIBRARY MIGHT NOT BE COMPATIBLE WITH EXISTING SKETCHES.',
    category: 'Display',
    url: 'https://github.com/johnrickman/LiquidCrystal_I2C',
    versions: ['1.1.2', '1.1.1'],
    includes: ['LiquidCrystal_I2C.h'],
    headers: ['LiquidCrystal_I2C.h'],
    license: 'Unknown (original library has no licence file)',
    scope: 'Complete API; sends the real PCF8574/HD44780 4-bit byte sequence over Wire.',
  },
  {
    name: 'DHT sensor library',
    folder: 'DHT_sensor_library',
    kind: 'manager',
    author: 'Adafruit',
    maintainer: 'Adafruit <info@adafruit.com>',
    sentence: 'Arduino library for DHT11, DHT22, etc Temp & Humidity Sensors',
    paragraph: 'Arduino library for DHT11, DHT22, etc Temp & Humidity Sensors',
    category: 'Sensors',
    url: 'https://github.com/adafruit/DHT-sensor-library',
    versions: ['1.4.6', '1.4.4', '1.4.3'],
    includes: ['DHT.h', 'DHT_U.h'],
    headers: ['DHT.h', 'DHT_U.h'],
    depends: ['Adafruit Unified Sensor'],
    license: 'MIT',
    scope: 'DHT class (begin, read, readTemperature, readHumidity, computeHeatIndex) and DHT_Unified; 2 s minimum interval.',
  },
  {
    name: 'Adafruit Unified Sensor',
    folder: 'Adafruit_Unified_Sensor',
    kind: 'manager',
    author: 'Adafruit',
    maintainer: 'Adafruit <info@adafruit.com>',
    sentence: 'Required for all Adafruit Unified Sensor based libraries.',
    paragraph: 'A unified sensor abstraction layer used by many Adafruit sensor libraries.',
    category: 'Sensors',
    url: 'https://github.com/adafruit/Adafruit_Sensor',
    versions: ['1.1.14', '1.1.13'],
    includes: ['Adafruit_Sensor.h'],
    headers: ['Adafruit_Sensor.h'],
    license: 'Apache-2.0',
    scope: 'sensors_event_t, sensor_t and the Adafruit_Sensor base class.',
  },
  {
    name: 'OneWire',
    folder: 'OneWire',
    kind: 'manager',
    author: 'Jim Studt, Tom Pollard, Robin James, Glenn Trewitt, Jason Dangel, Guillermo Lovato, Paul Stoffregen, Scott Roberts, Bertrik Sikken, Mark Tillotson, Ken Butcher, Roger Clark, Love Nystrom',
    maintainer: 'Paul Stoffregen',
    sentence: 'Access 1-wire temperature sensors, memory and other chips.',
    paragraph: '',
    category: 'Communication',
    url: 'http://www.pjrc.com/teensy/td_libs_OneWire.html',
    versions: ['2.3.8', '2.3.7'],
    includes: ['OneWire.h'],
    headers: ['OneWire.h'],
    license: 'MIT-style (OneWire licence)',
    scope: 'reset, search, select, skip, write/read of the DS18B20 commands (0x44, 0xBE), crc8/crc16.',
  },
  {
    name: 'DallasTemperature',
    folder: 'DallasTemperature',
    kind: 'manager',
    author: 'Miles Burton <miles@mnetcs.com>, Tim Newsome <nuisance@casualhacker.net>, Guil Barros <gfbarros@bappos.com>, Rob Tillaart <rob.tillaart@gmail.com>',
    maintainer: 'Miles Burton <miles@mnetcs.com>',
    sentence: 'Arduino Library for Dallas Temperature ICs',
    paragraph: 'Supports DS18B20, DS18S20, DS1822, DS1820',
    category: 'Sensors',
    url: 'https://github.com/milesburton/Arduino-Temperature-Control-Library',
    versions: ['3.9.0', '3.8.0'],
    includes: ['DallasTemperature.h'],
    headers: ['DallasTemperature.h'],
    depends: ['OneWire'],
    license: 'LGPL-2.1',
    scope: 'begin, getDeviceCount, getAddress, requestTemperatures (750 ms at 12 bit), getTempC/F(ByIndex), resolution.',
  },
  {
    name: 'Adafruit NeoPixel',
    folder: 'Adafruit_NeoPixel',
    kind: 'manager',
    author: 'Adafruit',
    maintainer: 'Adafruit <info@adafruit.com>',
    sentence: 'Arduino library for controlling single-wire-based LED pixels and strip.',
    paragraph: 'Arduino library for controlling single-wire-based LED pixels and strip such as the Adafruit 60 LED/meter Digital LED strip, the Adafruit FLORA RGB Smart Pixel, the Adafruit Breadboard-friendly RGB Smart Pixel, the Adafruit NeoPixel Stick, and the Adafruit NeoPixel Shield.',
    category: 'Display',
    url: 'https://github.com/adafruit/Adafruit_NeoPixel',
    versions: ['1.12.3', '1.12.2', '1.11.0'],
    includes: ['Adafruit_NeoPixel.h'],
    headers: ['Adafruit_NeoPixel.h'],
    license: 'LGPL-3.0',
    scope: 'begin, show, setPixelColor, fill, clear, setBrightness, Color, ColorHSV, gamma32, rainbow.',
  },
  {
    name: 'BH1750',
    folder: 'BH1750',
    kind: 'manager',
    author: 'Christopher Laws',
    maintainer: 'Christopher Laws',
    sentence: 'Digital light sensor breakout boards containing the BH1750FVI IC',
    paragraph: 'Pretty simple and robust BH1750 library',
    category: 'Sensors',
    url: 'https://github.com/claws/BH1750',
    versions: ['1.3.0', '1.2.0'],
    includes: ['BH1750.h'],
    headers: ['BH1750.h'],
    license: 'MIT',
    scope: 'begin (all modes), configure, setMTreg, measurementReady, readLightLevel.',
  },
];

export const LIBRARY_BY_NAME = new Map(UNO_LIBRARIES.map((l) => [l.name, l]));
const BY_HEADER = new Map<string, UnoLibrary>();
for (const l of UNO_LIBRARIES) for (const h of l.headers) BY_HEADER.set(h, l);

export function libraryForHeader(header: string): UnoLibrary | undefined {
  return BY_HEADER.get(header);
}

/** name → installed version: what a fresh Arduino IDE 2 install has (platform + bundled libraries) */
export function defaultInstalled(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const l of UNO_LIBRARIES) if (l.kind !== 'manager') out[l.name] = l.versions[0];
  return out;
}
