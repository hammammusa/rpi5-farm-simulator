// Wire (TwoWire) library of the Arduino AVR core: I2C master on A4 (SDA) and A5 (SCL).
// 32-byte buffers like the real library: bytes written beyond 32 are dropped.
#pragma once
#include <Arduino.h>

#define BUFFER_LENGTH 32
#define WIRE_HAS_END 1

class TwoWire : public Stream {
 private:
  static uint8_t rxBuffer[BUFFER_LENGTH];
  static uint8_t rxBufferIndex;
  static uint8_t rxBufferLength;
  static uint8_t txAddress;
  static uint8_t txBuffer[BUFFER_LENGTH];
  static uint8_t txBufferLength;
  static uint8_t transmitting;
  static bool started;

 public:
  TwoWire() {}
  void begin();
  void begin(uint8_t address) { begin(); }
  void begin(int address) { begin(); }
  void end();
  void setClock(uint32_t clock) {}
  void setWireTimeout(uint32_t timeout = 25000, bool reset_with_timeout = false) {}
  bool getWireTimeoutFlag(void) { return false; }
  void clearWireTimeoutFlag(void) {}
  void beginTransmission(uint8_t address);
  void beginTransmission(int address) { beginTransmission((uint8_t)address); }
  uint8_t endTransmission(void) { return endTransmission(true); }
  uint8_t endTransmission(uint8_t sendStop);
  uint8_t requestFrom(uint8_t address, uint8_t quantity) { return requestFrom(address, quantity, (uint8_t) true); }
  uint8_t requestFrom(uint8_t address, uint8_t quantity, uint8_t sendStop);
  uint8_t requestFrom(int address, int quantity) { return requestFrom((uint8_t)address, (uint8_t)quantity, (uint8_t) true); }
  uint8_t requestFrom(int address, int quantity, int sendStop) { return requestFrom((uint8_t)address, (uint8_t)quantity, (uint8_t)sendStop); }
  virtual size_t write(uint8_t data);
  virtual size_t write(const uint8_t *data, size_t quantity);
  virtual int available(void) { return rxBufferLength - rxBufferIndex; }
  virtual int read(void) { return rxBufferIndex < rxBufferLength ? rxBuffer[rxBufferIndex++] : -1; }
  virtual int peek(void) { return rxBufferIndex < rxBufferLength ? rxBuffer[rxBufferIndex] : -1; }
  virtual void flush(void) {}
  void onReceive(void (*)(int)) {}
  void onRequest(void (*)(void)) {}
  inline size_t write(unsigned long n) { return write((uint8_t)n); }
  inline size_t write(long n) { return write((uint8_t)n); }
  inline size_t write(unsigned int n) { return write((uint8_t)n); }
  inline size_t write(int n) { return write((uint8_t)n); }
  using Print::write;
};

extern TwoWire Wire;
