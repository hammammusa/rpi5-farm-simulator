// Implementation of the simulator's Arduino-ESP32 core subset. Compiled with the sketch by
// Clang (wasm32, freestanding): a small C library (heap, strings, printf — shared with the Uno
// core in libc.inc) plus the Arduino classes, all hardware access going through the HAL imports in hal.h.
#include "Arduino.h"
#include "Wire.h"
#include "DHT.h"
#include "DallasTemperature.h"
#include "Adafruit_NeoPixel.h"
#include "WiFi.h"

#define EXPORT(name) __attribute__((export_name(#name)))

#include "libc.inc"

int Stream::timedRead() {
  unsigned long start = millis();
  do {
    int c = read();
    if (c >= 0) return c;
    delay(1);
  } while (millis() - start < timeout_);
  return -1;
}
String Stream::readString() {
  String s;
  for (int c = timedRead(); c >= 0; c = timedRead()) s += (char)c;
  return s;
}
String Stream::readStringUntil(char t) {
  String s;
  for (int c = timedRead(); c >= 0 && c != t; c = timedRead()) s += (char)c;
  return s;
}
size_t Stream::readBytes(uint8_t *buf, size_t n) {
  size_t k = 0;
  while (k < n) {
    int c = timedRead();
    if (c < 0) break;
    buf[k++] = (uint8_t)c;
  }
  return k;
}
long Stream::parseInt() {
  String s = readStringUntil('\n');
  return s.toInt();
}
float Stream::parseFloat() {
  String s = readStringUntil('\n');
  return s.toFloat();
}

void HardwareSerial::begin(unsigned long baud, uint32_t, int8_t rx, int8_t tx) { hal_serial_begin(port_, (int)baud, rx, tx); }
void HardwareSerial::end() { hal_serial_end(port_); }
int HardwareSerial::available() { return (peeked_ >= 0 ? 1 : 0) + hal_serial_available(port_); }
int HardwareSerial::read() {
  if (peeked_ >= 0) {
    int c = peeked_;
    peeked_ = -1;
    return c;
  }
  return hal_serial_read(port_);
}
int HardwareSerial::peek() {
  if (peeked_ < 0) peeked_ = hal_serial_read(port_);
  return peeked_;
}
size_t HardwareSerial::write(const uint8_t *buf, size_t n) {
  hal_serial_write(port_, buf, (int)n);
  return n;
}
HardwareSerial Serial(0);
HardwareSerial Serial1(1);
HardwareSerial Serial2(2);

// ------------------------------------------------------------------ GPIO, ADC, PWM, time
namespace {
uint8_t adcBits = 12;
uint8_t pinAtten[40];
bool attenSet[40];
adc_attenuation_t defaultAtten = ADC_11db;
const int ATTEN_DB[4] = {0, 2, 6, 11};  // 2 → 2.5 dB (host maps it)
struct Pwm {
  int8_t pin = -1;
  uint32_t freq = 0;
  uint8_t bits = 8;
  uint32_t duty = 0;
};
Pwm pwmPins[40];        // by pin (3.x API, analogWrite)
int8_t channelPin[16];  // 2.x API: channel → pin
uint32_t channelFreq[16];
uint8_t channelBits[16];
bool channelsInit = false;
voidFuncPtr isr[40];
uint32_t awFreq[40];
uint8_t awBits[40];

void initChannels() {
  if (channelsInit) return;
  for (int i = 0; i < 16; i++) channelPin[i] = -1;
  channelsInit = true;
}
void applyPwm(int pin) {
  Pwm &p = pwmPins[pin];
  double full = (double)((1u << p.bits) - 1);
  double duty = p.duty >= (1u << p.bits) ? 1.0 : p.duty / (full > 0 ? full + 1 : 1);
  if (p.duty >= (uint32_t)full && p.bits < 20) duty = 1.0;
  hal_pwm_set(pin, (double)p.freq, duty);
}
int attenOf(uint8_t pin) { return ATTEN_DB[pin < 40 && attenSet[pin] ? pinAtten[pin] : defaultAtten]; }
}  // namespace

void pinMode(uint8_t pin, uint8_t mode) {
  if (pin < 40) pwmPins[pin].pin = -1;
  hal_pin_mode(pin, mode);
}
void digitalWrite(uint8_t pin, uint8_t val) { hal_digital_write(pin, val ? 1 : 0); }
int digitalRead(uint8_t pin) { return hal_digital_read(pin); }
uint16_t analogRead(uint8_t pin) { return (uint16_t)hal_analog_read(pin, adcBits, attenOf(pin)); }
uint32_t analogReadMilliVolts(uint8_t pin) { return (uint32_t)hal_analog_read_mv(pin, attenOf(pin)); }
void analogReadResolution(uint8_t bits) { adcBits = bits < 9 ? 9 : bits > 12 ? 12 : bits; }
void analogSetAttenuation(adc_attenuation_t a) { defaultAtten = a; }
void analogSetPinAttenuation(uint8_t pin, adc_attenuation_t a) {
  if (pin < 40) pinAtten[pin] = (uint8_t)a, attenSet[pin] = true;
}
void dacWrite(uint8_t pin, uint8_t value) { hal_dac_write(pin, value); }

bool ledcAttach(uint8_t pin, uint32_t freq, uint8_t res) {
  if (pin >= 40 || res < 1 || res > 20) return false;
  pwmPins[pin].pin = (int8_t)pin;
  pwmPins[pin].freq = freq;
  pwmPins[pin].bits = res;
  pwmPins[pin].duty = 0;
  applyPwm(pin);
  return true;
}
bool ledcAttachChannel(uint8_t pin, uint32_t freq, uint8_t res, int8_t) { return ledcAttach(pin, freq, res); }
bool ledcWrite(uint8_t pinOrChannel, uint32_t duty) {
  initChannels();
  int pin = pinOrChannel;
  // Arduino-ESP32 2.x: ledcWrite(channel, duty) after ledcSetup/ledcAttachPin
  if (pinOrChannel < 16 && channelPin[pinOrChannel] >= 0 && pwmPins[pinOrChannel].pin != pinOrChannel) pin = channelPin[pinOrChannel];
  if (pin >= 40 || pwmPins[pin].pin < 0) return false;
  pwmPins[pin].duty = duty;
  applyPwm(pin);
  return true;
}
uint32_t ledcRead(uint8_t pin) { return pin < 40 ? pwmPins[pin].duty : 0; }
uint32_t ledcWriteTone(uint8_t pin, uint32_t freq) {
  if (pin >= 40) return 0;
  if (!freq) {
    pwmPins[pin].duty = 0;
    applyPwm(pin);
    return 0;
  }
  pwmPins[pin].pin = (int8_t)pin;
  pwmPins[pin].freq = freq;
  pwmPins[pin].bits = 10;
  pwmPins[pin].duty = 512;
  applyPwm(pin);
  return freq;
}
bool ledcDetach(uint8_t pin) {
  if (pin >= 40) return false;
  pwmPins[pin].pin = -1;
  hal_pwm_stop(pin);
  return true;
}
uint32_t ledcSetup(uint8_t ch, uint32_t freq, uint8_t res) {
  initChannels();
  if (ch >= 16) return 0;
  channelFreq[ch] = freq;
  channelBits[ch] = res;
  return freq;
}
void ledcAttachPin(uint8_t pin, uint8_t ch) {
  initChannels();
  if (ch >= 16) return;
  channelPin[ch] = (int8_t)pin;
  ledcAttach(pin, channelFreq[ch] ? channelFreq[ch] : 5000, channelBits[ch] ? channelBits[ch] : 8);
}
void ledcDetachPin(uint8_t pin) { ledcDetach(pin); }
void analogWrite(uint8_t pin, int value) {
  if (pin >= 40) return;
  if (pwmPins[pin].pin != (int8_t)pin) ledcAttach(pin, awFreq[pin] ? awFreq[pin] : 1000, awBits[pin] ? awBits[pin] : 8);
  ledcWrite(pin, value < 0 ? 0 : (uint32_t)value);
}
void analogWriteFrequency(uint8_t pin, uint32_t f) {
  if (pin < 40) awFreq[pin] = f;
}
void analogWriteResolution(uint8_t pin, uint8_t bits) {
  if (pin < 40) awBits[pin] = bits;
}
void tone(uint8_t pin, unsigned int f, unsigned long duration) {
  ledcWriteTone(pin, f);
  if (duration) {
    delay(duration);
    ledcWriteTone(pin, 0);
  }
}
void noTone(uint8_t pin) { ledcWriteTone(pin, 0); }
unsigned long pulseIn(uint8_t pin, uint8_t state, unsigned long timeout) {
  unsigned long start = micros();
  while (digitalRead(pin) == state)
    if (micros() - start > timeout) return 0;
  while (digitalRead(pin) != state)
    if (micros() - start > timeout) return 0;
  unsigned long t0 = micros();
  while (digitalRead(pin) == state)
    if (micros() - start > timeout) return 0;
  return micros() - t0;
}

void attachInterrupt(uint8_t pin, voidFuncPtr handler, int mode) {
  if (pin >= 40) return;
  isr[pin] = handler;
  hal_attach_interrupt(pin, mode);
}
void detachInterrupt(uint8_t pin) {
  if (pin >= 40) return;
  isr[pin] = nullptr;
  hal_detach_interrupt(pin);
}
void interrupts() {}
void noInterrupts() {}

void delay(uint32_t ms) { hal_delay_ms(ms); }
void delayMicroseconds(uint32_t us) { hal_delay_ms(us / 1000.0); }
unsigned long millis() { return (unsigned long)(uint64_t)hal_millis(); }
unsigned long micros() { return (unsigned long)(uint64_t)hal_micros(); }
void yield() { hal_delay_ms(0); }

namespace {
uint32_t rngState = 0;
}
void randomSeed(unsigned long seed) { rngState = seed ? (uint32_t)seed : 1; }
uint32_t esp_random() { return hal_random_u32(); }
static uint32_t nextRandom() {
  if (!rngState) return hal_random_u32();
  rngState ^= rngState << 13;
  rngState ^= rngState >> 17;
  rngState ^= rngState << 5;
  return rngState;
}
long random(long mx) { return mx <= 0 ? 0 : (long)(nextRandom() % (uint32_t)mx); }
long random(long mn, long mx) { return mx <= mn ? mn : mn + random(mx - mn); }
long map(long x, long a, long b, long c, long d) { return b == a ? c : (x - a) * (d - c) / (b - a) + c; }

EspClass ESP;
void EspClass::restart() { hal_restart(); }
uint32_t EspClass::getFreeHeap() { return 300000 - (uint32_t)heapUsed; }
uint64_t EspClass::getEfuseMac() { return 0x240AC4000000ULL; }

// ------------------------------------------------------------------ Wire
TwoWire Wire(0);
TwoWire Wire1(1);
bool TwoWire::begin(int sda, int scl, uint32_t) {
  sda_ = sda >= 0 ? sda : (bus_ == 0 ? SDA : 25);
  scl_ = scl >= 0 ? scl : (bus_ == 0 ? SCL : 26);
  started_ = hal_wire_begin(bus_, sda_, scl_) == 0;
  return started_;
}
bool TwoWire::setPins(int sda, int scl) {
  sda_ = sda, scl_ = scl;
  return true;
}
void TwoWire::beginTransmission(uint8_t addr) {
  if (!started_) begin(sda_, scl_);
  addr_ = addr;
  txLen_ = 0;
}
size_t TwoWire::write(uint8_t c) {
  if (txLen_ >= (int)sizeof txBuf_) return 0;
  txBuf_[txLen_++] = c;
  return 1;
}
size_t TwoWire::write(const uint8_t *buf, size_t n) {
  size_t k = 0;
  while (k < n && write(buf[k])) k++;
  return k;
}
uint8_t TwoWire::endTransmission(bool) {
  int r = hal_wire_xfer(bus_, addr_, txBuf_, txLen_, nullptr, 0);
  txLen_ = 0;
  return (uint8_t)r;
}
uint8_t TwoWire::requestFrom(uint8_t addr, uint8_t n, bool) {
  if (!started_) begin(sda_, scl_);
  if (n > sizeof rxBuf_) n = sizeof rxBuf_;
  rxPos_ = 0;
  rxLen_ = hal_wire_xfer(bus_, addr, nullptr, 0, rxBuf_, n) == 0 ? n : 0;
  return (uint8_t)rxLen_;
}

// ------------------------------------------------------------------ DHT
bool DHT::read(bool force) {
  unsigned long now = millis();
  if (have_ && !force && now - last_ < 2000) return ok_;  // the sensor is read at most every 2 s
  have_ = true;
  last_ = now;
  float t, h;
  ok_ = hal_dht_read(pin_, type_, &t, &h) == 0;
  if (ok_) t_ = t, h_ = h;
  else t_ = h_ = NAN;
  return ok_;
}
float DHT::readTemperature(bool f, bool force) {
  read(force);
  return f ? convertCtoF(t_) : t_;
}
float DHT::readHumidity(bool force) {
  read(force);
  return h_;
}
float DHT::computeHeatIndex(float t, float h, bool f) {
  float tf = f ? t : convertCtoF(t);
  float hi = 0.5f * (tf + 61.0f + ((tf - 68.0f) * 1.2f) + (h * 0.094f));
  if (hi > 79) {
    hi = -42.379f + 2.04901523f * tf + 10.14333127f * h - 0.22475541f * tf * h - 0.00683783f * tf * tf - 0.05481717f * h * h + 0.00122874f * tf * tf * h +
         0.00085282f * tf * h * h - 0.00000199f * tf * tf * h * h;
  }
  return f ? hi : (hi - 32) * 0.55555f;
}

// ------------------------------------------------------------------ DallasTemperature
void DallasTemperature::begin() { count_ = (uint8_t)hal_ow_scan(ow_->pin(), &roms_[0][0], 8); }
bool DallasTemperature::getAddress(uint8_t *addr, uint8_t i) {
  if (i >= count_) return false;
  memcpy(addr, roms_[i], 8);
  return true;
}
void DallasTemperature::requestTemperatures() {
  if (!count_) begin();
  if (wait_) delay(750);  // 12-bit conversion time
}
float DallasTemperature::getTempC(const uint8_t *addr) {
  float t;
  return hal_ow_temp(ow_->pin(), addr, &t) == 0 ? t : DEVICE_DISCONNECTED_C;
}
float DallasTemperature::getTempCByIndex(uint8_t i) {
  if (!count_) begin();
  return i < count_ ? getTempC(roms_[i]) : DEVICE_DISCONNECTED_C;
}

// ------------------------------------------------------------------ NeoPixel
Adafruit_NeoPixel::Adafruit_NeoPixel(uint16_t n, int16_t pin, uint16_t) : n_(n), pin_(pin) { rgb_ = (uint8_t *)calloc(n ? n * 3 : 3, 1); }
Adafruit_NeoPixel::~Adafruit_NeoPixel() { free(rgb_); }
void Adafruit_NeoPixel::setPixelColor(uint16_t i, uint8_t r, uint8_t g, uint8_t b) {
  if (i >= n_) return;
  rgb_[i * 3] = r, rgb_[i * 3 + 1] = g, rgb_[i * 3 + 2] = b;
}
void Adafruit_NeoPixel::setPixelColor(uint16_t i, uint32_t c) { setPixelColor(i, (uint8_t)(c >> 16), (uint8_t)(c >> 8), (uint8_t)c); }
void Adafruit_NeoPixel::fill(uint32_t c, uint16_t first, uint16_t count) {
  uint16_t end = count ? first + count : n_;
  for (uint16_t i = first; i < end && i < n_; i++) setPixelColor(i, c);
}
void Adafruit_NeoPixel::clear() { memset(rgb_, 0, n_ * 3); }
void Adafruit_NeoPixel::show() {
  if (bright_ == 255) {
    hal_neopixel_show(pin_, rgb_, n_);
    return;
  }
  uint8_t *tmp = (uint8_t *)malloc(n_ * 3);
  for (int i = 0; i < n_ * 3; i++) tmp[i] = (uint8_t)((rgb_[i] * (bright_ + 1)) >> 8);
  hal_neopixel_show(pin_, tmp, n_);
  free(tmp);
}

WiFiClass WiFi;

// ------------------------------------------------------------------ entry points for the host
extern "C" {
EXPORT(arduino_setup) void arduino_setup() { setup(); }
EXPORT(arduino_loop) void arduino_loop() { loop(); }
EXPORT(arduino_isr) void arduino_isr(int pin) {
  if (pin >= 0 && pin < 40 && isr[pin]) isr[pin]();
}
EXPORT(arduino_alloc) void *arduino_alloc(int n) { return malloc(n); }
}
