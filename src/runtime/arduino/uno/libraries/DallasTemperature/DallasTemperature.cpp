#include "DallasTemperature.h"

DallasTemperature::DallasTemperature() : _wire(nullptr), devices(0), bitResolution(12), waitForConversion(true), conversionStart(0) {}
DallasTemperature::DallasTemperature(OneWire *_oneWire) : DallasTemperature() { setOneWire(_oneWire); }

void DallasTemperature::begin(void) {
  DeviceAddress deviceAddress;
  devices = 0;
  if (!_wire) return;
  _wire->reset_search();
  while (_wire->search(deviceAddress)) {
    if (validAddress(deviceAddress)) devices++;
  }
}
bool DallasTemperature::getAddress(uint8_t *deviceAddress, uint8_t index) {
  uint8_t depth = 0;
  if (!_wire) return false;
  _wire->reset_search();
  while (depth <= index && _wire->search(deviceAddress)) {
    if (depth == index && validAddress(deviceAddress)) return true;
    depth++;
  }
  return false;
}
bool DallasTemperature::readScratchPad(const uint8_t *deviceAddress, uint8_t *scratchPad) {
  if (!_wire || _wire->reset() == 0) return false;
  _wire->select(deviceAddress);
  _wire->write(0xBE);
  for (uint8_t i = 0; i < 9; i++) scratchPad[i] = _wire->read();
  if (_wire->reset() == 0) return false;
  return OneWire::crc8(scratchPad, 8) == scratchPad[8] && !(scratchPad[0] == 0xFF && scratchPad[1] == 0xFF);
}
bool DallasTemperature::isConnected(const uint8_t *deviceAddress) {
  uint8_t scratchPad[9];
  return readScratchPad(deviceAddress, scratchPad);
}
uint16_t DallasTemperature::millisToWaitForConversion(uint8_t bitResolution) {
  switch (bitResolution) {
    case 9:
      return 94;
    case 10:
      return 188;
    case 11:
      return 375;
    default:
      return 750;
  }
}
void DallasTemperature::requestTemperatures() {
  if (!_wire) return;
  _wire->reset();
  _wire->skip();
  _wire->write(0x44);
  conversionStart = millis();
  if (waitForConversion) delay(millisToWaitForConversion(bitResolution));
}
bool DallasTemperature::isConversionComplete() { return millis() - conversionStart >= millisToWaitForConversion(bitResolution); }
bool DallasTemperature::requestTemperaturesByAddress(const uint8_t *deviceAddress) {
  if (!_wire || !_wire->reset()) return false;
  _wire->select(deviceAddress);
  _wire->write(0x44);
  conversionStart = millis();
  if (waitForConversion) delay(millisToWaitForConversion(bitResolution));
  return true;
}
bool DallasTemperature::requestTemperaturesByIndex(uint8_t index) {
  DeviceAddress deviceAddress;
  if (!getAddress(deviceAddress, index)) return false;
  return requestTemperaturesByAddress(deviceAddress);
}
int16_t DallasTemperature::getTemp(const uint8_t *deviceAddress) {
  uint8_t scratchPad[9];
  if (!readScratchPad(deviceAddress, scratchPad)) return DEVICE_DISCONNECTED_RAW;
  int16_t raw = (int16_t)(((uint16_t)scratchPad[1] << 8) | scratchPad[0]);
  // the resolution masks the low bits (9 bit: 0.5 °C steps)
  if (bitResolution < 12) raw &= (int16_t)~((1 << (12 - bitResolution)) - 1);
  return (int16_t)(raw << 3);  // in 1/128 °C like the library
}
float DallasTemperature::getTempC(const uint8_t *deviceAddress) { return rawToCelsius(getTemp(deviceAddress)); }
float DallasTemperature::getTempF(const uint8_t *deviceAddress) {
  float c = getTempC(deviceAddress);
  return c <= DEVICE_DISCONNECTED_C ? DEVICE_DISCONNECTED_F : toFahrenheit(c);
}
float DallasTemperature::getTempCByIndex(uint8_t index) {
  DeviceAddress deviceAddress;
  if (!getAddress(deviceAddress, index)) return DEVICE_DISCONNECTED_C;
  return getTempC((uint8_t *)deviceAddress);
}
float DallasTemperature::getTempFByIndex(uint8_t index) {
  DeviceAddress deviceAddress;
  if (!getAddress(deviceAddress, index)) return DEVICE_DISCONNECTED_F;
  return getTempF((uint8_t *)deviceAddress);
}
