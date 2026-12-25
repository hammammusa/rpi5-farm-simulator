#include "DHT.h"

#define MIN_INTERVAL 2000

DHT::DHT(uint8_t pin, uint8_t type, uint8_t count) : _pin(pin), _type(type) {
  (void)count;
  _maxcycles = 16000;
  _begun = false;
  _lastresult = false;
  _t = _h = NAN;
}
void DHT::begin(uint8_t usec) {
  (void)usec;
  pinMode(_pin, INPUT_PULLUP);
  // so the first read() really reads: pretend the last reading was MIN_INTERVAL ago
  _lastreadtime = millis() - MIN_INTERVAL;
  _begun = true;
}
float DHT::readTemperature(bool S, bool force) {
  float f = NAN;
  if (read(force)) {
    f = _t;
    if (S) f = convertCtoF(f);
  }
  return f;
}
float DHT::convertCtoF(float c) { return c * 1.8f + 32; }
float DHT::convertFtoC(float f) { return (f - 32) * 0.55555f; }
float DHT::readHumidity(bool force) { return read(force) ? _h : NAN; }
float DHT::computeHeatIndex(bool isFahrenheit) {
  float hi = computeHeatIndex(readTemperature(isFahrenheit), readHumidity(), isFahrenheit);
  return hi;
}
float DHT::computeHeatIndex(float temperature, float percentHumidity, bool isFahrenheit) {
  float hi;
  if (!isFahrenheit) temperature = convertCtoF(temperature);
  hi = 0.5f * (temperature + 61.0f + ((temperature - 68.0f) * 1.2f) + (percentHumidity * 0.094f));
  if (hi > 79) {
    hi = -42.379f + 2.04901523f * temperature + 10.14333127f * percentHumidity + -0.22475541f * temperature * percentHumidity +
         -0.00683783f * pow(temperature, 2) + -0.05481717f * pow(percentHumidity, 2) + 0.00122874f * pow(temperature, 2) * percentHumidity +
         0.00085282f * temperature * pow(percentHumidity, 2) + -0.00000199f * pow(temperature, 2) * pow(percentHumidity, 2);
    if ((percentHumidity < 13) && (temperature >= 80.0f) && (temperature <= 112.0f))
      hi -= ((13.0f - percentHumidity) * 0.25f) * sqrt((17.0f - fabs(temperature - 95.0f)) * 0.05882f);
    else if ((percentHumidity > 85.0f) && (temperature >= 80.0f) && (temperature <= 87.0f))
      hi += ((percentHumidity - 85.0f) * 0.1f) * ((87.0f - temperature) * 0.2f);
  }
  return isFahrenheit ? hi : convertFtoC(hi);
}
bool DHT::read(bool force) {
  uint32_t currenttime = millis();
  if (!force && ((currenttime - _lastreadtime) < MIN_INTERVAL)) return _lastresult;
  _lastreadtime = currenttime;
  float t, h;
  // start signal (≥1 ms LOW for DHT22, ≥18 ms for DHT11) and the 40-bit answer (~5 ms)
  _lastresult = hal_dht_read(_pin, _type == DHT11 ? 11 : 22, &t, &h) == 0;
  if (_lastresult) {
    if (_type == DHT11) {
      // DHT11: integer resolution
      t = (float)(int)(t + (t >= 0 ? 0.5f : -0.5f));
      h = (float)(int)(h + 0.5f);
    }
    _t = t, _h = h;
  }
  return _lastresult;
}
