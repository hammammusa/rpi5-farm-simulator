// Implementation of the simulator's Arduino AVR core (Arduino Uno R3, ATmega328P). Follows the
// behaviour of ArduinoCore-avr 1.8.6: pin modes and the PORT bit (digitalWrite on an input
// switches the pull-up), analogWrite on non-PWM pins, the 10-bit ADC and its references,
// INT0/INT1 external interrupts, avr-libc random(), USART0 timing and the 64-byte RX buffer.
// Compiled with the sketch by Clang (wasm32); the hardware is the simulator (HAL in hal.h).
#include "Arduino.h"

#define EXPORT(name) __attribute__((export_name(#name)))

#undef abs
#undef min
#undef max
#undef round
#include "libc.inc"

// ------------------------------------------------------------------ ctype / stdlib extras
extern "C" {
int isdigit(int c) { return c >= '0' && c <= '9'; }
int isupper(int c) { return c >= 'A' && c <= 'Z'; }
int islower(int c) { return c >= 'a' && c <= 'z'; }
int isalpha(int c) { return isupper(c) || islower(c); }
int isalnum(int c) { return isalpha(c) || isdigit(c); }
int isspace(int c) { return c == ' ' || (c >= '\t' && c <= '\r'); }
int isxdigit(int c) { return isdigit(c) || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F'); }
int isprint(int c) { return c >= 0x20 && c < 0x7f; }
int ispunct(int c) { return isprint(c) && !isalnum(c) && c != ' '; }
int toupper(int c) { return islower(c) ? c - 32 : c; }
int tolower(int c) { return isupper(c) ? c + 32 : c; }
char *ultoa(unsigned long v, char *buf, int base) { return utoaBase(v, buf, base); }
}

// ------------------------------------------------------------------ interrupts (SREG I-bit)
namespace {
volatile bool sreg_i = true;
voidFuncPtr intFunc[2] = {nullptr, nullptr};
}  // namespace
extern "C" void sei(void) { sreg_i = true; }
extern "C" void cli(void) { sreg_i = false; }

// ------------------------------------------------------------------ pins
namespace {
const uint8_t NPINS = 20;
uint8_t ddr[NPINS];       // 1 = output
uint8_t port[NPINS];      // PORT bit: output level, or pull-up on an input
bool pwmOn[NPINS];        // timer compare output connected
bool halOut[NPINS];       // what the simulator currently has: output (true) or input
bool halKnown[NPINS];
uint8_t aref = DEFAULT;
bool timer1Servo = false;  // Servo library owns Timer1: no PWM on D9/D10
int8_t tonePin = -1;       // tone() owns Timer2: no PWM on D3/D11
double toneEnd = -1;

bool serialOwns(uint8_t pin);
void serviceTimers();

void applyPin(uint8_t pin) {
  // the simulator gets the combined DDR/PORT state of the pin
  int code = ddr[pin] ? (port[pin] ? 3 : 1) : (port[pin] ? 2 : 0);
  if (ddr[pin] && halKnown[pin] && halOut[pin]) {
    hal_digital_write(pin, port[pin]);
    return;
  }
  hal_pin_mode(pin, code);
  halKnown[pin] = true;
  halOut[pin] = ddr[pin];
}

void turnOffPWM(uint8_t pin) {
  if (!pwmOn[pin]) return;
  pwmOn[pin] = false;
  hal_pwm_stop(pin);
  halKnown[pin] = false;
}

bool timerFree(uint8_t pin) {
  if (timer1Servo && (pin == 9 || pin == 10)) return false;
  if (tonePin >= 0 && (pin == 3 || pin == 11)) return false;
  return true;
}
}  // namespace

void pinMode(uint8_t pin, uint8_t mode) {
  if (pin >= NPINS) return;  // not a pin of the Uno: the AVR core does nothing
  if (mode == INPUT) ddr[pin] = 0, port[pin] = 0;
  else if (mode == INPUT_PULLUP) ddr[pin] = 0, port[pin] = 1;
  else ddr[pin] = 1;
  if (serialOwns(pin)) return;  // the USART drives D0/D1 while Serial is active
  turnOffPWM(pin);
  applyPin(pin);
}

void digitalWrite(uint8_t pin, uint8_t val) {
  if (pin >= NPINS) return;
  port[pin] = val ? 1 : 0;
  if (serialOwns(pin)) return;
  turnOffPWM(pin);
  applyPin(pin);
}

int digitalRead(uint8_t pin) {
  if (pin >= NPINS) return LOW;
  turnOffPWM(pin);
  if (!halKnown[pin] && !serialOwns(pin)) applyPin(pin);
  return hal_digital_read(pin) ? HIGH : LOW;
}

void analogReference(uint8_t mode) { aref = mode; }

namespace {
uint32_t adcNoise = 0x9E3779B9u;
int lsbJitter() {
  adcNoise ^= adcNoise << 13;
  adcNoise ^= adcNoise >> 17;
  adcNoise ^= adcNoise << 5;
  uint32_t r = adcNoise % 8;
  return r == 0 ? -1 : r == 1 ? 1 : 0;
}
int floatingDrift = 400;
}  // namespace

int analogRead(uint8_t pin) {
  if (pin >= 14) pin -= 14;  // allow for channel or pin numbers
  if (pin > 8) return 0;
  serviceTimers();
  double ref = aref == INTERNAL ? 1.1 : 5.0;
  if (aref == EXTERNAL) {
    int a = hal_aref_uv();
    if (a < 0) ref = 0;  // AREF left open: the ADC reference floats
    else ref = a / 1e6;
  }
  double v;
  if (pin == 8) v = 0.314;  // internal temperature sensor: ≈314 mV at 25 °C
  else if (pin >= 6) v = -1;                    // ADC6/ADC7 are not bonded out on the DIP-28 package
  else {
    int uv = hal_analog_uv(14 + pin);
    v = uv < 0 ? -1 : uv / 1e6;
  }
  if (v < 0 || ref <= 0) {
    // floating input or reference: the sample-and-hold capacitor wanders
    floatingDrift += (int)(adcNoise % 61) - 30;
    lsbJitter();
    if (floatingDrift < 150) floatingDrift = 150;
    if (floatingDrift > 700) floatingDrift = 700;
    return floatingDrift;
  }
  long raw = (long)(v * 1024.0 / ref);
  if (raw > 0 && raw < 1023) raw += lsbJitter();
  if (raw < 0) raw = 0;
  if (raw > 1023) raw = 1023;
  return (int)raw;
}

void analogWrite(uint8_t pin, int val) {
  // wiring_analog.c: the pin is made an output first; 0 and 255 are plain digital levels
  pinMode(pin, OUTPUT);
  if (pin >= NPINS) return;
  if (val <= 0) return digitalWrite(pin, LOW);
  if (val >= 255) return digitalWrite(pin, HIGH);
  if (digitalPinHasPWM(pin) && timerFree(pin) && !serialOwns(pin)) {
    // Timer0 (D5, D6): 976.5625 Hz fast PWM; Timer1/Timer2 (D9, D10, D3, D11): 490.196 Hz
    double freq = (pin == 5 || pin == 6) ? 976.5625 : 490.196;
    pwmOn[pin] = true;
    halKnown[pin] = false;
    hal_pwm_set(pin, freq, val / 255.0);
  } else {
    digitalWrite(pin, val < 128 ? LOW : HIGH);
  }
}

// ------------------------------------------------------------------ time
unsigned long millis(void) {
  serviceTimers();
  return (unsigned long)(uint64_t)hal_millis();
}
unsigned long micros(void) {
  // Timer0 prescaler 64 at 16 MHz: micros() advances in steps of 4 µs
  uint64_t us = (uint64_t)hal_micros();
  return (unsigned long)(us & ~(uint64_t)3);
}
void delay(unsigned long ms) {
  double end = hal_millis() + (double)ms;
  for (;;) {
    serviceTimers();
    double now = hal_millis();
    if (now >= end) break;
    double step = end - now;
    if (toneEnd >= 0 && toneEnd < end) step = toneEnd - now > 0 ? toneEnd - now : 0;
    hal_delay_ms(step);
    if (step == 0) break;
  }
  serviceTimers();
}
void delayMicroseconds(unsigned int us) { hal_delay_ms((uint16_t)us / 1000.0); }
void yield(void) { serviceTimers(); }

// ------------------------------------------------------------------ advanced I/O
unsigned long pulseIn(uint8_t pin, uint8_t state, unsigned long timeout) {
  if (pin >= NPINS) return 0;
  return (unsigned long)hal_pulse_in(pin, state ? 1 : 0, (double)timeout);
}
unsigned long pulseInLong(uint8_t pin, uint8_t state, unsigned long timeout) { return pulseIn(pin, state, timeout); }

void shiftOut(uint8_t dataPin, uint8_t clockPin, uint8_t bitOrder, uint8_t val) {
  for (uint8_t i = 0; i < 8; i++) {
    if (bitOrder == LSBFIRST) digitalWrite(dataPin, !!(val & (1 << i)));
    else digitalWrite(dataPin, !!(val & (1 << (7 - i))));
    digitalWrite(clockPin, HIGH);
    digitalWrite(clockPin, LOW);
  }
}
uint8_t shiftIn(uint8_t dataPin, uint8_t clockPin, uint8_t bitOrder) {
  uint8_t value = 0;
  for (uint8_t i = 0; i < 8; ++i) {
    digitalWrite(clockPin, HIGH);
    if (bitOrder == LSBFIRST) value |= digitalRead(dataPin) << i;
    else value |= digitalRead(dataPin) << (7 - i);
    digitalWrite(clockPin, LOW);
  }
  return value;
}

void tone(uint8_t pin, unsigned int frequency, unsigned long duration) {
  if (pin >= NPINS) return;
  if (tonePin >= 0 && tonePin != (int8_t)pin) return;  // Timer2 plays one tone at a time
  if (frequency < 31) frequency = 31;
  pinMode(pin, OUTPUT);
  tonePin = (int8_t)pin;
  pwmOn[pin] = true;
  halKnown[pin] = false;
  hal_pwm_set(pin, (double)frequency, 0.5);
  toneEnd = duration ? hal_millis() + (double)duration : -1;
}
void noTone(uint8_t pin) {
  if (tonePin < 0 || tonePin != (int8_t)pin) return;
  tonePin = -1;
  toneEnd = -1;
  turnOffPWM(pin);
  digitalWrite(pin, LOW);
}

namespace {
void serviceTimers() {
  if (toneEnd >= 0 && tonePin >= 0 && hal_millis() >= toneEnd) {
    uint8_t p = (uint8_t)tonePin;
    toneEnd = -1;
    noTone(p);
  }
}
}  // namespace

void attachInterrupt(uint8_t interruptNum, void (*userFunc)(void), int mode) {
  if (interruptNum > 1) return;  // the ATmega328P has INT0 (D2) and INT1 (D3) only
  intFunc[interruptNum] = userFunc;
  int m = mode == RISING ? 1 : mode == FALLING ? 2 : mode == CHANGE ? 3 : 4;  // LOW → level
  hal_attach_interrupt(interruptNum == 0 ? 2 : 3, m);
}
void detachInterrupt(uint8_t interruptNum) {
  if (interruptNum > 1) return;
  intFunc[interruptNum] = nullptr;
  hal_detach_interrupt(interruptNum == 0 ? 2 : 3);
}

// ------------------------------------------------------------------ WMath (avr-libc random())
namespace {
unsigned long rnext = 1;
long do_random(unsigned long *ctx) {
  long hi, lo, x;
  x = (long)*ctx;
  if (x == 0) x = 123459876L;
  hi = x / 127773L;
  lo = x % 127773L;
  x = 16807L * lo - 2836L * hi;
  if (x < 0) x += 0x7fffffffL;
  return (long)((*ctx = (unsigned long)x) % (0x7fffffffUL + 1));
}
}  // namespace
void randomSeed(unsigned long seed) {
  if (seed != 0) rnext = seed;
}
long random(long howbig) {
  if (howbig == 0) return 0;
  return do_random(&rnext) % howbig;
}
long random(long howsmall, long howbig) {
  if (howsmall >= howbig) return howsmall;
  long diff = howbig - howsmall;
  return random(diff) + howsmall;
}
long map(long x, long in_min, long in_max, long out_min, long out_max) {
  if (in_max == in_min) return -1;  // avr-gcc's division by zero gives -1 instead of trapping
  return (x - in_min) * (out_max - out_min) / (in_max - in_min) + out_min;
}
uint16_t makeWord(uint16_t w) { return w; }
uint16_t makeWord(byte h, byte l) { return (h << 8) | l; }

void init(void) {
  for (uint8_t i = 0; i < NPINS; i++) ddr[i] = port[i] = 0, pwmOn[i] = halKnown[i] = false;
  sreg_i = true;
}
void initVariant(void) {}

// ------------------------------------------------------------------ Stream
int Stream::timedRead() {
  int c;
  _startMillis = millis();
  do {
    c = read();
    if (c >= 0) return c;
    hal_delay_ms(1);
  } while (millis() - _startMillis < _timeout);
  return -1;
}
int Stream::timedPeek() {
  int c;
  _startMillis = millis();
  do {
    c = peek();
    if (c >= 0) return c;
    hal_delay_ms(1);
  } while (millis() - _startMillis < _timeout);
  return -1;
}
int Stream::peekNextDigit(LookaheadMode lookahead, bool detectDecimal) {
  int c;
  while (1) {
    c = timedPeek();
    if (c < 0 || c == '-' || (c >= '0' && c <= '9') || (detectDecimal && c == '.')) return c;
    switch (lookahead) {
      case SKIP_NONE:
        return -1;
      case SKIP_WHITESPACE:
        switch (c) {
          case ' ':
          case '\t':
          case '\r':
          case '\n':
            break;
          default:
            return -1;
        }
      case SKIP_ALL:
        break;
    }
    read();
  }
}
bool Stream::find(const char *target) { return findUntil(target, nullptr); }
bool Stream::findUntil(const char *target, const char *terminator) {
  size_t tl = strlen(target), terml = terminator ? strlen(terminator) : 0;
  size_t index = 0, termIndex = 0;
  if (tl == 0) return true;
  int c;
  while ((c = timedRead()) > 0) {
    if (c == target[index]) {
      if (++index >= tl) return true;
    } else index = c == target[0] ? 1 : 0;
    if (terml > 0 && c == terminator[termIndex]) {
      if (++termIndex >= terml) return false;
    } else termIndex = 0;
  }
  return false;
}
long Stream::parseInt(LookaheadMode lookahead, char ignore) {
  bool isNegative = false;
  long value = 0;
  int c = peekNextDigit(lookahead, false);
  if (c < 0) return 0;
  do {
    if (c == ignore) {
    } else if (c == '-') isNegative = true;
    else if (c >= '0' && c <= '9') value = value * 10 + c - '0';
    read();
    c = timedPeek();
  } while ((c >= '0' && c <= '9') || c == ignore);
  return isNegative ? -value : value;
}
float Stream::parseFloat(LookaheadMode lookahead, char ignore) {
  bool isNegative = false, isFraction = false;
  double value = 0.0, fraction = 1.0;
  int c = peekNextDigit(lookahead, true);
  if (c < 0) return 0;
  do {
    if (c == ignore) {
    } else if (c == '-') isNegative = true;
    else if (c == '.') isFraction = true;
    else if (c >= '0' && c <= '9') {
      if (isFraction) {
        fraction *= 0.1;
        value = value + fraction * (c - '0');
      } else value = value * 10 + c - '0';
    }
    read();
    c = timedPeek();
  } while ((c >= '0' && c <= '9') || (c == '.' && !isFraction) || c == ignore);
  return (float)(isNegative ? -value : value);
}
size_t Stream::readBytes(char *buffer, size_t length) {
  size_t count = 0;
  while (count < length) {
    int c = timedRead();
    if (c < 0) break;
    *buffer++ = (char)c;
    count++;
  }
  return count;
}
size_t Stream::readBytesUntil(char terminator, char *buffer, size_t length) {
  size_t index = 0;
  while (index < length) {
    int c = timedRead();
    if (c < 0 || c == terminator) break;
    *buffer++ = (char)c;
    index++;
  }
  return index;
}
String Stream::readString() {
  String ret;
  int c = timedRead();
  while (c >= 0) {
    ret += (char)c;
    c = timedRead();
  }
  return ret;
}
String Stream::readStringUntil(char terminator) {
  String ret;
  int c = timedRead();
  while (c >= 0 && c != terminator) {
    ret += (char)c;
    c = timedRead();
  }
  return ret;
}

// ------------------------------------------------------------------ Serial (USART0)
HardwareSerial Serial;
namespace {
unsigned long serialBaud = 0;
double txFreeAt = 0;  // ms when the TX shift register and buffer will be empty
bool serialOwns(uint8_t pin) { return pin <= 1 && Serial._active(); }
}  // namespace

void HardwareSerial::begin(unsigned long baud, uint8_t config) {
  on_ = true;
  serialBaud = baud ? baud : 1;
  peeked_ = -1;
  hal_serial_begin(0, (int)baud, 0, 1);
  halKnown[0] = halKnown[1] = false;
  (void)config;
}
void HardwareSerial::end() {
  if (!on_) return;
  on_ = false;
  hal_serial_end(0);
  halKnown[0] = halKnown[1] = false;
  applyPin(0);
  applyPin(1);
}
int HardwareSerial::available(void) { return (peeked_ >= 0 ? 1 : 0) + (on_ ? hal_serial_available(0) : 0); }
int HardwareSerial::peek(void) {
  if (peeked_ < 0 && on_) peeked_ = hal_serial_read(0);
  return peeked_;
}
int HardwareSerial::read(void) {
  if (peeked_ >= 0) {
    int c = peeked_;
    peeked_ = -1;
    return c;
  }
  return on_ ? hal_serial_read(0) : -1;
}
size_t HardwareSerial::write(uint8_t c) { return write(&c, 1); }
size_t HardwareSerial::write(const uint8_t *buffer, size_t size) {
  if (!on_) return size;  // the transmitter is off: the bytes are lost
  // 10 bit times per byte (8N1); the sketch waits once the 64-byte TX buffer is full
  double byteMs = 10000.0 / (double)serialBaud;
  double now = hal_millis();
  if (txFreeAt < now) txFreeAt = now;
  txFreeAt += byteMs * (double)size;
  double backlog = txFreeAt - now - byteMs * SERIAL_TX_BUFFER_SIZE;
  hal_serial_write(0, buffer, (int)size);
  if (backlog > 0) hal_delay_ms(backlog);
  return size;
}
void serialEventRun(void) __attribute__((weak));

// ------------------------------------------------------------------ hooks for libraries
void __uno_timer1_servo(bool on) { timer1Servo = on; }
bool __uno_interrupts_enabled() { return sreg_i; }

// ------------------------------------------------------------------ entry points for the host
extern void serialEvent(void) __attribute__((weak));

extern "C" {
EXPORT(arduino_setup) void arduino_setup() {
  init();
  initVariant();
  setup();
}
EXPORT(arduino_loop) void arduino_loop() {
  loop();
  serviceTimers();
  if (serialEvent && Serial.available()) serialEvent();
}
EXPORT(arduino_isr) void arduino_isr(int pin) {
  if (!sreg_i) return;
  int n = pin == 2 ? 0 : pin == 3 ? 1 : -1;
  if (n >= 0 && intFunc[n]) {
    sreg_i = false;  // interrupts are disabled inside an ISR
    intFunc[n]();
    sreg_i = true;
  }
}
EXPORT(arduino_alloc) void *arduino_alloc(int n) { return malloc(n); }
}
