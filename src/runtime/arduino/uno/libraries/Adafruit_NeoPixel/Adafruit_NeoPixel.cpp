#include "Adafruit_NeoPixel.h"

Adafruit_NeoPixel::Adafruit_NeoPixel(uint16_t n, int16_t p, neoPixelType t) : begun(false), numLEDs(0), pin(p), brightness(0), pixels(nullptr) {
  (void)t;
  updateLength(n);
}
Adafruit_NeoPixel::Adafruit_NeoPixel() : begun(false), numLEDs(0), pin(-1), brightness(0), pixels(nullptr) {}
Adafruit_NeoPixel::~Adafruit_NeoPixel() { free(pixels); }
void Adafruit_NeoPixel::begin(void) {
  if (pin >= 0) {
    pinMode(pin, OUTPUT);
    digitalWrite(pin, LOW);
  }
  begun = true;
}
void Adafruit_NeoPixel::updateLength(uint16_t n) {
  free(pixels);
  // each pixel needs 3 bytes of the Uno's 2 KB RAM; malloc fails for very long strips
  pixels = (uint8_t *)malloc(n * 3);
  if (pixels) {
    memset(pixels, 0, n * 3);
    numLEDs = n;
  } else numLEDs = 0;
}
void Adafruit_NeoPixel::show(void) {
  if (!pixels || pin < 0 || !begun) return;
  uint8_t *out = (uint8_t *)malloc(numLEDs * 3 + 1);
  if (!out) return;
  for (uint16_t i = 0; i < numLEDs * 3; i++) out[i] = brightness ? (uint8_t)((pixels[i] * brightness) >> 8) : pixels[i];
  hal_neopixel_show(pin, out, numLEDs);
  free(out);
  delayMicroseconds(numLEDs * 30 + 50);  // 24 bits × 1.25 µs per pixel + latch
}
void Adafruit_NeoPixel::setPixelColor(uint16_t n, uint8_t r, uint8_t g, uint8_t b) {
  if (n >= numLEDs) return;
  pixels[n * 3] = r, pixels[n * 3 + 1] = g, pixels[n * 3 + 2] = b;
}
void Adafruit_NeoPixel::setPixelColor(uint16_t n, uint32_t c) { setPixelColor(n, (uint8_t)(c >> 16), (uint8_t)(c >> 8), (uint8_t)c); }
void Adafruit_NeoPixel::fill(uint32_t c, uint16_t first, uint16_t count) {
  uint16_t end;
  if (first >= numLEDs) return;
  if (count == 0) end = numLEDs;
  else {
    end = first + count;
    if (end > numLEDs) end = numLEDs;
  }
  for (uint16_t i = first; i < end; i++) setPixelColor(i, c);
}
void Adafruit_NeoPixel::setBrightness(uint8_t b) { brightness = b + 1; }
void Adafruit_NeoPixel::clear(void) {
  if (pixels) memset(pixels, 0, numLEDs * 3);
}
uint32_t Adafruit_NeoPixel::getPixelColor(uint16_t n) const {
  if (n >= numLEDs) return 0;
  return Color(pixels[n * 3], pixels[n * 3 + 1], pixels[n * 3 + 2]);
}
uint8_t Adafruit_NeoPixel::sine8(uint8_t x) { return (uint8_t)(127.5 + 127.5 * sin((x / 256.0) * 2 * PI - PI / 2) + 0.5); }
uint8_t Adafruit_NeoPixel::gamma8(uint8_t x) { return (uint8_t)(pow(x / 255.0, 2.6) * 255.0 + 0.5); }
uint32_t Adafruit_NeoPixel::gamma32(uint32_t x) {
  uint8_t *y = (uint8_t *)&x;
  for (uint8_t i = 0; i < 4; i++) y[i] = gamma8(y[i]);
  return x;
}
uint32_t Adafruit_NeoPixel::ColorHSV(uint16_t hue, uint8_t sat, uint8_t val) {
  uint8_t r, g, b;
  hue = (hue * 1530L + 32768) / 65536;
  if (hue < 510) {
    b = 0;
    if (hue < 255) r = 255, g = hue;
    else r = 510 - hue, g = 255;
  } else if (hue < 1020) {
    r = 0;
    if (hue < 765) g = 255, b = hue - 510;
    else g = 1020 - hue, b = 255;
  } else if (hue < 1530) {
    g = 0;
    if (hue < 1275) r = hue - 1020, b = 255;
    else r = 255, b = 1530 - hue;
  } else r = 255, g = b = 0;
  uint32_t v1 = 1 + val;
  uint16_t s1 = 1 + sat;
  uint8_t s2 = 255 - sat;
  return ((((((r * s1) >> 8) + s2) * v1) & 0xff00) << 8) | (((((g * s1) >> 8) + s2) * v1) & 0xff00) | (((((b * s1) >> 8) + s2) * v1) >> 8);
}
void Adafruit_NeoPixel::rainbow(uint16_t first_hue, int8_t reps, uint8_t saturation, uint8_t brightness, bool gammify) {
  if (numLEDs == 0) return;
  for (uint16_t i = 0; i < numLEDs; i++) {
    uint16_t hue = first_hue + (i * reps * 65536) / numLEDs;
    uint32_t color = ColorHSV(hue, saturation, brightness);
    if (gammify) color = gamma32(color);
    setPixelColor(i, color);
  }
}
