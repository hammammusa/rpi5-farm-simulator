// DallasTemperature (Miles Burton, 3.9.0): DS18B20/DS18S20/DS1822 on a OneWire bus.
#ifndef DallasTemperature_h
#define DallasTemperature_h

#define DALLASTEMPLIBVERSION "3.9.0"

#include <inttypes.h>
#include <OneWire.h>

#define DS18S20MODEL 0x10
#define DS18B20MODEL 0x28
#define DS1822MODEL 0x22
#define DS1825MODEL 0x3B

#define DEVICE_DISCONNECTED_C -127
#define DEVICE_DISCONNECTED_F -196.6
#define DEVICE_DISCONNECTED_RAW -7040

typedef uint8_t DeviceAddress[8];

class DallasTemperature {
 public:
  DallasTemperature();
  DallasTemperature(OneWire *);
  void setOneWire(OneWire *_oneWire) { _wire = _oneWire; }
  void begin(void);
  uint8_t getDeviceCount(void) { return devices; }
  uint8_t getDS18Count(void) { return devices; }
  bool validAddress(const uint8_t *deviceAddress) { return OneWire::crc8(deviceAddress, 7) == deviceAddress[7]; }
  bool validFamily(const uint8_t *deviceAddress) { return deviceAddress[0] == DS18B20MODEL || deviceAddress[0] == DS18S20MODEL || deviceAddress[0] == DS1822MODEL; }
  bool getAddress(uint8_t *deviceAddress, uint8_t index);
  bool isConnected(const uint8_t *deviceAddress);
  uint8_t getResolution() { return bitResolution; }
  uint8_t getResolution(const uint8_t *) { return bitResolution; }
  void setResolution(uint8_t newResolution) { bitResolution = newResolution < 9 ? 9 : newResolution > 12 ? 12 : newResolution; }
  bool setResolution(const uint8_t *, uint8_t newResolution, bool = false) {
    setResolution(newResolution);
    return true;
  }
  void setWaitForConversion(bool flag) { waitForConversion = flag; }
  bool getWaitForConversion(void) { return waitForConversion; }
  void setCheckForConversion(bool) {}
  bool getCheckForConversion(void) { return true; }
  void requestTemperatures(void);
  bool requestTemperaturesByAddress(const uint8_t *);
  bool requestTemperaturesByIndex(uint8_t);
  int16_t getTemp(const uint8_t *);
  float getTempC(const uint8_t *);
  float getTempF(const uint8_t *);
  float getTempCByIndex(uint8_t);
  float getTempFByIndex(uint8_t);
  bool isParasitePowerMode(void) { return false; }
  bool isConversionComplete(void);
  static uint16_t millisToWaitForConversion(uint8_t bitResolution);
  static float toFahrenheit(float celsius) { return (celsius * 1.8f) + 32.0f; }
  static float toCelsius(float fahrenheit) { return (fahrenheit - 32.0f) * 0.555555556f; }
  static float rawToCelsius(int16_t raw) { return raw <= DEVICE_DISCONNECTED_RAW ? DEVICE_DISCONNECTED_C : (float)raw * 0.0078125f; }

 private:
  OneWire *_wire;
  uint8_t devices;
  uint8_t bitResolution;
  bool waitForConversion;
  unsigned long conversionStart;
  bool readScratchPad(const uint8_t *, uint8_t *);
};

#endif
