// DHT sensor library (Adafruit, 1.4.6): DHT11, DHT21/AM2301, DHT22/AM2302 single-wire sensors.
// A reading takes the sensor's real timing; at most one reading every 2 s (the sensor's limit).
#ifndef DHT_H
#define DHT_H

#include "Arduino.h"

#define DHT11 11
#define DHT12 12
#define DHT21 21
#define DHT22 22
#define AM2301 21
#define AM2302 22

class DHT {
 public:
  DHT(uint8_t pin, uint8_t type, uint8_t count = 6);
  void begin(uint8_t usec = 55);
  float readTemperature(bool S = false, bool force = false);
  float convertCtoF(float);
  float convertFtoC(float);
  float computeHeatIndex(bool isFahrenheit = true);
  float computeHeatIndex(float temperature, float percentHumidity, bool isFahrenheit = true);
  float readHumidity(bool force = false);
  bool read(bool force = false);

 private:
  uint8_t data[5];
  uint8_t _pin, _type;
  uint32_t _lastreadtime, _maxcycles;
  bool _lastresult;
  bool _begun;
  float _t, _h;
};

#endif
